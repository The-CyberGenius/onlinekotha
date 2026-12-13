const fs = require('fs');
const { pipeline } = require('stream/promises');
const MAX_BYTES = 2 * 1024 ** 3;
const RESERVE = 256 * 1024 ** 2;
const completing = new Set();

async function checkSpace(bytes) {
    if (!fs.promises.statfs) return;
    const { bavail, bsize } = await fs.promises.statfs(TMP_DIR);
    if (bavail * bsize < bytes + RESERVE) {
        throw Object.assign(new Error('Not enough server storage to import this file. Try again later or export without media.'), {status:507});
    }
}
const path = require('path');
const multer = require('multer');
const unzipper = require('unzipper');
const { execFile } = require('child_process');
const { findChatFile, parseChatFile } = require('./parser');
const { getMessages } = require('./cache');
const { db, getSetting } = require('./db');

const SRC_DIR = path.join(__dirname, '..', 'src');
const TMP_DIR = path.join(__dirname, '..', '.tmp-uploads');

function ensureDir(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

ensureDir(SRC_DIR);
ensureDir(TMP_DIR);

// Clean up stale temporary upload sessions (> 2 hours old)
async function cleanupStaleTmpUploads() {
    try {
        const cutoff = Date.now() - 2 * 60 * 60 * 1000;
        for (const entry of await fs.promises.readdir(TMP_DIR)) {
            const full = path.join(TMP_DIR, entry);
            try {
                const stat = await fs.promises.stat(full);
                if (stat.mtimeMs < cutoff && !completing.has(entry)) {
                    await fs.promises.rm(full, { recursive:true, force:true });
                }
            } catch (err) {
                if (err.code !== 'ENOENT') console.warn('Temporary upload cleanup failed:', err.code);
            }
        }
    } catch (err) { console.warn('Temporary upload cleanup failed:', err.code); }
}
setInterval(cleanupStaleTmpUploads, 60 * 60 * 1000).unref();
cleanupStaleTmpUploads();

function userDir(userId) {
    const dir = path.join(SRC_DIR, `u_${userId}`);
    ensureDir(dir);
    return dir;
}

// Check guest and free-tier quotas before or during upload
function checkUploadQuota(req, res) {
    const { getGuestStatus } = require('./guest');
    let ownerId = (req.user && req.user.id > 0 && req.user.plan !== 'guest') ? req.user.id : null;
    let guestId = null;

    if (!ownerId) {
        const guestStatus = getGuestStatus(req, res);
        if (!guestStatus.canImportChat) {
            const maxGuestChats = getSetting('guest_max_chats', '1');
            return {
                allowed: false,
                status: 403,
                body: {
                    error: `Guest limit reached (${maxGuestChats}/${maxGuestChats} free chat imported). Please sign in with Google to import more chats.`,
                    requireAuth: true
                }
            };
        }
        guestId = guestStatus.guestId;
        ownerId = guestId;
    } else {
        const { effectivePlan } = require('./auth');
        const plan = effectivePlan(req.user);
        if (plan === 'free') {
            const FREE_MAX_CHATS = Number(getSetting('free_max_chats', '5'));
            const chatCount = db.prepare('SELECT COUNT(*) AS c FROM chats WHERE user_id = ? AND deleted_by_user = 0').get(req.user.id)?.c || 0;
            if (chatCount >= FREE_MAX_CHATS) {
                return {
                    allowed: false,
                    status: 403,
                    body: {
                        error: `Free plan allows up to ${FREE_MAX_CHATS} chats. Upgrade to Kotha Pro for unlimited chat imports!`,
                        upgrade: true
                    }
                };
            }
        }
    }

    const isGuest = Boolean(guestId) || !(req.user && req.user.id > 0 && req.user.plan !== 'guest');
    return { allowed: true, ownerId, guestId, isGuest };
}

// ── Standard Monolithic Multer (Legacy & Small uploads up to 2GB) ──
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const sessionId =
            req.uploadSessionId ||
            (req.uploadSessionId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
        const sessionDir = path.join(TMP_DIR, sessionId);
        ensureDir(sessionDir);
        cb(null, sessionDir);
    },
    filename: (req, file, cb) => {
        const relPath = file.originalname.replace(/\\/g, '/').replace(/^\/+/, '');
        const safe = relPath
            .split('/')
            .map(s => s.replace(/[^\w.\-() ]/g, '_'))
            .join('__');
        cb(null, safe);
    },
});

