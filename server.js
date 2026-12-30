require('dotenv').config();
const express = require('express');
const compression = require('compression');
const { errorHandler } = require('./server/middleware/errorHandler');
const cookieParser = require('cookie-parser');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const dmUploadDir = path.join(__dirname, 'data', 'dm_uploads');
if (!fs.existsSync(dmUploadDir)) fs.mkdirSync(dmUploadDir, { recursive: true });
const dmUpload = multer({
    storage: multer.diskStorage({
        destination: dmUploadDir,
        filename: (req, file, cb) => {
            const uid = req.user?.id || 'u';
            const cleanName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
            cb(null, `dm_u${uid}_${Date.now()}_${Math.random().toString(36).slice(2,8)}_${cleanName}`);
        }
    }),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const mime = (file.mimetype || '').toLowerCase();
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (mime.includes('svg') || mime.includes('html') || mime.includes('javascript') || ['.svg', '.html', '.htm', '.js', '.mjs'].includes(ext)) {
            return cb(new Error('Disallowed file type'));
        }
        cb(null, true);
    }
});

const { db, updateLastActive } = require('./server/db');
const {
    authMiddleware,
    requireUser,
    requireUserOrGuest,
    createUser,
    createSession,
    login,
    logout,
    effectivePlan,
    getSession,
} = require('./server/auth');
const { getGuestStatus, getOrCreateGuestId, getPreferredLang, setPreferredLang } = require('./server/guest');
const { getMessages } = require('./server/cache');
const { upload, handleUpload, SRC_DIR, userDir } = require('./server/upload');
const { findChatFile } = require('./server/parser');
const { countWords, checkBurstLimit } = require('./server/rateLimit');
const adminRouter = require('./server/admin');
const aiRouter = require('./server/ai');
const globalChatRouter = require('./server/globalChat');
const contactRouter = require('./server/contact');
const emailModule = require('./server/email');
const { sendVerifyEmail, sendPasswordResetEmail, consumeToken } = emailModule;


const { router: oauthRouter } = require('./server/oauth');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const geoip = require('geoip-lite');

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

const http = require('http');
const { Server: SocketIO } = require('socket.io');

const IS_PROD = process.env.NODE_ENV === 'production' || Boolean(process.env.PUBLIC_BASE_URL && process.env.PUBLIC_BASE_URL.includes('onlinekotha.com'));

const app = express();
const httpServer = http.createServer(app);
httpServer.timeout = 15 * 60 * 1000;
httpServer.keepAliveTimeout = 65000;
httpServer.headersTimeout = 66000;
if (httpServer.requestTimeout !== undefined) {
    httpServer.requestTimeout = 15 * 60 * 1000;
}
const io = new SocketIO(httpServer, {
    cors: {
        origin: IS_PROD
            ? ['https://onlinekotha.com', 'https://www.onlinekotha.com']
            : ['http://localhost:3000', 'http://127.0.0.1:3000'],
        methods: ['GET', 'POST'],
        credentials: true
    }
});
app.set('io', io);

const firewall = require('./server/firewall');

io.use((socket, next) => {
    const rawIp = socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || '';
    const clientIp = firewall.normalizeIp(rawIp);
    if (firewall.isBlocked(clientIp)) {
        return next(new Error('Access blocked by security firewall'));
    }
    socket.clientIp = clientIp;
    next();
});

// Trust proxy for rate limiter (running behind Nginx)
app.set('trust proxy', 1);

const PORT = process.env.PORT || 3000;

// Shared cookie options — must be identical for set and clear
const COOKIE_OPTS = {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    ...(IS_PROD && { secure: true }),
};

if (!fs.existsSync(SRC_DIR)) fs.mkdirSync(SRC_DIR, { recursive: true });

// ---------- Security & Middlewares ----------
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
}));
app.use(compression({
    threshold: 1024,
    level: 6,
    filter: (req, res) => {
        if (
            (req.headers['accept'] && req.headers['accept'].includes('text/event-stream')) ||
            req.path.startsWith('/api/ai/chat') ||
            req.path.startsWith('/api/demo-chat') ||
            req.path.startsWith('/api/global-chat/stream')
        ) {
            return false;
        }
        return compression.filter(req, res);
    }
}));
app.use(cookieParser());

// Payment webhooks need the raw body for signature verification — must come BEFORE express.json()
app.use(express.json({
    verify: (req, res, buf) => {
        req.rawBody = buf;
    }
}));
app.use(express.urlencoded({ extended: true }));
app.use(authMiddleware);

// ---------- Live IP Firewall Enforcement ----------
app.use((req, res, next) => {
    // Exempt authenticated admins & admin endpoints
    if (req.user && req.user.is_admin) return next();
    if (req.path.startsWith('/api/admin') || req.path === '/admin' || req.path === '/admin.html') return next();

    const clientIp = (req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '').trim();
    if (firewall.isBlocked(clientIp)) {
        if (req.accepts('html') && !req.path.startsWith('/api/')) {
            return res.status(403).send(`
                <!DOCTYPE html>
                <html lang="en">
                <head>
                    <meta charset="UTF-8">
                    <title>403 - Access Blocked</title>
                    <meta name="viewport" content="width=device-width, initial-scale=1">
                    <style>
                        body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#0b141a; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; color:#f1f5f9; padding:20px; box-sizing:border-box; }
                        .card { max-width:440px; background:#1e293b; border:1px solid #334155; border-radius:18px; padding:36px 28px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.5); }
                        .icon { font-size:48px; margin-bottom:12px; }
                        h1 { font-size:22px; font-weight:700; margin:0 0 10px; color:#f87171; }
                        p { font-size:14px; color:#94a3b8; line-height:1.6; margin:0 0 20px; }
                        code { background:#0f172a; padding:3px 8px; border-radius:6px; color:#38bdf8; font-size:13px; font-family:monospace; }
                        .footer { font-size:12px; color:#64748b; margin-top:20px; border-top:1px solid #334155; padding-top:14px; }
                    </style>
                </head>
                <body>
                    <div class="card">
                        <div class="icon">🛡️</div>
                        <h1>Access Blocked</h1>
                        <p>Your incoming IP address (<code>${clientIp}</code>) has been blocked from accessing <strong>onlinekotha.com</strong> by security administration.</p>
                        <p style="font-size:12px; color:#64748b;">If you believe this is an error, contact <a href="mailto:oksshiva@gmail.com" style="color:#818cf8; text-decoration:none;">oksshiva@gmail.com</a>.</p>
                        <div class="footer">Security Firewall &bull; OnlineKotha</div>
                    </div>
                </body>
                </html>
            `);
        }
        return res.status(403).json({ error: 'Access denied: Your IP address has been blocked by administrator.', ip: clientIp });
    }
    next();
});

