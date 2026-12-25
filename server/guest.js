const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, getSetting } = require('./db');

function getClientIp(req) {
    return req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
}

function getFingerprint(req) {
    const ip = getClientIp(req);
    const ua = req.headers['user-agent'] || '';
    const lang = req.headers['accept-language'] || '';
    return crypto.createHash('sha256').update(`${ip}|${ua}|${lang}`).digest('hex');
}

function getOrCreateGuestId(req, res) {
    if (req.user && req.user.guest_id) {
        return req.user.guest_id;
    }
    if (req.cookies && req.cookies.admin_impersonate_uid && String(req.cookies.admin_impersonate_uid).startsWith('gst_')) {
        return String(req.cookies.admin_impersonate_uid);
    }
    // If authenticated user or admin (and not impersonating a guest): NEVER treat them as guest or create guest session!
    if (req.user && (req.user.id > 0 || req.user.is_admin) && !req.user.is_impersonating) {
        if (res && req.cookies && req.cookies.kotha_guest_id) {
            res.clearCookie('kotha_guest_id', { path: '/' });
        }
        return null;
    }
    let guestId = req.cookies && req.cookies.kotha_guest_id;
    if (!guestId) {
        guestId = 'gst_' + crypto.randomBytes(16).toString('hex');
        if (res) {
            const IS_PROD = process.env.NODE_ENV === 'production';
            res.cookie('kotha_guest_id', guestId, {
                maxAge: 365 * 24 * 60 * 60 * 1000, // 1 year
                httpOnly: false,
                sameSite: 'lax',
                path: '/',
                ...(IS_PROD && { secure: true }),
            });
        }
    }
    return guestId;
}