const upload = multer({
    storage,
    limits: { fileSize: 2048 * 1024 * 1024, fieldSize: 50 * 1024 * 1024 },
});

// ── Chunked Multer (5MB-50MB chunks) ──
const chunkStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadId = (req.query.uploadId || req.body.uploadId || req.uploadSessionId || `up_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
        req.uploadSessionId = uploadId;
        const chunkDir = path.join(TMP_DIR, uploadId, 'chunks');
        ensureDir(chunkDir);
        cb(null, chunkDir);
    },
    filename: (req, file, cb) => {
        const chunkIndex = parseInt(req.query.chunkIndex ?? req.body.chunkIndex, 10);
        const safeIndex = isNaN(chunkIndex) ? '0' : String(chunkIndex);
        cb(null, `chunk_${safeIndex}`);
    },
});

const uploadChunk = multer({
    storage: chunkStorage,
    limits: { fileSize: 50 * 1024 * 1024 },
});

// ── Individual File Multer (for multi-file / folder uploads) ──
const fileStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadId = (req.query.uploadId || req.body.uploadId || req.uploadSessionId || `up_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
        req.uploadSessionId = uploadId;
        const cleanParts = (req.query.relPath || file.originalname || '').replace(/\\/g, '/').split('/').filter(s => s && s !== '.' && s !== '..');
        cleanParts.pop(); // keep directory parts only
        const relDir = cleanParts.join('/');
        const baseTmp = path.resolve(TMP_DIR, uploadId, 'files');
        const targetDir = path.resolve(baseTmp, relDir);
        if (!targetDir.startsWith(baseTmp + path.sep) && targetDir !== baseTmp) {
            return cb(new Error('Invalid path'));
        }
        ensureDir(targetDir);
        cb(null, targetDir);
    },
    filename: (req, file, cb) => {
        const rawRel = (req.query.relPath || file.originalname || '').replace(/\\/g, '/');
        const base = path.basename(rawRel).replace(/[^\w.\-() ]/g, '_');
        cb(null, base || `file_${Date.now()}`);
    },
});

const uploadIndividualFile = multer({
    storage: fileStorage,
    limits: { fileSize: 2048 * 1024 * 1024 },
});

function sanitizeChatName(name) {
    return name.replace(/[^\w.\-() ]/g, '_').trim() || `chat_${Date.now()}`;
}

function uniqueChatDir(baseName, parentDir, ownerId, isGuest) {
    let name = baseName;
    let i = 1;
    const existsInDb = (n) => {
        try {
            if (isGuest) {
                return Boolean(db.prepare('SELECT 1 FROM chats WHERE guest_id = ? AND folder_name = ?').get(ownerId, n));
            } else {
                return Boolean(db.prepare('SELECT 1 FROM chats WHERE user_id = ? AND folder_name = ?').get(ownerId, n));
            }
        } catch { return false; }
    };
    while (fs.existsSync(path.join(parentDir, name)) || existsInDb(name)) {
        name = `${baseName} (${i++})`;
    }
    return path.join(parentDir, name);
}