// General API Rate Limiting (protects against scraping & abusive floods)
const generalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 1200, // 1200 requests / 15 min per IP (~80 req/min)
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded: too many requests. Please slow down.' },
    skip: (req) => Boolean(req.user && req.user.is_admin) || req.path === '/global-chat/online-count' || req.path === '/auth/me',
});
app.use('/api/', generalApiLimiter);

require('./server/memories').mount(app);
const authRouter = require('./server/routes/auth.routes');
app.use('/api/auth', authRouter);

const userRouter = require('./server/routes/user.routes');
app.use('/api/user', userRouter);

// Fast in-memory IP → Local Language lookup for non-intrusive translation prompt
const COUNTRY_LANG_MAP = {
    AD: { code: 'ca', name: 'Catalan', native: 'Català' },
    AE: { code: 'ar', name: 'Arabic', native: 'العربية' },
    AF: { code: 'fa', name: 'Persian / Dari', native: 'فارسی' },
    AL: { code: 'sq', name: 'Albanian', native: 'Shqip' },
    AM: { code: 'hy', name: 'Armenian', native: 'Հայերեն' },
    AO: { code: 'pt', name: 'Portuguese', native: 'Português' },
    AR: { code: 'es', name: 'Spanish', native: 'Español' },
    AT: { code: 'de', name: 'German', native: 'Deutsch' },
    AZ: { code: 'az', name: 'Azerbaijani', native: 'Azərbaycan' },
    BA: { code: 'bs', name: 'Bosnian', native: 'Bosanski' },
    BD: { code: 'bn', name: 'Bengali', native: 'বাংলা' },
    BE: { code: 'fr', name: 'French', native: 'Français' },
    BG: { code: 'bg', name: 'Bulgarian', native: 'Български' },
    BH: { code: 'ar', name: 'Arabic', native: 'العربية' },
    BO: { code: 'es', name: 'Spanish', native: 'Español' },
    BR: { code: 'pt', name: 'Portuguese', native: 'Português' },
    BY: { code: 'be', name: 'Belarusian', native: 'Беларуская' },
    CH: { code: 'de', name: 'German', native: 'Deutsch' },
    CL: { code: 'es', name: 'Spanish', native: 'Español' },
    CN: { code: 'zh-CN', name: 'Chinese', native: '中文' },
    CO: { code: 'es', name: 'Spanish', native: 'Español' },
    CR: { code: 'es', name: 'Spanish', native: 'Español' },
    CU: { code: 'es', name: 'Spanish', native: 'Español' },
    CZ: { code: 'cs', name: 'Czech', native: 'Čeština' },
    DE: { code: 'de', name: 'German', native: 'Deutsch' },
    DK: { code: 'da', name: 'Danish', native: 'Dansk' },
    DO: { code: 'es', name: 'Spanish', native: 'Español' },
    DZ: { code: 'ar', name: 'Arabic', native: 'العربية' },
    EC: { code: 'es', name: 'Spanish', native: 'Español' },
    EE: { code: 'et', name: 'Estonian', native: 'Eesti' },
    EG: { code: 'ar', name: 'Arabic', native: 'العربية' },
    ES: { code: 'es', name: 'Spanish', native: 'Español' },
    ET: { code: 'am', name: 'Amharic', native: 'አማርኛ' },
    FI: { code: 'fi', name: 'Finnish', native: 'Suomi' },
    FR: { code: 'fr', name: 'French', native: 'Français' },
    GE: { code: 'ka', name: 'Georgian', native: 'ქართული' },
    GR: { code: 'el', name: 'Greek', native: 'Ελληνικά' },
    GT: { code: 'es', name: 'Spanish', native: 'Español' },
    HK: { code: 'zh-TW', name: 'Chinese (Traditional)', native: '繁體中文' },
    HN: { code: 'es', name: 'Spanish', native: 'Español' },
    HR: { code: 'hr', name: 'Croatian', native: 'Hrvatski' },
    HU: { code: 'hu', name: 'Hungarian', native: 'Magyar' },
    ID: { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
    IL: { code: 'iw', name: 'Hebrew', native: 'עברית' },
    IN: { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
    IQ: { code: 'ar', name: 'Arabic', native: 'العربية' },
    IR: { code: 'fa', name: 'Persian', native: 'فارسی' },
    IS: { code: 'is', name: 'Icelandic', native: 'Íslenska' },
    IT: { code: 'it', name: 'Italian', native: 'Italiano' },
    JO: { code: 'ar', name: 'Arabic', native: 'العربية' },
    JP: { code: 'ja', name: 'Japanese', native: '日本語' },
    KE: { code: 'sw', name: 'Swahili', native: 'Kiswahili' },
    KH: { code: 'km', name: 'Khmer', native: 'ខ្មែរ' },
    KR: { code: 'ko', name: 'Korean', native: '한국어' },
    KW: { code: 'ar', name: 'Arabic', native: 'العربية' },
    KZ: { code: 'kk', name: 'Kazakh', native: 'Қазақша' },
    LB: { code: 'ar', name: 'Arabic', native: 'العربية' },
    LK: { code: 'si', name: 'Sinhala', native: 'සිංහල' },
    LT: { code: 'lt', name: 'Lithuanian', native: 'Lietuvių' },
    LV: { code: 'lv', name: 'Latvian', native: 'Latviešu' },
    LY: { code: 'ar', name: 'Arabic', native: 'العربية' },
    MA: { code: 'ar', name: 'Arabic', native: 'العربية' },
    MD: { code: 'ro', name: 'Romanian', native: 'Română' },
    MM: { code: 'my', name: 'Myanmar (Burmese)', native: 'မြန်မာ' },
    MN: { code: 'mn', name: 'Mongolian', native: 'Монгол' },
    MX: { code: 'es', name: 'Spanish', native: 'Español' },
    MY: { code: 'ms', name: 'Malay', native: 'Bahasa Melayu' },
    NI: { code: 'es', name: 'Spanish', native: 'Español' },
    NL: { code: 'nl', name: 'Dutch', native: 'Nederlands' },
    NO: { code: 'no', name: 'Norwegian', native: 'Norsk' },
    NP: { code: 'ne', name: 'Nepali', native: 'नेपाली' },
    OM: { code: 'ar', name: 'Arabic', native: 'العربية' },
    PA: { code: 'es', name: 'Spanish', native: 'Español' },
    PE: { code: 'es', name: 'Spanish', native: 'Español' },
    PH: { code: 'tl', name: 'Filipino', native: 'Tagalog' },
    PK: { code: 'ur', name: 'Urdu', native: 'اردو' },
    PL: { code: 'pl', name: 'Polish', native: 'Polski' },
    PR: { code: 'es', name: 'Spanish', native: 'Español' },
    PS: { code: 'ar', name: 'Arabic', native: 'العربية' },
    PT: { code: 'pt', name: 'Portuguese', native: 'Português' },
    PY: { code: 'es', name: 'Spanish', native: 'Español' },
    QA: { code: 'ar', name: 'Arabic', native: 'العربية' },
    RO: { code: 'ro', name: 'Romanian', native: 'Română' },
    RS: { code: 'sr', name: 'Serbian', native: 'Српски' },
    RU: { code: 'ru', name: 'Russian', native: 'Русский' },
    SA: { code: 'ar', name: 'Arabic', native: 'العربية' },
    SD: { code: 'ar', name: 'Arabic', native: 'العربية' },
    SE: { code: 'sv', name: 'Swedish', native: 'Svenska' },
    SI: { code: 'sl', name: 'Slovenian', native: 'Slovenščina' },
    SK: { code: 'sk', name: 'Slovak', native: 'Slovenčina' },
    SN: { code: 'fr', name: 'French', native: 'Français' },
    SO: { code: 'so', name: 'Somali', native: 'Soomaali' },
    SV: { code: 'es', name: 'Spanish', native: 'Español' },
    SY: { code: 'ar', name: 'Arabic', native: 'العربية' },
    TH: { code: 'th', name: 'Thai', native: 'ไทย' },
    TJ: { code: 'tg', name: 'Tajik', native: 'Тоҷикӣ' },
    TN: { code: 'ar', name: 'Arabic', native: 'العربية' },
    TR: { code: 'tr', name: 'Turkish', native: 'Türkçe' },
    TW: { code: 'zh-TW', name: 'Chinese (Traditional)', native: '繁體中文' },
    TZ: { code: 'sw', name: 'Swahili', native: 'Kiswahili' },
    UA: { code: 'uk', name: 'Ukrainian', native: 'Українська' },
    UY: { code: 'es', name: 'Spanish', native: 'Español' },
    UZ: { code: 'uz', name: 'Uzbek', native: 'Oʻzbek' },
    VE: { code: 'es', name: 'Spanish', native: 'Español' },
    VN: { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
    YE: { code: 'ar', name: 'Arabic', native: 'العربية' },
};
const regionDisplayNames = (() => {
    try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; }
})();

app.get('/api/geo-lang', (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    const savedLang = getPreferredLang(req);
    const rawIp = req.ip || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '';
    const cleanIp = rawIp.replace(/^::ffff:/, '').trim();
    const geo = cleanIp ? geoip.lookup(cleanIp) : null;
    const country = geo?.country || null;
    let countryName = country || '';
    if (country && regionDisplayNames) {
        try { countryName = regionDisplayNames.of(country) || country; } catch { }
    }
    const mapped = country ? (COUNTRY_LANG_MAP[country] || null) : null;
    const acceptLangHeader = String(req.headers['accept-language'] || '').split(',')[0].trim().split(';')[0];
    const primaryBrowserCode = acceptLangHeader ? acceptLangHeader.split('-')[0].toLowerCase() : '';
    return res.json({
        ok: true,
        country,
        countryName,
        lang: mapped,
        browserLang: primaryBrowserCode && primaryBrowserCode !== 'en' ? acceptLangHeader : null,
        savedLang,
        suggest: Boolean(!savedLang && mapped && mapped.code !== 'en'),
    });
});

app.post('/api/geo-lang/preference', express.json(), (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    const raw = String(req.body?.lang || '').trim();
    if (!raw || !/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})?$/.test(raw)) {
        return res.status(400).json({ ok: false, error: 'Invalid language code' });
    }
    const result = setPreferredLang(req, res, raw);
    return res.json({ ok: true, ...result });
});

