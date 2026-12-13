const express = require('express');
const passport = require('passport');
const { Strategy: GoogleStrategy } = require('passport-google-oauth20');
const { db, getSetting } = require('./db');
const { createSession, checkIpAccountLimit } = require('./auth');
const integ = require('./integrations');
const geoip = require('geoip-lite');
const { sendWelcomeEmail } = require('./email');

const router = express.Router();
const { randomBytes } = require('crypto');
const stateCookie = { httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', path: '/api/auth/google/callback' };

function safeNextPath(raw, fallback = '/app') {
    if (typeof raw !== 'string') return fallback;
    const s = raw.trim();
    if (!s.startsWith('/') || s.startsWith('//') || /[\\\x00-\x1f]/.test(s)) return fallback;
    try {
        const url = new URL(s, 'https://local.invalid');
        if (url.origin !== 'https://local.invalid' || !/^\/(app|pricing|admin)(\.html)?\/?$/.test(url.pathname)) return fallback;
        return url.pathname + url.search;
    } catch { return fallback; }
}

function getBaseUrl(req) {
    const fixedBase = integ.get('integ.app.base_url') || process.env.PUBLIC_BASE_URL;
    if (fixedBase && process.env.NODE_ENV === 'production') {
        return fixedBase.replace(/\/+$/, '');
    }
    if (req) {
        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
        const host = req.get('host');
        if (host) return `${proto}://${host}`;
    }
    return (fixedBase || 'http://localhost:3000').replace(/\/+$/, '');
}

// Register Passport strategy lazily on each OAuth start. Idempotent.
let registeredFingerprint = null;

function ensureStrategy(req) {
    const clientId = integ.get('integ.oauth.google_client_id');
    const clientSecret = integ.get('integ.oauth.google_client_secret');
    if (!clientId || !clientSecret) return false;

    const callbackURL = `${getBaseUrl(req)}/api/auth/google/callback`;
    const fingerprint = `${clientId}|${clientSecret}|${callbackURL}`;
    if (fingerprint === registeredFingerprint) return true;

    passport.use(new GoogleStrategy({
        clientID: clientId,
        clientSecret: clientSecret,
        callbackURL,
        scope: ['profile', 'email'],
        passReqToCallback: true,
    }, (req, accessToken, refreshToken, profile, done) => {
        try {
            const email = (profile.emails?.[0]?.value || '').toLowerCase().trim();
            const googleId = profile.id;
            const displayName = profile.displayName || null;
            const avatarUrl = profile.photos?.[0]?.value || null;

            if (!email || !(profile.emails?.[0]?.verified === true || profile._json?.email_verified === true))
                return done(new Error('Verified Google email required'));

            let user = db.prepare('SELECT * FROM users WHERE google_id = ?').get(googleId);
            if (user) {
                // Refresh avatar/name on every Google login so it stays current
                db.prepare(
                    `UPDATE users SET display_name = COALESCE(?, display_name), avatar_url = COALESCE(?, avatar_url) WHERE id = ?`
                ).run(displayName, avatarUrl, user.id);
                user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
            }
            if (!user) {
                user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
                if (user) {
                    // Always update avatar/name from Google — keeps them fresh
                    db.prepare(
                        `UPDATE users SET google_id = ?, email_verified = 1,
                         display_name = COALESCE(?, display_name), avatar_url = COALESCE(?, avatar_url)
                         WHERE id = ?`
                    ).run(googleId, displayName, avatarUrl, user.id);
                    user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
                }
            }

            if (!user) {
                const ip = req.ip || req.socket.remoteAddress;
                checkIpAccountLimit(ip, email);

                const now = Date.now();
                const trialHours = Number(getSetting('trial_duration_hours', '24'));
                const trialExpiresAt = now + trialHours * 60 * 60 * 1000;
                const adminEmails = (process.env.ADMIN_EMAIL || '').toLowerCase().split(',').map(e => e.trim()).filter(Boolean);
                const isAdmin = adminEmails.includes(email) ? 1 : 0;

                let country = null;
                if (ip) {
                    const geo = geoip.lookup(ip);
                    if (geo) country = geo.country;
                }

                const info = db.prepare(
                    `INSERT INTO users
                       (email, password_hash, created_at, plan, trial_expires_at, is_admin,
                        email_verified, google_id, display_name, avatar_url, ip_address, country)
                     VALUES (?, '', ?, 'trial', ?, ?, 1, ?, ?, ?, ?, ?)`
                ).run(email, now, trialExpiresAt, isAdmin, googleId, displayName, avatarUrl, ip, country);
                user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
                user._isNewUser = true;
            }

            done(null, user);
        } catch (err) {
            done(err);
        }
    }));

    registeredFingerprint = fingerprint;
    return true;
}

function resetStrategy() {
    registeredFingerprint = null;
}

function configured() {
    return !!(integ.get('integ.oauth.google_client_id') && integ.get('integ.oauth.google_client_secret'));
}

router.get('/status', (req, res) => {
    res.json({ google: configured(), emailSignup: require('./email').configured() });
});

router.get('/google', (req, res, next) => {
    if (!ensureStrategy(req)) return res.redirect('/login?error=auth_failed');
    const target = safeNextPath(req.query.next, '/app');
    // The edge handles canonical host redirects. Keep the configured OAuth callback.
    const state = randomBytes(24).toString('hex');
    res.cookie('kotha_google', { state, target }, { ...stateCookie, maxAge: 600000 });
    passport.authenticate('google', {
        scope: ['profile', 'email'],
        state,
        session: false,
    })(req, res, next);
});

const driveStorage = require('./driveStorage');
router.get('/drive-status',(req,res)=>{
    if (!driveStorage.owner(req)) return res.sendStatus(403);
    const cfg=driveStorage.config();
    res.set('Cache-Control','no-store').json({connected:!!cfg,email:cfg?.email});
});
router.post('/drive-connect',(req,res)=>driveStorage.connect(req,res,getBaseUrl(req)+'/api/auth/google/callback'));
router.get('/google/callback', (req, res, next) => {
    if (String(req.query.state).startsWith('drive_')) return driveStorage.callback(req,res);
    if (!ensureStrategy(req)) return res.redirect('/login?error=auth_failed');
    const pending = req.cookies?.kotha_google;
    if (!pending?.state || pending.state !== req.query.state) return res.redirect('/login?error=auth_failed');
    res.clearCookie('kotha_google', stateCookie);
    passport.authenticate('google', { session: false }, (err, user) => {
        if (err) {
            console.error('OAuth callback error:', err);
            return res.redirect('/login?error=auth_failed');
        }
        if (!user) return res.redirect('/login?error=no_user');
        if (user.is_suspended) return res.redirect('/login?error=suspended');

        const { claimGuestData } = require('./guest');
        const guestId = req.cookies && req.cookies.kotha_guest_id;
        if (guestId) claimGuestData(guestId, user.id);

        const { token, expiresAt } = createSession(user.id);
        const IS_PROD = process.env.NODE_ENV === 'production';
        res.cookie('session', token, {
            httpOnly: true,
            sameSite: 'lax',
            path: '/',
            ...(IS_PROD && { secure: true }),
            expires: new Date(expiresAt),
        });
        res.clearCookie('kotha_guest_id', { path: '/' });

        const state = safeNextPath(pending.target, user.is_admin ? '/admin.html' : '/app');
        
        if (user._isNewUser) {
            sendWelcomeEmail(user.email, user.display_name).catch(err => console.error('OAuth welcome email failed:', err.message));
        }

        res.redirect(state);
    })(req, res, next);
});

router.get('/google/client-id', (req, res) => {
    res.json({ clientId: integ.get('integ.oauth.google_client_id') || '' });
});

// Google One-Tap (credential verification)
router.post('/google/onetap', async (req, res) => {
    try {
        const { credential } = req.body || {};
        if (!credential) return res.status(400).json({ error: 'credential required' });

        const clientId = integ.get('integ.oauth.google_client_id');
        if (!clientId) return res.status(503).json({ error: 'Google One-Tap not configured' });

        let payload = null;
        try {
            const { OAuth2Client } = require('google-auth-library');
            const client = new OAuth2Client(clientId);
            const ticket = await client.verifyIdToken({
                idToken: credential,
                audience: clientId,
            });
            payload = ticket.getPayload();
        } catch (authLibErr) {
            // Fallback: verify directly with Google's tokeninfo API using fetch
            try {
                const tokenResp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
                if (tokenResp.ok) {
                    const tokenData = await tokenResp.json();
                    if (tokenData.aud === clientId) {
                        payload = tokenData;
                    }
                }
            } catch (fetchErr) {
                console.error('Google One-Tap tokeninfo fallback error:', fetchErr);
            }
        }
        if (!payload || ![true, 'true'].includes(payload.email_verified)) {
            return res.status(400).json({ error: 'Invalid or unverified Google token' });
        }

        const googleId = payload.sub;
        const email = (payload.email || '').toLowerCase().trim();
        const displayName = payload.name || email.split('@')[0];
        const avatarUrl = payload.picture || null;

        let user = db.prepare('SELECT * FROM users WHERE google_id = ?').get(googleId);
        if (!user && email) {
            user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
            if (user) {
                db.prepare(
                    `UPDATE users SET google_id = ?, email_verified = 1,
                     display_name = COALESCE(?, display_name), avatar_url = COALESCE(?, avatar_url)
                     WHERE id = ?`
                ).run(googleId, displayName, avatarUrl, user.id);
                user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
            }
        }
        if (user && user.is_suspended) {
            return res.status(403).json({ error: 'This account has been suspended.' });
        }
        if (!user) {
            const ip = req.ip || req.socket.remoteAddress;
            checkIpAccountLimit(ip, email);

            const now = Date.now();
            const trialHours = Number(getSetting('trial_duration_hours', '72'));
            const trialExpiresAt = now + trialHours * 60 * 60 * 1000;
            const adminEmails = (process.env.ADMIN_EMAIL || '').split(',').map(e => e.toLowerCase().trim()).filter(Boolean);
            const isAdmin = adminEmails.includes(email) ? 1 : 0;

            let country = null;
            if (ip) {
                const geo = geoip.lookup(ip);
                if (geo) country = geo.country;
            }

            const info = db.prepare(
                `INSERT INTO users
                   (email, password_hash, created_at, plan, trial_expires_at, is_admin,
                    email_verified, google_id, display_name, avatar_url, ip_address, country)
                 VALUES (?, '', ?, 'trial', ?, ?, 1, ?, ?, ?, ?, ?)`
            ).run(email, now, trialExpiresAt, isAdmin, googleId, displayName, avatarUrl, ip, country);
            user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
            user._isNewUser = true;
        }

        const { claimGuestData } = require('./guest');
        const guestId = req.cookies && req.cookies.kotha_guest_id;
        if (guestId) claimGuestData(guestId, user.id);

        const { token, expiresAt } = createSession(user.id);
        const IS_PROD = process.env.NODE_ENV === 'production';
        res.cookie('session', token, {
            httpOnly: true,
            sameSite: 'lax',
            path: '/',
            ...(IS_PROD && { secure: true }),
            expires: new Date(expiresAt),
        });

        if (user._isNewUser) {
            sendWelcomeEmail(user.email, user.display_name).catch(err => console.error('One-Tap welcome email failed:', err.message));
        }

        const redirect = user.is_admin ? '/admin.html' : '/app';
        res.json({ ok: true, redirect, user: { id: user.id, email: user.email, display_name: user.display_name, avatar_url: user.avatar_url } });
    } catch (err) {
        console.error('Google One-Tap error:', err);
        res.status(500).json({ error: err.message });
    }
});

module.exports = { router, configured, resetStrategy };