function getGuestRecord(guestId, ip, fp, isImpersonating = false) {
    if (!guestId) return null;
    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);
    let row = db.prepare('SELECT * FROM guest_sessions WHERE id = ?').get(guestId);
    if (!row) {
        db.prepare(`
            INSERT INTO guest_sessions (id, ip, fingerprint, chats_imported, ai_messages_count, last_ai_date, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(guestId, ip, fp, 0, 0, today, now, now);
        row = db.prepare('SELECT * FROM guest_sessions WHERE id = ?').get(guestId);
    } else if (isImpersonating) {
        // Admin is inspecting: record admin_inspected_at, NEVER overwrite guest's original IP or updated_at!
        db.prepare('UPDATE guest_sessions SET admin_inspected_at = ? WHERE id = ?').run(now, guestId);
        row.admin_inspected_at = now;
    } else {
        // Real guest: update IP and updated_at
        db.prepare('UPDATE guest_sessions SET updated_at = ?, ip = COALESCE(?, ip), fingerprint = COALESCE(?, fingerprint) WHERE id = ?').run(now, ip, fp, guestId);
    }
    return row;
}

function getGuestStatus(req, res) {
    // If authenticated user or admin browsing as themselves: NEVER generate guest session or cookie!
    if (req.user && (req.user.id > 0 || req.user.is_admin) && !req.user.is_impersonating) {
        if (res && req.cookies && req.cookies.kotha_guest_id) {
            res.clearCookie('kotha_guest_id', { path: '/' });
        }
        return {
            guestId: null,
            chatsImported: 0,
            maxChats: 999,
            canImportChat: true,
            aiMsgsUsed: 0,
            maxAiMsgs: 999,
            canUseAI: true,
            chatsRemaining: 999,
            aiMsgsRemaining: 999,
            isUser: true,
            isAdmin: Boolean(req.user.is_admin)
        };
    }

    const isImpersonating = Boolean(
        (req.user && req.user.is_impersonating) ||
        (req.cookies && req.cookies.admin_impersonate_uid)
    );
    const guestId = getOrCreateGuestId(req, res);
    if (!guestId) return null;

    const ip = getClientIp(req);
    const fp = getFingerprint(req);
    const record = getGuestRecord(guestId, ip, fp, isImpersonating);

    const actualChats = db.prepare('SELECT COUNT(*) AS c FROM chats WHERE guest_id = ? AND (deleted_by_user = 0 OR deleted_by_user IS NULL)').get(guestId)?.c || 0;
    const GUEST_MAX_CHATS = Number(getSetting('guest_max_chats', '1'));
    const GUEST_MAX_AI_MSGS = Number(getSetting('guest_max_messages', '5'));

    // Count how many chats this guest currently has active
    const chatsImported = actualChats;

    // Device-level preview cap (id or browser/network fingerprint) + daily shared-IP anti-abuse cap
    // so CGNAT/hostel/office Wi-Fi users don't block brand-new visitors with another user's IP.
    const today = new Date().toISOString().slice(0, 10);
    const aggRow = db.prepare('SELECT MAX(ai_messages_count) AS max_ai FROM guest_sessions WHERE id = ? OR fingerprint = ?').get(guestId, fp);
    const ipDailyRow = db.prepare(`
        SELECT COALESCE(SUM(max_fp_ai), 0) AS ip_ai
        FROM (
            SELECT MAX(ai_messages_count) AS max_fp_ai
            FROM guest_sessions
            WHERE ip = ? AND last_ai_date = ?
            GROUP BY COALESCE(NULLIF(fingerprint, ''), id)
        )
    `).get(ip, today);
    const GUEST_IP_DAILY_CAP = Number(getSetting('guest_ip_daily_cap', '30'));
    const aiMsgsUsed = Math.max(record ? (record.ai_messages_count || 0) : 0, (aggRow && aggRow.max_ai) ? aggRow.max_ai : 0);
    const ipBlocked = (ipDailyRow?.ip_ai || 0) >= GUEST_IP_DAILY_CAP;

    return {
        guestId,
        chatsImported,
        maxChats: GUEST_MAX_CHATS,
        canImportChat: chatsImported < GUEST_MAX_CHATS,
        aiMsgsUsed,
        maxAiMsgs: GUEST_MAX_AI_MSGS,
        canUseAI: !ipBlocked && aiMsgsUsed < GUEST_MAX_AI_MSGS,
        chatsRemaining: Math.max(0, GUEST_MAX_CHATS - chatsImported),
        aiMsgsRemaining: ipBlocked ? 0 : Math.max(0, GUEST_MAX_AI_MSGS - aiMsgsUsed),
    };
}

function recordGuestChatImport(req, res) {
    if (req.user && req.user.is_impersonating) return;
    const guestId = getOrCreateGuestId(req, res);
    if (!guestId) return;
    const ip = getClientIp(req);
    const fp = getFingerprint(req);
    getGuestRecord(guestId, ip, fp);

    const now = Date.now();
    db.prepare('UPDATE guest_sessions SET chats_imported = chats_imported + 1, updated_at = ? WHERE id = ? OR fingerprint = ?').run(now, guestId, fp);
}

function recordGuestAIMessage(req, res) {
    if (req.user && req.user.is_impersonating) return;
    const guestId = getOrCreateGuestId(req, res);
    if (!guestId) return;
    const ip = getClientIp(req);
    const fp = getFingerprint(req);
    const record = getGuestRecord(guestId, ip, fp);

    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);
    const aggRow = db.prepare('SELECT MAX(ai_messages_count) AS max_ai FROM guest_sessions WHERE id = ? OR fingerprint = ?').get(guestId, fp);
    const currentCount = Math.max(record ? (record.ai_messages_count || 0) : 0, (aggRow && aggRow.max_ai) ? aggRow.max_ai : 0);
    const newCount = currentCount + 1;

    db.prepare('UPDATE guest_sessions SET ai_messages_count = ?, last_ai_date = ?, updated_at = ? WHERE id = ? OR fingerprint = ?').run(newCount, today, now, guestId, fp);
}

function claimGuestData(guestId, userId) {
    if (!guestId || !userId) return;
    try {
        const { SRC_DIR } = require('./upload');
        const guestDir = path.join(SRC_DIR, `u_${guestId}`);
        const userDir = path.join(SRC_DIR, `u_${userId}`);
        if (!fs.existsSync(userDir)) fs.mkdirSync(userDir, { recursive: true });

        // Resolve folder_name collisions BEFORE claiming user_id (avoids UNIQUE constraint abort)
        const guestChats = db.prepare('SELECT id, folder_name FROM chats WHERE guest_id = ? AND (user_id = 0 OR user_id IS NULL)').all(guestId);
        const renamedMap = new Map();
        for (const gc of guestChats) {
            const existsInUserDb = db.prepare('SELECT 1 FROM chats WHERE user_id = ? AND folder_name = ?').get(userId, gc.folder_name);
            const existsOnDisk = fs.existsSync(path.join(userDir, gc.folder_name));
            if (existsInUserDb || existsOnDisk) {
                const newName = `${gc.folder_name}_${Date.now()}_${gc.id}`;
                renamedMap.set(gc.folder_name, newName);
                db.prepare('UPDATE chats SET folder_name = ? WHERE id = ?').run(newName, gc.id);
                db.prepare('UPDATE conversations SET chat_folder = ? WHERE guest_id = ? AND chat_folder = ?').run(newName, guestId, gc.folder_name);
            }
        }

        // Now safely claim chats, conversations & assistant messages
        db.prepare('UPDATE chats SET user_id = ? WHERE guest_id = ? AND (user_id = 0 OR user_id IS NULL)').run(userId, guestId);
        db.prepare('UPDATE conversations SET user_id = ? WHERE guest_id = ? AND (user_id = 0 OR user_id IS NULL)').run(userId, guestId);
        try {
            db.prepare('UPDATE kotha_assistant_messages SET user_id = ? WHERE guest_id = ? AND (user_id = 0 OR user_id IS NULL)').run(userId, guestId);
        } catch (e) {}

        // Move folders from u_<guestId> to u_<userId>
        if (fs.existsSync(guestDir)) {
            const entries = fs.readdirSync(guestDir, { withFileTypes: true });
            for (const entry of entries) {
                const srcPath = path.join(guestDir, entry.name);
                const destFolderName = renamedMap.get(entry.name) || entry.name;
                let destPath = path.join(userDir, destFolderName);
                try {
                    if (fs.existsSync(destPath)) {
                        const fallbackName = `${entry.name}_${Date.now()}`;
                        destPath = path.join(userDir, fallbackName);
                        db.prepare('UPDATE chats SET folder_name = ? WHERE user_id = ? AND folder_name = ?').run(fallbackName, userId, destFolderName);
                        db.prepare('UPDATE conversations SET chat_folder = ? WHERE user_id = ? AND chat_folder = ?').run(fallbackName, userId, destFolderName);
                    }
                    fs.renameSync(srcPath, destPath);
                } catch (err) {
                    console.error(`Failed to move chat folder from ${srcPath} to ${destPath}:`, err);
                }
            }
            try {
                if (fs.readdirSync(guestDir).length === 0) fs.rmdirSync(guestDir);
            } catch (e) {}
        }

        try {
            const gRow = db.prepare('SELECT preferred_lang FROM guest_sessions WHERE id = ?').get(guestId);
            if (gRow && gRow.preferred_lang) {
                db.prepare("UPDATE users SET preferred_lang = COALESCE(preferred_lang, ?) WHERE id = ?").run(gRow.preferred_lang, userId);
            }
            db.prepare('UPDATE guest_sessions SET chats_imported = 0 WHERE id = ?').run(guestId);
        } catch (e) {}
    } catch (e) {
        console.error('Error claiming guest data:', e);
    }
}

function healOrphanedGuestChats() {
    try {
        const { SRC_DIR } = require('./upload');
        if (!fs.existsSync(SRC_DIR)) return;

        // Find all chats where user is registered and guest_id is known
        const chats = db.prepare("SELECT id, user_id, guest_id, folder_name FROM chats WHERE user_id > 0 AND guest_id IS NOT NULL AND guest_id != ''").all();
        for (const chat of chats) {
            const userChatDir = path.join(SRC_DIR, `u_${chat.user_id}`, chat.folder_name);
            const guestChatDir = path.join(SRC_DIR, `u_${chat.guest_id}`, chat.folder_name);
            if (!fs.existsSync(userChatDir) && fs.existsSync(guestChatDir)) {
                console.log(`[Auto-Heal] Moving orphaned chat "${chat.folder_name}" from guest u_${chat.guest_id} to user u_${chat.user_id}`);
                const userBase = path.join(SRC_DIR, `u_${chat.user_id}`);
                if (!fs.existsSync(userBase)) fs.mkdirSync(userBase, { recursive: true });
                try {
                    fs.renameSync(guestChatDir, userChatDir);
                } catch(e) {
                    console.error(`[Auto-Heal] Failed to rename:`, e.message);
                }
            }
        }

        // Clean up any remaining guest folders whose chats were claimed
        const allGuestDirs = fs.readdirSync(SRC_DIR, { withFileTypes: true }).filter(d => d.isDirectory() && d.name.startsWith('u_gst_'));
        const { findChatFile } = require('./parser');

        // Recover any guest chats that exist on disk but are missing from DB
        for (const gDir of allGuestDirs) {
            const guestId = gDir.name.replace(/^u_/, '');
            const gDirPath = path.join(SRC_DIR, gDir.name);
            const subfolders = fs.readdirSync(gDirPath, { withFileTypes: true });
            for (const sub of subfolders) {
                if (sub.isDirectory()) {
                    const chatPath = path.join(gDirPath, sub.name);
                    const existingInDb = db.prepare('SELECT id FROM chats WHERE folder_name = ? AND (guest_id = ? OR user_id > 0)').get(sub.name, guestId);
                    if (!existingInDb) {
                        const chatFile = findChatFile(chatPath);
                        if (chatFile) {
                            let msgCount = 0;
                            let displayName = sub.name;
                            let isGroup = 0;
                            let participants = [];
                            try {
                                const cachePath = path.join(chatPath, '_chat.cache.json');
                                if (fs.existsSync(cachePath)) {
                                    const c = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
                                    msgCount = c.messages ? c.messages.length : 0;
                                    isGroup = c.isGroup ? 1 : 0;
                                    participants = c.participants || [];
                                    if (participants.length >= 2) displayName = `${participants[0]} & ${participants[1]}`;
                                    else if (participants.length === 1) displayName = participants[0];
                                }
                            } catch {}
                            db.prepare(`
                                INSERT OR IGNORE INTO chats (user_id, guest_id, folder_name, display_name, created_at, message_count, is_group, participants)
                                VALUES (0, ?, ?, ?, ?, ?, ?, ?)
                            `).run(guestId, sub.name, displayName, Date.now(), msgCount, isGroup, JSON.stringify(participants));
                            console.log(`[Auto-Heal] Restored missing guest chat "${sub.name}" from disk for guest ${guestId}`);
                        }
                    }
                }
            }
        }

        for (const gDir of allGuestDirs) {
            const guestId = gDir.name.replace(/^u_/, '');
            const unclaimedCount = db.prepare('SELECT COUNT(*) as c FROM chats WHERE guest_id = ? AND (user_id = 0 OR user_id IS NULL)').get(guestId)?.c || 0;
            if (unclaimedCount === 0) {
                const gDirPath = path.join(SRC_DIR, gDir.name);
                const subfolders = fs.readdirSync(gDirPath, { withFileTypes: true });
                for (const sub of subfolders) {
                    if (sub.isDirectory()) {
                        const claimedRow = db.prepare('SELECT user_id FROM chats WHERE guest_id = ? AND folder_name = ? AND user_id > 0').get(guestId, sub.name);
                        if (claimedRow && claimedRow.user_id) {
                            const destUserBase = path.join(SRC_DIR, `u_${claimedRow.user_id}`);
                            if (!fs.existsSync(destUserBase)) fs.mkdirSync(destUserBase, { recursive: true });
                            const destChatPath = path.join(destUserBase, sub.name);
                            if (!fs.existsSync(destChatPath)) {
                                console.log(`[Auto-Heal] Migrated "${sub.name}" from ${gDir.name} to u_${claimedRow.user_id}`);
                                try { fs.renameSync(path.join(gDirPath, sub.name), destChatPath); } catch(e) {}
                            }
                        }
                    }
                }
                try {
                    if (fs.readdirSync(gDirPath).length === 0) {
                        fs.rmdirSync(gDirPath);
                    }
                } catch(e) {}
            }
        }
    } catch (err) {
        console.error('healOrphanedGuestChats error:', err);
    }
}

function getPreferredLang(req) {
    try {
        if (req.user && req.user.id > 0 && !req.user.is_impersonating) {
            const row = db.prepare('SELECT preferred_lang FROM users WHERE id = ?').get(req.user.id);
            return row?.preferred_lang || null;
        }
        const gid = req.cookies && req.cookies.kotha_guest_id;
        if (gid) {
            const row = db.prepare('SELECT preferred_lang FROM guest_sessions WHERE id = ?').get(gid);
            return row?.preferred_lang || null;
        }
    } catch (e) { }
    return null;
}

function setPreferredLang(req, res, langCode) {
    const clean = (langCode && langCode !== 'en') ? String(langCode).slice(0, 16) : 'en';
    if (req.user && req.user.id > 0 && !req.user.is_impersonating) {
        db.prepare('UPDATE users SET preferred_lang = ? WHERE id = ?').run(clean, req.user.id);
        return { lang: clean, guestId: null, userId: req.user.id };
    }
    const gid = getOrCreateGuestId(req, res);
    if (gid) {
        getGuestRecord(gid, getClientIp(req), getFingerprint(req), false);
        db.prepare('UPDATE guest_sessions SET preferred_lang = ?, updated_at = ? WHERE id = ?').run(clean, Date.now(), gid);
    }
    return { lang: clean, guestId: gid || null, userId: null };
}

module.exports = {
    getOrCreateGuestId,
    getGuestStatus,
    recordGuestChatImport,
    recordGuestAIMessage,
    claimGuestData,
    healOrphanedGuestChats,
    getPreferredLang,
    setPreferredLang,
};