// ---------- Admin (must come BEFORE static so /admin routes aren't shadowed) ----------
app.use('/api/admin', adminRouter);

// /admin → redirect to /admin.html (only if admin)
app.get('/admin', (req, res) => {
    if (!req.user || (!req.user.is_admin && !req.user.original_admin_id)) {
        return res.redirect('/login?next=/admin.html');
    }
    res.redirect('/admin.html');
});

// /app → main viewer (app.html). Allows both authenticated users & guests!
app.get('/app.html', (req, res) => {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(301, '/app' + qs);
});

app.get('/app', (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.sendFile(path.join(__dirname, 'public', 'app.html'));
});

// ── Canonical 301 Redirects (eliminate .html duplicate indexing) ────────────
app.get('/index.html', (req, res) => {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(301, '/' + qs);
});

[
    ['/blog.html', '/blog'],
    ['/blog/index.html', '/blog'],
    ['/pricing.html', '/pricing'],
    ['/paper.html', '/paper'],
    ['/privacy.html', '/privacy'],
    ['/terms.html', '/terms'],
    ['/contact.html', '/contact'],
    ['/refund.html', '/refund'],
    ['/whatsapp-chat-viewer.html', '/whatsapp-chat-viewer'],
    ['/whatsapp-wrapped.html', '/whatsapp-wrapped'],
    ['/whatsapp-chat-analyzer.html', '/whatsapp-chat-analyzer'],
].forEach(([fromPath, toPath]) => {
    app.get(fromPath, (req, res) => {
        const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, toPath + qs);
    });
});

// ── Clean SEO Friendly URLs for Tool Pages, Info Pages & Blog Hub ──────────
[
    ['/whatsapp-chat-viewer', 'whatsapp-chat-viewer.html'],
    ['/whatsapp-wrapped', 'whatsapp-wrapped.html'],
    ['/whatsapp-chat-analyzer', 'whatsapp-chat-analyzer.html'],
    ['/pricing', 'pricing.html'],
    ['/paper', 'paper.html'],
    ['/privacy', 'privacy.html'],
    ['/terms', 'terms.html'],
    ['/contact', 'contact.html'],
    ['/refund', 'refund.html'],
].forEach(([routePath, fileName]) => {
    app.get(routePath, (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(path.join(__dirname, 'public', fileName));
    });
});

app.get(['/blog', '/blog/'], (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(path.join(__dirname, 'public', 'blog.html'));
});