async function extractZip(zipPath, destDir) {
    ensureDir(destDir);
    // Account for expansion before starting extraction, while the ZIP still exists.
    const directory = await unzipper.Open.file(zipPath).catch(() => {
        throw Object.assign(new Error('Cannot read this ZIP. Re-export the chat or select the TXT file.'), {status:400});
    });
    const expanded = directory.files.reduce((sum, entry) => sum + entry.uncompressedSize, 0);
    await checkSpace(expanded);
    // 1. Try system unzip (fastest, lowest memory overhead)
    try {
        await new Promise((resolve, reject) => {
            execFile('unzip', ['-o', '-q', zipPath, '-d', destDir], (err) => {
                if (err && err.code !== 1) reject(err);
                else resolve();
            });
        });
        if (findChatFile(destDir)) return;
    } catch (e) {
        console.warn('System unzip failed, falling back to node unzipper:', e.message);
    }
    // 2. Fallback to node stream unzipper
    try {
        await fs.createReadStream(zipPath).pipe(unzipper.Extract({ path: destDir })).promise();
    } catch (e) {
        const friendly = new Error('Could not unpack this .zip archive. If it is password-protected or corrupted, extract it first or re-export from WhatsApp.');
        friendly.status = 400;
        throw friendly;
    }
}

async function flattenSingleSubfolder(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
        .filter(e => e.name !== '__MACOSX' && e.name !== '.DS_Store' && !e.name.startsWith('._'));
    if (entries.length === 1 && entries[0].isDirectory()) {
        const inner = path.join(dir, entries[0].name);
        for (const f of await fs.promises.readdir(inner)) {
            if (f === '.DS_Store' || f.startsWith('._')) continue;
            await fs.promises.rename(path.join(inner, f), path.join(dir, f));
        }
        rmrf(inner);
    }
}

async function moveAllFiles(srcDir, destDir) {
    ensureDir(destDir);
    const stack = [srcDir];
    while (stack.length) {
        const cur = stack.pop();
        for (const entry of await fs.promises.readdir(cur, { withFileTypes: true })) {
            if (entry.name === '__MACOSX' || entry.name === '.DS_Store' || entry.name.startsWith('._')) {
                continue;
            }
            const full = path.join(cur, entry.name);
            if (entry.isDirectory()) {
                stack.push(full);
            } else {
                const targetPath = path.join(destDir, entry.name);
                if (!fs.existsSync(targetPath)) {
                    await fs.promises.rename(full, targetPath);
                }
            }
        }
    }
}

