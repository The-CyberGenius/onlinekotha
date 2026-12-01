const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { db } = require('../db');
const { requireUser } = require('../auth');
const { userDir } = require('../upload');

router.post('/profile', requireUser, (req, res) => {
    const { display_name, phone, phone_country_code } = req.body || {};
    const updates = [];
    const params = [];

    if (typeof display_name === 'string') {
        updates.push('display_name = ?');
        params.push(display_name.trim() || null);
    }
    if (typeof phone === 'string') {
        updates.push('phone = ?');
        params.push(phone.trim() || null);
    }
    if (typeof phone_country_code === 'string') {
        updates.push('phone_country_code = ?');
        params.push(phone_country_code.trim() || '+91');
    }
    updates.push('phone_prompted = 1');

    params.push(req.user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);

    const updated = db.prepare('SELECT id, email, display_name, avatar_url, phone, phone_country_code, phone_prompted FROM users WHERE id = ?').get(req.user.id);
    res.json({ ok: true, user: updated });
});

router.post('/profile/skip', requireUser, (req, res) => {
    db.prepare('UPDATE users SET phone_prompted = 1 WHERE id = ?').run(req.user.id);
    res.json({ ok: true });
});

router.delete('/account', requireUser, (req, res) => {
    const uid = req.user.id;
    try {
        const dir = path.resolve(userDir(uid));
        if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {}

    try {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(uid);
        db.prepare('DELETE FROM email_tokens WHERE user_id = ?').run(uid);
        db.prepare('DELETE FROM chats WHERE user_id = ?').run(uid);
        db.prepare('DELETE FROM conversations WHERE user_id = ?').run(uid);
        db.prepare('DELETE FROM users WHERE id = ?').run(uid);
    } catch (e) {
        return res.status(500).json({ error: 'Account deletion failed: ' + e.message });
    }

    res.clearCookie('session', { path: '/' });
    res.clearCookie('kotha_guest_id', { path: '/' });
    res.json({ ok: true });
});

module.exports = router;