// Non-indexable utility/auth pages
app.get(['/login', '/login.html'], (req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});
app.get(['/forgot', '/forgot.html'], (req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.sendFile(path.join(__dirname, 'public', 'forgot.html'));
});
app.get(['/reset', '/reset.html'], (req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.sendFile(path.join(__dirname, 'public', 'reset.html'));
});
app.get(['/billing-success', '/billing-success.html', '/verify-success', '/verify-success.html', '/verify-failed', '/verify-failed.html'], (req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const clean = req.path.replace(/^\//, '').replace(/\.html$/, '') + '.html';
    res.sendFile(path.join(__dirname, 'public', clean));
});

// Consolidate 14 overlapping thin brand-essay blog slugs → /paper (301 permanent)
const CONSOLIDATED_BLOG_SLUGS = new Set([
    'emotional-purpose-of-onlinekotha',
    'the-emotional-purpose-of-onlinekotha',
    'the-meaning-behind-the-name-kotha',
    'redefining-the-word-kotha',
    'reclaiming-kotha-a-digital-sanctuary',
    'onlinekotha-app-experience',
    'kotha-app-smooth-experience',
    'how-onlinekotha-com-transforms-chat-history',
    'how-onlinekotha-redefines-memories',
    'changing-the-narrative-onlinekotha',
    'the-vision-behind-onlinekotha',
    'ai-whatsapp-chat-memory-kotha',
    'ai-whatsapp-chat-memory-preservation',
    'why-kotha-is-the-best-ai-whatsapp-memory-app',
]);

// Extensionless blog article URLs e.g. /blog/how-to-export-whatsapp-chat
app.get('/blog/:slug', (req, res, next) => {
    const rawSlug = req.params.slug;
    const isHtml = rawSlug.endsWith('.html');
    const cleanSlug = isHtml ? rawSlug.slice(0, -5) : rawSlug;

    if (CONSOLIDATED_BLOG_SLUGS.has(cleanSlug)) {
        return res.redirect(301, '/paper');
    }

    const fullPath = path.join(__dirname, 'public', 'blog', `${cleanSlug}.html`);
    if (fs.existsSync(fullPath)) {
        if (isHtml) {
            const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
            return res.redirect(301, `/blog/${cleanSlug}${qs}`);
        }
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        return res.sendFile(fullPath);
    }
    next();
});

// Share Target fallback — if the service worker isn't active yet, the shared
// POST hits the server. Just bounce into the app (SW handles it once installed).
app.post('/share-target', (req, res) => res.redirect(303, '/app?shared=failed'));
app.get('/share-target', (req, res) => res.redirect('/app'));

// Health check
const healthQuery = db.prepare('SELECT 1 FROM sqlite_master LIMIT 1');
app.get('/healthz', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        healthQuery.get();
        await fs.promises.access(SRC_DIR, fs.constants.W_OK);
        if (fs.promises.statfs) {
            const disk = await fs.promises.statfs(SRC_DIR);
            if (disk.bavail * disk.bsize < 256 * 1024 ** 2) throw new Error('Low storage');
        }
        res.json({ ok: true, time: Date.now() });
    } catch {
        res.status(503).json({ ok: false, time: Date.now() });
    }
});

// Static frontend (landing /, login, admin, css, js, etc.) with caching
app.get('/admin.html', (req, res) => {
    if (!req.user || (!req.user.is_admin && !req.user.original_admin_id)) {
        return res.redirect('/login?next=/admin.html');
    }
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});
app.get('/', (req, res, next) => {
    const ua = req.headers['user-agent'] || '';
    if (ua.includes('OnlineKothaApp')) {
        if (req.user) {
            return res.redirect('/app');
        }
        return res.redirect('/login');
    }
    next();
});

// Dedicated Social Preview Card Endpoints (for Twitterbot, Facebook, WhatsApp, LinkedIn, Discord)
const serveSocialCard = (req, res) => {
    const isJpg = req.path.endsWith('.jpg') || req.path.endsWith('.jpeg');
    const fileName = isJpg ? 'og-image.jpg' : 'og-image.png';
    const contentType = isJpg ? 'image/jpeg' : 'image/png';
    const filePath = path.join(__dirname, 'public', 'img', fileName);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.sendFile(filePath);
};
app.get([
    '/og-image.png', '/img/og-image.png', '/twitter-card.png', '/img/twitter-card.png',
    '/og-image.jpg', '/img/og-image.jpg', '/twitter-card.jpg', '/img/twitter-card.jpg',
    '/og-image.jpeg', '/img/og-image.jpeg'
], serveSocialCard);

// Allow serving .well-known for Android App Links / Apple App Site Association
app.use('/.well-known', express.static(path.join(__dirname, 'public', '.well-known'), {
    dotfiles: 'allow',
    setHeaders: (res) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Access-Control-Allow-Origin', '*');
    }
}));

// =========================================================================
// Secure Authenticated Route for Direct Message Attachments
// (Placed BEFORE express.static so private media is NEVER served statically)
// =========================================================================
function canAccessDMMedia(user, filename) {
    if (!user) return false;
    // 1. Admin or Admin Impersonating has full access to all media across all users
    if (user.is_admin || user.original_admin_id) return true;

    // 2. If the file was uploaded by this user in the current session
    if (filename.startsWith(`dm_u${user.id}_`)) return true;

    // 3. Check if user is participant (user_a, user_b, or sender) in the conversation
    try {
        const escapedFile = filename.replace(/[\\%_]/g, '\\$&');
        const msg = db.prepare(`
            SELECT m.id, m.sender_id, c.user_a, c.user_b
            FROM dm_messages m
            JOIN dm_conversations c ON c.id = m.conv_id
            WHERE m.media_url LIKE ? ESCAPE '\\' OR m.media_url LIKE ? ESCAPE '\\'
            LIMIT 1
        `).get(`%${escapedFile}`, `%${escapedFile}?%`);

        if (msg) {
            if (user.id === msg.user_a || user.id === msg.user_b || user.id === msg.sender_id) {
                return true;
            }
        }
    } catch (err) {
        console.error('[DM Media Auth Error]:', err);
    }
    return false;
}

app.get('/uploads/dm/:filename', (req, res) => {
    const rawFilename = req.params.filename;
    const filename = path.basename(rawFilename);

    let targetPath = path.join(dmUploadDir, filename);
    if (!fs.existsSync(targetPath)) {
        // Fallback for legacy files in public/uploads/dm during transition
        const legacyPath = path.join(__dirname, 'public', 'uploads', 'dm', filename);
        if (fs.existsSync(legacyPath)) {
            targetPath = legacyPath;
        } else {
            return res.status(404).send('File not found');
        }
    }

    if (!req.user) {
        return res.status(401).send('Unauthorized. Please log in to view this conversation media.');
    }

    if (!canAccessDMMedia(req.user, filename)) {
        return res.status(403).send('Forbidden. You do not have permission to view this media.');
    }

    const ext = path.extname(targetPath).toLowerCase();
    const dmMime = (ext === '.webm' && /voice|audio/i.test(filename))
        ? 'audio/webm'
        : (mediaRouter.STREAM_MIME_MAP && mediaRouter.STREAM_MIME_MAP[ext]);
    if (dmMime && mediaRouter.streamLocalMediaWithRange) {
        return mediaRouter.streamLocalMediaWithRange(req, res, targetPath, dmMime, 'private, max-age=86400');
    }

    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.sendFile(targetPath);
});