function rmrf(dir) {
    if (!fs.existsSync(dir)) return;
    try {
        fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {
        console.warn(`rmrf failed for ${dir}:`, e.message);
    }
}

// ── Merge chunks into final file with on-the-fly cleanup ──
async function mergeChunks({ chunkDir, totalChunks, finalFilePath, totalSize }) {
    // Validate before consuming any chunks. Stream with backpressure and
    // release each part as it is read instead of holding a second full copy.
    const parts = [];
    let size = 0;
    for (let i = 0; i < totalChunks; i++) {
        const part = path.join(chunkDir, 'chunk_' + i);
        const stat = await fs.promises.stat(part).catch(err => {
            if (err.code !== 'ENOENT') throw err;
            throw Object.assign(new Error('Upload incomplete. Please select the file again.'), {status:400});
        });
        size += stat.size;
        if (size > MAX_BYTES) throw Object.assign(new Error('Maximum upload size is 2 GB.'), {status:413});
        parts.push(part);
    }
    if (!size || (totalSize != null && Number(totalSize) !== size)) {
        throw Object.assign(new Error('Upload size mismatch. Please choose the file again.'), {status:400});
    }
    const hash = require('node:crypto').createHash('sha256');
    if (parts.length === 1) {
        for await (const bytes of fs.createReadStream(parts[0])) hash.update(bytes);
        await fs.promises.rename(parts[0], finalFilePath);
    } else {
        async function* source() {
            for (const part of parts) {
                for await (const bytes of fs.createReadStream(part, {highWaterMark:256 * 1024})) {
                    hash.update(bytes);
                    yield bytes;
                }
                await fs.promises.unlink(part);
            }
        }
        await pipeline(source(), fs.createWriteStream(finalFilePath, {flags:'wx'}));
    }
    await fs.promises.rm(chunkDir, {recursive:true, force:true});
    return hash.digest('hex');
}

// ── Common Chat Finalizer (processes extracted or uploaded files) ──
async function finalizeChatImport({ sessionDir, finalFilePath, fileName, originalName, ownerId, guestId, req, res }) {
    const myDir = userDir(ownerId);
    if (req.importDigest && !guestId) {
        const existing = db.prepare(`SELECT c.folder_name AS chat, c.display_name AS displayName, c.message_count AS messageCount
            FROM memory_imports i JOIN chats c ON c.id=i.chat_id
            WHERE i.digest=? AND c.user_id=? AND c.deleted_by_user=0`).get(req.importDigest,ownerId);
        if (existing && fs.existsSync(path.join(myDir, existing.chat))) {
            rmrf(sessionDir);
            return res.json({ok:true, duplicate:true, ...existing});
        }
    }
    let finalDir;
    let baseName;

    const isZip = (fileName || '').toLowerCase().endsWith('.zip');
    const isGuest = Boolean(guestId) || (req.user && req.user.plan === 'guest') || !req.user;

    if (isZip && finalFilePath && fs.existsSync(finalFilePath)) {
        const extractDir = path.join(sessionDir, 'extracted');
        ensureDir(extractDir);
        await extractZip(finalFilePath, extractDir);
        try { fs.unlinkSync(finalFilePath); } catch {}
        await flattenSingleSubfolder(extractDir);

        const chatFile = findChatFile(extractDir);
        if (!chatFile) {
            rmrf(sessionDir);
            return res.status(400).json({ error: 'No _chat.txt found inside zip' });
        }

        baseName = sanitizeChatName(path.basename(originalName || fileName, '.zip'));
        finalDir = uniqueChatDir(baseName, myDir, ownerId, isGuest);
        ensureDir(finalDir);
        try { await moveAllFiles(extractDir, finalDir); }
        catch (err) { rmrf(finalDir); throw err; }
    } else {
        const filesDir = fs.existsSync(path.join(sessionDir, 'files')) ? path.join(sessionDir, 'files') : sessionDir;
        const chatFile = findChatFile(filesDir);
        if (!chatFile) {
            rmrf(sessionDir);
            return res.status(400).json({ error: 'No _chat.txt found in uploaded file(s)' });
        }
        const ext = path.extname(originalName || fileName || 'chat.txt');
        let folderName = path.basename(originalName || fileName || 'chat.txt', ext).trim();
        if (!folderName || folderName.toLowerCase() === 'whatsapp_chat' || folderName.toLowerCase() === 'files') {
            const chatBase = path.basename(chatFile, path.extname(chatFile));
            folderName = chatBase.replace(/^whatsapp[\s_-]*chat[\s_-]*(with[\s_-]*)?[-–—]?\s*/i, '').trim() || `chat_${Date.now()}`;
        }
        baseName = sanitizeChatName(folderName);
        finalDir = uniqueChatDir(baseName, myDir, ownerId, isGuest);
        ensureDir(finalDir);
        try { await moveAllFiles(filesDir, finalDir); }
        catch (err) { rmrf(finalDir); throw err; }
    }

    rmrf(sessionDir);

    const folderName = path.basename(finalDir);
    let finalDisplayName = baseName;

    // Clean display name from common WhatsApp export prefixes/suffixes
    let cleaned = finalDisplayName.replace(/^whatsapp[\s_-]*chat[\s_-]*(with[\s_-]*)?[-–—]?\s*/i, '');
    cleaned = cleaned.replace(/_/g, ' ');
    cleaned = cleaned.replace(/[\s-]*\(?\d{4,}\)?[\s-]*$/g, '');
    cleaned = cleaned.replace(/[\s-]*\d{1,2}[\s/-]\d{1,2}[\s/-]\d{2,4}\s*$/g, '');
    cleaned = cleaned.replace(/[\s-]+\d+\s*$/g, '');
    cleaned = cleaned.replace(/\.(txt|zip|csv|json)\s*$/i, '');
    cleaned = cleaned.replace(/\s{2,}/g, ' ').trim();
    let targetName = cleaned || finalDisplayName;

    let message_count = 0;
    let is_group = 0;
    let participants = [];

    // Parse contact / group name, message count, participants
    try {
        const chatFilePath = findChatFile(finalDir);
        if (chatFilePath) {
            const parsedData = await getMessages(finalDir);
            message_count = parsedData.messages ? parsedData.messages.length : 0;
            is_group = parsedData.isGroup ? 1 : 0;
            participants = parsedData.participants || [];

            const realSenders = participants;
            const matchedSender = realSenders.find(s => {
                const sLow = s.toLowerCase();
                const tLow = targetName.toLowerCase();
                return sLow.includes(tLow) || tLow.includes(sLow);
            });

            const isGenericName = /^(_?chat|whatsapp[\s_-]*chat|shared[\s_-]*chat|files|export|messages|chat_\d+)$/i.test(targetName.trim());

            if (parsedData.isGroup) {
                if (matchedSender && !isGenericName) {
                    finalDisplayName = matchedSender;
                } else if (targetName && !isGenericName) {
                    finalDisplayName = `${targetName} (Group)`;
                } else {
                    finalDisplayName = `Group Chat (${realSenders.length} members)`;
                }
            } else if (realSenders.length > 0) {
                if (matchedSender && !isGenericName) {
                    finalDisplayName = matchedSender;
                } else {
                    if (realSenders.length >= 2) {
                        finalDisplayName = `${realSenders[0]} & ${realSenders[1]}`;
                    } else {
                        finalDisplayName = realSenders[0];
                    }
                }
            } else {
                finalDisplayName = isGenericName ? 'WhatsApp Chat' : targetName;
            }
        } else {
            finalDisplayName = targetName;
        }
    } catch (e) {
        console.warn('Could not parse contact name:', e.message);
        finalDisplayName = targetName;
    }

    if (message_count === 0) {
        rmrf(finalDir);
        return res.status(400).json({
            error: 'No WhatsApp messages were found in this file. Please upload a valid exported WhatsApp .txt or .zip chat log.'
        });
    }

    if (req.user && req.user.id > 0 && req.user.plan !== 'guest') {
        const save = () => {
            const info = db.prepare(
                `INSERT INTO chats (user_id, folder_name, display_name, created_at, message_count, is_group, participants)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`
            ).run(req.user.id, folderName, finalDisplayName, Date.now(), message_count, is_group, JSON.stringify(participants));
            if (req.attachArchive) req.attachArchive(info.lastInsertRowid);
        };
        try { if (req.attachArchive) db.transaction(save)(); else save(); }
        catch (error) { rmrf(finalDir); throw error; }
    } else {
        const effectiveGuestId = guestId || (req.user && req.user.guest_id);
        const { recordGuestChatImport } = require('./guest');
        db.prepare(
            `INSERT INTO chats (user_id, guest_id, folder_name, display_name, created_at, message_count, is_group, participants)
             VALUES (0, ?, ?, ?, ?, ?, ?, ?)`
        ).run(effectiveGuestId, folderName, finalDisplayName, Date.now(), message_count, is_group, JSON.stringify(participants));
        recordGuestChatImport(req, res);
    }

    if (!guestId && req.importDigest) {
        db.prepare('INSERT OR IGNORE INTO memory_imports(chat_id,digest) SELECT id,? FROM chats WHERE user_id=? AND folder_name=?')
            .run(req.importDigest,ownerId,folderName);
        require('./memories').claim(req,res);
    }

    if (typeof req.app?.locals?.emitAdminEvent === 'function') {
        req.app.locals.emitAdminEvent('admin:activity', {
            action: 'chat_uploaded',
            userId: (req.user && req.user.id > 0) ? req.user.id : guestId,
            displayName: finalDisplayName,
            messageCount: message_count,
        });
    }

    return res.json({
        ok: true,
        chat: folderName,
        displayName: finalDisplayName,
        messageCount: message_count,
    });
}

// ── Standard Monolithic Upload Handler ──
async function handleUpload(req, res) {
    try {
        const quota = checkUploadQuota(req, res);
        if (!quota.allowed) {
            if (req.uploadSessionId) rmrf(path.join(TMP_DIR, req.uploadSessionId));
            return res.status(quota.status).json(quota.body);
        }

        const files = req.files || [];
        if (!files.length) return res.status(400).json({ error: 'No files uploaded' });

        const sessionDir = path.join(TMP_DIR, req.uploadSessionId);
        const zipFile = files.find(f => f.originalname.toLowerCase().endsWith('.zip'));

        await finalizeChatImport({
            sessionDir,
            finalFilePath: zipFile ? zipFile.path : null,
            fileName: zipFile ? zipFile.originalname : files[0].originalname,
            originalName: zipFile ? zipFile.originalname : files[0].originalname,
            ownerId: quota.ownerId,
            guestId: quota.guestId,
            req,
            res
        });
    } catch (err) {
        console.error('Upload error:', err);
        if (req.uploadSessionId) rmrf(path.join(TMP_DIR, req.uploadSessionId));
        return res.status(500).json({ error: err.message || 'Upload failed' });
    }
}

// ── Chunk Handler ──
async function handleChunk(req, res) {
    try {
        const uploadId = (req.query.uploadId || req.body.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const chunkIndex = parseInt(req.query.chunkIndex ?? req.body.chunkIndex, 10);

        if (!req.file || !uploadId || !Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= 2048) {
            return res.status(400).json({ error: 'Missing uploadId or chunkIndex' });
        }

        // Check quota on chunk 0 so unauthorized/over-quota uploads abort immediately
        if (chunkIndex === 0) {
            const quota = checkUploadQuota(req, res);
            if (!quota.allowed) {
                rmrf(path.join(TMP_DIR, uploadId));
                return res.status(quota.status).json(quota.body);
            }
        }

        const session = path.join(TMP_DIR, uploadId);
        const total = Number(req.body.totalSize);
        if (total > MAX_BYTES) {
            rmrf(session);
            return res.status(413).json({error:'Maximum upload size is 2 GB.'});
        }
        const now = new Date();
        await fs.promises.utimes(session, now, now);
        try {
            await checkSpace(chunkIndex === 0 && Number.isFinite(total) ? Math.max(0, total - req.file.size) : 0);
        } catch (err) {
            if (err.status !== 507) throw err;
            rmrf(session);
            return res.status(507).json({error:err.message});
        }
        return res.json({ ok: true, chunkIndex, received: true });
    } catch (err) {
        console.error('handleChunk error:', err);
        return res.status(500).json({ error: err.message || 'Chunk save failed' });
    }
}

// Bound expensive merge/extract/parse jobs while keeping chunk transfers independent.
const pendingImports = [];
const busyOwners = new Set();
function drainImports() {
    const limit = process.memoryUsage().rss > 420 * 1024 ** 2 ? 1 : 2;
    while (busyOwners.size < limit) {
        const index = pendingImports.findIndex(entry => !busyOwners.has(entry.owner));
        if (index < 0) return;
        const {owner,run} = pendingImports.splice(index,1)[0];
        busyOwners.add(owner);
        run(() => { busyOwners.delete(owner); drainImports(); });
    }
}
function reserveImport(owner) {
    return new Promise(run => { pendingImports.push({owner,run}); drainImports(); });
}

// ── Chunk Complete Handler ──
async function handleChunkComplete(req, res) {
    const uploadId = (req.body.uploadId || req.query.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const totalChunks = parseInt(req.body.totalChunks || req.query.totalChunks, 10);
    const fileName = (req.body.fileName || 'whatsapp_chat.zip').replace(/[^a-zA-Z0-9._-]/g, '_');
    const originalName = req.body.originalName || fileName;

    if (!uploadId || isNaN(totalChunks) || totalChunks <= 0 || totalChunks > 2048 || !/\.(zip|txt)$/i.test(fileName)) {
        return res.status(400).json({ error: 'Invalid upload parameters' });
    }

    const sessionDir = path.join(TMP_DIR, uploadId);
    const chunkDir = path.join(sessionDir, 'chunks');

    if (!fs.existsSync(chunkDir)) {
        return res.status(400).json({ error: 'No chunks found for session' });
    }

    if (completing.has(uploadId)) return res.status(409).json({error:'Already processing this import.'});
    completing.add(uploadId);
    const release = await reserveImport(req.user?.id > 0 ? 'u'+req.user.id : 'g'+uploadId);
    try {
        const quota = checkUploadQuota(req, res);
        if (!quota.allowed) {
            rmrf(sessionDir);
            return res.status(quota.status).json(quota.body);
        }
        const finalFilePath = path.join(sessionDir, fileName);
        req.importDigest = await mergeChunks({ chunkDir, totalChunks, finalFilePath, totalSize:req.body.totalSize });

        await finalizeChatImport({
            sessionDir,
            finalFilePath,
            fileName,
            originalName,
            ownerId: quota.ownerId,
            guestId: quota.guestId,
            req,
            res
        });
    } catch (err) {
        console.error('Chunk complete error:', err);
        rmrf(sessionDir);
        if (err.code === 'ENOSPC') return res.status(507).json({error:'Server storage is full. Please retry later.'});
        return res.status(err.status || 500).json({ error: err.status ? err.message : 'Processing chat failed. Please try again.' });
    } finally {
        completing.delete(uploadId);
        release();
    }
}

// ── Multi-file Handlers (for folder uploads) ──
async function handleIndividualFile(req, res) {
    const uploadId = (req.query.uploadId || req.body.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const fileIndex = parseInt(req.query.fileIndex ?? req.body.fileIndex, 10);

    if (!uploadId) {
        return res.status(400).json({ error: 'Missing uploadId' });
    }

    if (fileIndex === 0) {
        const quota = checkUploadQuota(req, res);
        if (!quota.allowed) {
            rmrf(path.join(TMP_DIR, uploadId));
            return res.status(quota.status).json(quota.body);
        }
    }

    const now = new Date();
    try {
        await fs.promises.utimes(path.join(TMP_DIR, uploadId), now, now);
    } catch {
        return res.status(500).json({error:'Unable to update the upload session.'});
    }
    return res.json({ ok: true, received: true });
}

async function handleCompleteMultiFiles(req, res) {
    const uploadId = (req.body.uploadId || req.query.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const originalName = req.body.folderName || 'whatsapp_chat';

    if (!uploadId) {
        return res.status(400).json({ error: 'Invalid upload session' });
    }

    const sessionDir = path.join(TMP_DIR, uploadId);
    const quota = checkUploadQuota(req, res);
    if (!quota.allowed) {
        rmrf(sessionDir);
        return res.status(quota.status).json(quota.body);
    }

    try {
        await finalizeChatImport({
            sessionDir,
            finalFilePath: null,
            fileName: originalName,
            originalName,
            ownerId: quota.ownerId,
            guestId: quota.guestId,
            req,
            res
        });
    } catch (err) {
        console.error('Multi files complete error:', err);
        rmrf(sessionDir);
        return res.status(500).json({ error: err.message || 'Processing files failed' });
    }
}

module.exports = {
    TMP_DIR, checkSpace, reserveImport, finalizeChatImport,
    checkUploadQuota,
    upload,
    handleUpload,
    uploadChunk,
    handleChunk,
    handleChunkComplete,
    uploadIndividualFile,
    handleIndividualFile,
    handleCompleteMultiFiles,
    SRC_DIR,
    userDir,
};