// Main static files: strictly IGNORE dotfiles to prevent leaking .DS_Store, .env, or other hidden files
app.use(express.static(path.join(__dirname, 'public'), {
    maxAge: '365d',
    etag: true,
    dotfiles: 'ignore',
    setHeaders: (res, filePath) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Vary', 'Accept-Encoding');
        if (filePath.endsWith('/sw.js') || filePath.endsWith('.html') || filePath.endsWith('.txt') || filePath.endsWith('.xml') || filePath.endsWith('.json')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=2592000');
        } else if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
            res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
        }
    }
}));


// Helper to get storage directory for either User or Guest
function getOwnerId(req, res) {
    if (req.user) return req.user.id;
    return getOrCreateGuestId(req, res);
}

// Media: serve only the requesting user's files
const mediaRouter = require('./server/routes/media.routes');
app.use('/media', mediaRouter);
app.use('/api/media', mediaRouter);

const chatRouter = require('./server/routes/chat.routes');
app.use('/api', chatRouter);

const uploadRouter = require('./server/routes/upload.routes');
app.use('/api/upload', uploadRouter);

app.use('/api/ai', aiRouter);


app.use('/api/global-chat', globalChatRouter);
app.use('/api/contact', contactRouter);

const demoRouter = require('./server/routes/demo.routes');
app.use('/api/demo-chat', demoRouter);

const dodoRouter = require('./server/routes/dodo.routes');
app.use('/api/dodo', dodoRouter);

const analyticsRouter = require('./server/routes/analytics.routes');
app.use('/api/analytics', analyticsRouter);

// ─────────────────────────────────────────────
// DM REST API
// ─────────────────────────────────────────────

// Search user by email (exact match, privacy: only returns id + display_name + avatar_url)
app.get('/api/dm/search', requireUser, (req, res) => {
    const email = (req.query.email || '').toLowerCase().trim();
    if (!email) return res.status(400).json({ error: 'email required' });
    if (email === req.user.email) return res.status(400).json({ error: 'That\'s you!' });

    const found = db.prepare(
        'SELECT id, display_name, avatar_url, email FROM users WHERE LOWER(email) = ?'
    ).get(email);
    if (!found) return res.json({ user: null });

    res.json({
        user: {
            id: found.id,
            display_name: found.display_name || found.email.split('@')[0],
            avatar_url: found.avatar_url,
            // email intentionally NOT returned — privacy: only you know the email you searched
        },
    });
});

// ─────────────────────────────────────────────
// DM Presence & Real-time State Store + Admin Telemetry Bus
// ─────────────────────────────────────────────
const onlineUsers = new Map(); // userId → Set of socketIds
const onlineGuests = new Map(); // guestId → Set of socketIds
const impersonatorSockets = new Set(); // socketId of sockets that are currently impersonating
app.locals.onlineUsers = onlineUsers;
app.locals.onlineGuests = onlineGuests;
app.locals.impersonatorSockets = impersonatorSockets;

function isRealUserOnline(uid) {
    if (!onlineUsers || uid === undefined || uid === null) return false;
    const sids = onlineUsers.get(uid) || onlineUsers.get(Number(uid)) || onlineUsers.get(String(uid));
    if (!sids || sids.size === 0) return false;
    for (const sid of sids) {
        if (!impersonatorSockets.has(sid)) return true;
    }
    return false;
}
function isGuestOnline(guestId) {
    if (!onlineGuests || !guestId) return false;
    const sids = onlineGuests.get(String(guestId));
    if (!sids || sids.size === 0) return false;
    for (const sid of sids) {
        if (!impersonatorSockets.has(sid)) return true;
    }
    return false;
}
app.locals.isRealUserOnline = isRealUserOnline;
app.locals.isGuestOnline = isGuestOnline;

function emitAdminEvent(eventName, payload = {}) {
    try {
        io.to('admin-live').emit(eventName, { ...payload, ts: payload.ts || Date.now() });
    } catch (_) {}
}
app.locals.emitAdminEvent = emitAdminEvent;

function getPresenceSnapshot() {
    const userIds = Array.from(onlineUsers.keys()).filter(id => Number(id) > 0 && isRealUserOnline(id));
    const guestIds = Array.from(onlineGuests.keys()).filter(gid => isGuestOnline(gid));
    return {
        onlineUserIds: userIds,
        onlineGuestIds: guestIds,
        onlineUsersCount: userIds.length,
        onlineGuestsCount: guestIds.length,
        totalLive: userIds.length + guestIds.length,
    };
}
app.locals.getPresenceSnapshot = getPresenceSnapshot;

function disconnectUserSockets(uid) {
    const targets = [];
    const s1 = onlineUsers.get(Number(uid)) || onlineUsers.get(String(uid));
    if (s1) targets.push(...s1);
    const s2 = typeof uid === 'string' && uid.startsWith('gst_') ? onlineGuests.get(uid) : null;
    if (s2) targets.push(...s2);
    for (const sid of targets) {
        const s = io.sockets.sockets.get(sid);
        if (s) {
            try { s.disconnect(true); } catch (_) {}
        }
    }
}
app.locals.disconnectUserSockets = disconnectUserSockets;

function disconnectIpSockets(ip) {
    const norm = firewall.normalizeIp(ip);
    if (!norm) return;
    for (const [, s] of io.sockets.sockets) {
        if (s.clientIp && s.clientIp === norm) {
            try { s.disconnect(true); } catch (_) {}
        }
    }
}
app.locals.disconnectIpSockets = disconnectIpSockets;

// Get or create a DM conversation with another user
app.post('/api/dm/conversations', requireUser, (req, res) => {
    const otherId = Number(req.body.user_id);
    if (!otherId || otherId === req.user.id) return res.status(400).json({ error: 'invalid user_id' });

    const other = db.prepare('SELECT id, display_name, avatar_url, email FROM users WHERE id = ?').get(otherId);
    if (!other) return res.status(404).json({ error: 'User not found' });

    // Canonical order: smaller id = user_a
    const [a, b] = req.user.id < otherId ? [req.user.id, otherId] : [otherId, req.user.id];

    db.prepare(
        'INSERT OR IGNORE INTO dm_conversations (user_a, user_b, created_at) VALUES (?, ?, ?)'
    ).run(a, b, Date.now());

    const conv = db.prepare(
        'SELECT id FROM dm_conversations WHERE user_a = ? AND user_b = ?'
    ).get(a, b);

    const nickRow = db.prepare('SELECT nickname FROM dm_contact_nicknames WHERE user_id = ? AND contact_id = ?').get(req.user.id, otherId);
    const originalName = other.display_name || other.email.split('@')[0];

    res.json({
        conv_id: conv.id,
        other: {
            id: other.id,
            display_name: nickRow ? nickRow.nickname : originalName,
            original_display_name: originalName,
            email: other.email,
            avatar_url: other.avatar_url,
        },
    });
});

// List all DM conversations for current user
app.get('/api/dm/conversations', requireUser, (req, res) => {
    const rows = db.prepare(`
        SELECT
            dc.id AS conv_id,
            CASE WHEN dc.user_a = ? THEN dc.user_b ELSE dc.user_a END AS other_id,
            (SELECT body FROM dm_messages WHERE conv_id = dc.id ORDER BY id DESC LIMIT 1) AS last_msg,
            (SELECT created_at FROM dm_messages WHERE conv_id = dc.id ORDER BY id DESC LIMIT 1) AS last_at,
            (SELECT COUNT(*) FROM dm_messages WHERE conv_id = dc.id AND sender_id != ? AND read_at IS NULL) AS unread
        FROM dm_conversations dc
        WHERE dc.user_a = ? OR dc.user_b = ?
        ORDER BY last_at DESC NULLS LAST
    `).all(req.user.id, req.user.id, req.user.id, req.user.id);

    const otherIds = [...new Set(rows.map(r => Number(r.other_id)).filter(Boolean))];
    const usersById = new Map();
    const nicksById = new Map();
    if (otherIds.length > 0) {
        const ph = otherIds.map(() => '?').join(',');
        for (const u of db.prepare(`SELECT id, display_name, avatar_url, email FROM users WHERE id IN (${ph})`).all(...otherIds)) {
            usersById.set(u.id, u);
        }
        for (const n of db.prepare(`SELECT contact_id, nickname FROM dm_contact_nicknames WHERE user_id = ? AND contact_id IN (${ph})`).all(req.user.id, ...otherIds)) {
            nicksById.set(n.contact_id, n.nickname);
        }
    }

    const result = rows.map(r => {
        const u = usersById.get(r.other_id);
        const nick = nicksById.get(r.other_id);
        const originalName = u ? (u.display_name || u.email.split('@')[0]) : 'User';
        return {
            conv_id: r.conv_id,
            other: {
                id: u ? u.id : r.other_id,
                display_name: nick || originalName,
                original_display_name: originalName,
                email: u ? u.email : '',
                avatar_url: u ? u.avatar_url : null,
            },
            last_msg: r.last_msg || '',
            last_at: r.last_at || 0,
            unread: r.unread || 0,
        };
    });

    res.json(result);
});

// Set custom nickname for a contact
app.put('/api/dm/contacts/:contactId/nickname', requireUser, (req, res) => {
    const contactId = Number(req.params.contactId);
    const nickname = (req.body?.nickname || '').trim();
    const userId = req.user.id;

    if (!contactId) return res.status(400).json({ error: 'Invalid contactId' });

    const contact = db.prepare('SELECT display_name, email FROM users WHERE id = ?').get(contactId);
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    const originalName = contact.display_name || contact.email.split('@')[0];

    if (!nickname) {
        db.prepare('DELETE FROM dm_contact_nicknames WHERE user_id = ? AND contact_id = ?').run(userId, contactId);
        return res.json({ ok: true, nickname: null, display_name: originalName, original_display_name: originalName });
    }

    db.prepare(`
        INSERT INTO dm_contact_nicknames (user_id, contact_id, nickname, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, contact_id) DO UPDATE SET nickname = excluded.nickname, updated_at = excluded.updated_at
    `).run(userId, contactId, nickname, Date.now());

    res.json({ ok: true, nickname, display_name: nickname, original_display_name: originalName });
});

// Get messages for a conversation (paginated, newest first)
// Clear all messages in a DM conversation (soft-delete for this user only)
app.delete('/api/dm/conversations/:id/messages', requireUser, (req, res) => {
    const convId = Number(req.params.id);
    const conv = db.prepare(
        'SELECT * FROM dm_conversations WHERE id = ? AND (user_a = ? OR user_b = ?)'
    ).get(convId, req.user.id, req.user.id);
    if (!conv) return res.status(403).json({ error: 'Not your conversation' });

    // Hard delete all messages in this conversation
    db.prepare('DELETE FROM dm_messages WHERE conv_id = ?').run(convId);
    res.json({ ok: true });
});

// Delete own DM message
app.delete('/api/dm/messages/:id', requireUser, (req, res) => {
    const msgId = Number(req.params.id);
    const msg = db.prepare('SELECT * FROM dm_messages WHERE id = ?').get(msgId);
    if (!msg) return res.status(404).json({ error: 'Not found' });
    if (msg.sender_id !== req.user.id) return res.status(403).json({ error: 'Not your message' });

    db.prepare('UPDATE dm_messages SET body = ?, type = ? WHERE id = ?')
      .run('This message was deleted', 'deleted', msgId);

    // Notify both users via socket
    const conv = db.prepare('SELECT * FROM dm_conversations WHERE id = ?').get(msg.conv_id);
    if (conv) {
        const otherId = conv.user_a === req.user.id ? conv.user_b : conv.user_a;
        [req.user.id, otherId].forEach(uid => {
            const sockets = onlineUsers.get(uid);
            if (sockets) sockets.forEach(sid => io.to(sid).emit('dm:deleted', { msg_id: msgId, conv_id: msg.conv_id }));
        });
    }
    res.json({ ok: true });
});

// HTTP fallback for sending a message (used when socket.io isn't connected yet)
app.post('/api/dm/upload', requireUser, dmUpload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const url = `/uploads/dm/${req.file.filename}`;
    res.json({ url });
});

app.post('/api/dm/conversations/:id/messages', requireUser, (req, res) => {
    const convId = Number(req.params.id);
    const body   = (req.body?.body || '').trim();
    const type   = req.body?.type || 'text';
    const media_url = req.body?.media_url || null;

    if (!body && !media_url) return res.status(400).json({ error: 'Empty message' });

    if (body && countWords(body) > 300) {
        return res.status(400).json({ error: 'Message exceeds limit (max 300 words). Please shorten your message to prevent server slowdown.' });
    }

    const burstCheck = checkBurstLimit(`dm_${req.user.id}`);
    if (!burstCheck.allowed) {
        return res.status(429).json({ error: burstCheck.error });
    }

    const conv = db.prepare(
        'SELECT * FROM dm_conversations WHERE id = ? AND (user_a = ? OR user_b = ?)'
    ).get(convId, req.user.id, req.user.id);
    if (!conv) return res.status(403).json({ error: 'Not your conversation' });

    const reply_to_id = req.body?.reply_to_id ? Number(req.body.reply_to_id) : null;

    const now    = Date.now();
    const result = db.prepare(
        'INSERT INTO dm_messages (conv_id, sender_id, body, type, media_url, created_at, read_at, reply_to_id) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)'
    ).run(convId, req.user.id, body, type, media_url, now, reply_to_id);

    const msg = {
        id: result.lastInsertRowid, conv_id: convId,
        sender_id: req.user.id, body, type, media_url: media_url,
        created_at: now, read_at: null, reply_to_id,
        display_name: req.user.display_name || req.user.email.split('@')[0],
        avatar_url: req.user.avatar_url,
    };

    // Attach replied-to message data strictly within this conversation
    if (reply_to_id) {
        const replied = db.prepare('SELECT dm.body, dm.type, dm.sender_id, u.display_name as reply_sender_name FROM dm_messages dm JOIN users u ON u.id = dm.sender_id WHERE dm.id = ? AND dm.conv_id = ?').get(reply_to_id, convId);
        if (replied) {
            msg.reply_to_body = replied.body;
            msg.reply_to_type = replied.type;
            msg.reply_to_sender_name = replied.reply_sender_name;
            msg.reply_to_sender_id = replied.sender_id;
        }
    }

    // Push via socket.io if the other user is online
    const otherId = conv.user_a === req.user.id ? conv.user_b : conv.user_a;
    [req.user.id, otherId].forEach(uid => {
        const sockets = onlineUsers.get(uid);
        if (sockets) sockets.forEach(sid => io.to(sid).emit('dm:message', msg));
    });

    res.json(msg);
});

app.get('/api/dm/conversations/:id/messages', requireUser, (req, res) => {
    const convId = Number(req.params.id);
    const conv = db.prepare(
        'SELECT * FROM dm_conversations WHERE id = ? AND (user_a = ? OR user_b = ?)'
    ).get(convId, req.user.id, req.user.id);
    if (!conv) return res.status(403).json({ error: 'Not your conversation' });

    const before = Number(req.query.before) || Date.now() + 1000;
    const after  = Number(req.query.after)  || 0;
    const msgs = db.prepare(`
        SELECT dm.*, u.display_name, u.avatar_url, u.email,
               r.body as reply_to_body, r.type as reply_to_type, r.sender_id as reply_to_sender_id,
               ru.display_name as reply_to_sender_name
        FROM dm_messages dm
        JOIN users u ON u.id = dm.sender_id
        LEFT JOIN dm_messages r ON r.id = dm.reply_to_id
        LEFT JOIN users ru ON ru.id = r.sender_id
        WHERE dm.conv_id = ? AND dm.created_at < ? AND dm.created_at > ?
        ORDER BY dm.created_at DESC
        LIMIT 40
    `).all(convId, before, after);

    // Mark messages as read
    const now = Date.now();
    const updateResult = db.prepare(
        'UPDATE dm_messages SET read_at = ? WHERE conv_id = ? AND sender_id != ? AND read_at IS NULL'
    ).run(now, convId, req.user.id);

    if (updateResult.changes > 0) {
        const otherId = conv.user_a === req.user.id ? conv.user_b : conv.user_a;
        const sockets = onlineUsers.get(otherId);
        if (sockets) {
            sockets.forEach(sid => io.to(sid).emit('dm:read', { conv_id: convId }));
        }
    }

    // Include my_id so frontend knows which side is "me" — guaranteed correct
    res.json({ messages: msgs.reverse(), my_id: req.user.id });
});

// DM Presence API endpoint
app.get('/api/dm/presence', requireUser, (req, res) => {
    const onlineIds = Array.from(onlineUsers.keys());
    res.json({ online_user_ids: onlineIds });
});

// ─────────────────────────────────────────────
// Socket.IO — real-time DM
// ─────────────────────────────────────────────

io.use((socket, next) => {
    // Authenticate via session cookie or guest cookie
    const req = socket.request;
    cookieParser()(req, {}, () => {});
    authMiddleware(req, {}, () => {});
    if (req.user) {
        socket.user = req.user;
        return next();
    }
    const gid = req.cookies && req.cookies.kotha_guest_id;
    if (gid && typeof gid === 'string' && /^gst_[a-f0-9]+$/i.test(gid)) {
        socket.guestId = gid;
        return next();
    }
    return next(new Error('Unauthorized'));
});

io.on('connection', (socket) => {
    // Guest presence socket (read-only telemetry; cannot send DMs)
    if (!socket.user && socket.guestId) {
        const gid = socket.guestId;
        const wasOnline = isGuestOnline(gid);
        if (!onlineGuests.has(gid)) onlineGuests.set(gid, new Set());
        onlineGuests.get(gid).add(socket.id);
        if (!wasOnline) {
            emitAdminEvent('admin:presence', getPresenceSnapshot());
        }
        socket.on('disconnect', () => {
            const set = onlineGuests.get(gid);
            if (set) {
                set.delete(socket.id);
                if (set.size === 0) onlineGuests.delete(gid);
            }
            if (!isGuestOnline(gid)) {
                emitAdminEvent('admin:presence', getPresenceSnapshot());
            }
        });
        return;
    }

    const uid = socket.user.id;
    const isImpersonating = Boolean(socket.user && socket.user.is_impersonating);
    socket.is_impersonating = isImpersonating;

    if (socket.user && (socket.user.is_admin || socket.user.original_admin_id)) {
        socket.join('admin-live');
        socket.emit('admin:presence', getPresenceSnapshot());
    }

    if (isImpersonating) {
        impersonatorSockets.add(socket.id);
    }

    const guestTargetId = isImpersonating && socket.user.guest_id ? socket.user.guest_id : null;
    if (guestTargetId) {
        if (!onlineGuests.has(guestTargetId)) onlineGuests.set(guestTargetId, new Set());
        onlineGuests.get(guestTargetId).add(socket.id);
    }

    const wasRealOnline = isRealUserOnline(uid);

    if (!onlineUsers.has(uid)) onlineUsers.set(uid, new Set());
    onlineUsers.get(uid).add(socket.id);

    // ONLY real users (NOT admin impersonators) update last_active_at and trigger user:online
    if (!isImpersonating && uid > 0) {
        updateLastActive(uid);
        if (!wasRealOnline) {
            io.emit('user:online', { user_id: uid });
            emitAdminEvent('admin:presence', getPresenceSnapshot());
        }
    }

    // Send immediate initial presence list of REAL online users to this socket
    const currentOnlineIds = Array.from(onlineUsers.keys()).filter(id => Number(id) > 0 && isRealUserOnline(id));
    socket.emit('presence:init', { online_user_ids: currentOnlineIds });

    socket.on('dm:get_presence', () => {
        const currentRealOnlineIds = Array.from(onlineUsers.keys()).filter(id => Number(id) > 0 && isRealUserOnline(id));
        socket.emit('presence:init', { online_user_ids: currentRealOnlineIds });
    });

    socket.on('dm:send', (data) => {
        if (uid <= 0) return;
        const freshUser = db.prepare('SELECT is_suspended FROM users WHERE id = ?').get(uid);
        if (!freshUser || freshUser.is_suspended) {
            socket.emit('dm:error', { error: 'Account unavailable or suspended.' });
            return socket.disconnect(true);
        }
        const { conv_id, body } = data;
        const type = data.type || 'text';
        const media_url = data.media_url || null;
        
        if (!conv_id) return;
        if ((!body || !body.trim()) && !media_url) return;

        if (body && countWords(body) > 300) {
            return socket.emit('dm:error', { error: 'Message exceeds limit (max 300 words). Please shorten your message to prevent server slowdown.' });
        }

        const burstCheck = checkBurstLimit(`dm_${uid}`);
        if (!burstCheck.allowed) {
            return socket.emit('dm:error', { error: burstCheck.error });
        }

        // Verify sender is part of this conversation
        const conv = db.prepare(
            'SELECT * FROM dm_conversations WHERE id = ? AND (user_a = ? OR user_b = ?)'
        ).get(conv_id, uid, uid);
        if (!conv) return;

        const reply_to_id = data.reply_to_id ? Number(data.reply_to_id) : null;

        const now = Date.now();
        const result = db.prepare(
            'INSERT INTO dm_messages (conv_id, sender_id, body, type, media_url, created_at, reply_to_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(conv_id, uid, body ? body.trim() : '', type, media_url, now, reply_to_id);

        const msg = {
            id: result.lastInsertRowid,
            conv_id,
            sender_id: uid,
            body: body ? body.trim() : '',
            type,
            media_url,
            created_at: now,
            read_at: null,
            reply_to_id,
            display_name: socket.user.display_name || socket.user.email.split('@')[0],
            avatar_url: socket.user.avatar_url,
        };

        // Attach replied-to message data strictly within this conversation
        if (reply_to_id) {
            const replied = db.prepare('SELECT dm.body, dm.type, dm.sender_id, u.display_name as reply_sender_name FROM dm_messages dm JOIN users u ON u.id = dm.sender_id WHERE dm.id = ? AND dm.conv_id = ?').get(reply_to_id, conv_id);
            if (replied) {
                msg.reply_to_body = replied.body;
                msg.reply_to_type = replied.type;
                msg.reply_to_sender_name = replied.reply_sender_name;
                msg.reply_to_sender_id = replied.sender_id;
            }
        }

        // Send to both users (all their open sockets) + admin telemetry stream
        const otherId = conv.user_a === uid ? conv.user_b : conv.user_a;
        [uid, otherId].forEach(targetId => {
            const sockets = onlineUsers.get(targetId);
            if (sockets) sockets.forEach(sid => io.to(sid).emit('dm:message', msg));
        });
        emitAdminEvent('admin:dm', {
            conv_id,
            sender_id: uid,
            sender_name: msg.display_name,
            type: msg.type,
            preview: (msg.body || '').slice(0, 80),
        });

    });

    socket.on('dm:mark_read', ({ conv_id }) => {
        const conv = db.prepare(
            'SELECT * FROM dm_conversations WHERE id = ? AND (user_a = ? OR user_b = ?)'
        ).get(conv_id, uid, uid);
        if (!conv) return;

        const now = Date.now();
        const updateResult = db.prepare(
            'UPDATE dm_messages SET read_at = ? WHERE conv_id = ? AND sender_id != ? AND read_at IS NULL'
        ).run(now, conv_id, uid);

        if (updateResult.changes > 0) {
            const otherId = conv.user_a === uid ? conv.user_b : conv.user_a;
            const sockets = onlineUsers.get(otherId);
            if (sockets) {
                sockets.forEach(sid => io.to(sid).emit('dm:read', { conv_id }));
            }
        }
    });

    socket.on('dm:typing', ({ conv_id, typing }) => {
        if (!socket.is_impersonating) {
            updateLastActive(uid);
        }
        const conv = db.prepare(
            'SELECT * FROM dm_conversations WHERE id = ? AND (user_a = ? OR user_b = ?)'
        ).get(conv_id, uid, uid);
        if (!conv) return;
        const otherId = conv.user_a === uid ? conv.user_b : conv.user_a;
        const sockets = onlineUsers.get(otherId);
        if (sockets) sockets.forEach(sid => io.to(sid).emit('dm:typing', { conv_id, user_id: uid, typing }));
    });

    socket.on('disconnect', () => {
        const wasImpersonating = impersonatorSockets.has(socket.id);
        impersonatorSockets.delete(socket.id);

        if (guestTargetId) {
            const gSet = onlineGuests.get(guestTargetId);
            if (gSet) {
                gSet.delete(socket.id);
                if (gSet.size === 0) onlineGuests.delete(guestTargetId);
            }
        }

        const set = onlineUsers.get(uid);
        if (set) {
            set.delete(socket.id);
            if (set.size === 0) {
                onlineUsers.delete(uid);
            }
        }

        // Only emit user:offline if this was a real user and user has NO other real sockets
        if (!wasImpersonating && uid > 0 && !isRealUserOnline(uid)) {
            io.emit('user:offline', { user_id: uid });
            emitAdminEvent('admin:presence', getPresenceSnapshot());
        }
    });
});



// 404 fallback (must be last)
app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found' });
    }
    res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});

// Global Error Handler
app.use(errorHandler);

httpServer.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    try {
        const { healOrphanedGuestChats } = require('./server/guest');
        healOrphanedGuestChats();
    } catch (e) {
        console.error('healOrphanedGuestChats startup error:', e);
    }
    if (typeof adminRouter.syncProvidersFromEnv === 'function') {
        adminRouter.syncProvidersFromEnv();
    }
    if (!process.env.ENCRYPTION_SECRET) {
        console.warn('⚠️  ENCRYPTION_SECRET missing in .env — providers admin pages will fail');
    }
    if (!process.env.ADMIN_EMAIL) {
        console.warn('⚠️  ADMIN_EMAIL not set — signup with that email to become admin');
    }
    if (process.env.OPENROUTER_API_KEY) {
        console.log('✓ OpenRouter API key loaded from .env');
    }
    if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
        console.log('✓ Google Gemini API key loaded from .env');
    }
});
