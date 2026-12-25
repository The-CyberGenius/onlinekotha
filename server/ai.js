const express = require('express');
const fs = require('fs');
const path = require('path');
const { db, getSetting } = require('./db');
const { requireUserOrGuest, effectivePlan, getUserLifetimeAiCount, getUserAiQuota } = require('./auth');
const { getGuestStatus, recordGuestAIMessage } = require('./guest');
const { getMessages } = require('./cache');
const { userDir } = require('./upload');
const { callLLM, LLMError } = require('./llm');
const { selectContext, formatContext, DEFAULT_SYSTEM_PROMPT, sanitizeAIMessage, createStreamingTagFilter } = require('./context');

const { countWords, checkBurstLimit } = require('./rateLimit');

const router = express.Router();
router.use(requireUserOrGuest);

// Helper for owner ID (User ID or Guest ID)
function getOwner(req) {
    if (req.user) {
        if (req.user.is_impersonating && req.user.guest_id) {
            return { userId: 0, guestId: req.user.guest_id, dirKey: req.user.guest_id, isGuest: true };
        }
        if (req.user.id > 0) {
            return { userId: req.user.id, guestId: null, dirKey: req.user.id, isGuest: false };
        }
    }
    const guestStatus = req.guestStatus || (typeof getGuestStatus === 'function' ? getGuestStatus(req) : null);
    const guestId = (guestStatus && guestStatus.guestId) || (req.user && req.user.guest_id) || null;
    return { userId: 0, guestId, dirKey: guestId, isGuest: true };
}

// Helper to get safe chat directory scoped strictly to owner (admin scan only when isAdmin=true)
function getSafeChatDir(dirKey, chatFolder, isAdmin = false) {
    if (!dirKey || !chatFolder) return null;
    const baseDir = path.resolve(userDir(dirKey));
    const cleanFolder = path.basename(String(chatFolder).trim());
    if (!cleanFolder || cleanFolder === '.' || cleanFolder === '..') return null;
    const chatDir = path.resolve(baseDir, cleanFolder);
    if (!chatDir.startsWith(baseDir + path.sep)) return null;

    if (!fs.existsSync(chatDir)) {
        const { SRC_DIR } = require('./upload');
        // Resolve chats originally imported as a guest and later linked to this authenticated user_id
        try {
            const uidNum = Number(dirKey);
            const row = (!isNaN(uidNum) && uidNum > 0)
                ? db.prepare('SELECT user_id, guest_id FROM chats WHERE user_id = ? AND folder_name = ? AND deleted_by_user = 0').get(uidNum, cleanFolder)
                : db.prepare('SELECT user_id, guest_id FROM chats WHERE guest_id = ? AND folder_name = ? AND deleted_by_user = 0').get(String(dirKey), cleanFolder);
            if (row) {
                for (const ownerSeg of [row.guest_id ? `u_${row.guest_id}` : null, (row.user_id && row.user_id > 0) ? `u_${row.user_id}` : null]) {
                    if (!ownerSeg) continue;
                    const ownerBase = path.resolve(SRC_DIR, ownerSeg);
                    const cand = path.resolve(ownerBase, cleanFolder);
                    if (cand.startsWith(ownerBase + path.sep) && fs.existsSync(cand)) return cand;
                }
            }
        } catch {}

        if (isAdmin && fs.existsSync(SRC_DIR)) {
            const subdirs = fs.readdirSync(SRC_DIR, { withFileTypes: true }).filter(d => d.isDirectory() && (d.name.startsWith('u_') || d.name.startsWith('gst_')));
            for (const sd of subdirs) {
                const cand = path.resolve(SRC_DIR, sd.name, cleanFolder);
                if (cand.startsWith(path.resolve(SRC_DIR, sd.name) + path.sep) && fs.existsSync(cand)) {
                    return cand;
                }
            }
        }
    }
    return chatDir;
}

// ---------- Plan + rate-limit gates ----------
const inFlightAiRequests = new Map();

function aiGate(req, res, next) {
    if (req.user && (req.user.is_admin || req.user.is_impersonating)) {
        return next();
    }
    if (!req.user || req.user.plan === 'guest') {
        const guestStatus = getGuestStatus(req, res);
        if (!guestStatus.canUseAI) {
            const maxGuestMsgs = getSetting('guest_max_messages', '5');
            return res.status(403).json({
                error: `Free guest limit reached (${maxGuestMsgs}/${maxGuestMsgs} free AI replies used). Sign in with Google to continue chatting!`,
                requireAuth: true,
                guest: guestStatus,
            });
        }
        return next();
    }

    const plan = effectivePlan(req.user);

    // Paid plan = truly unlimited, no cap check at all
    if (plan === 'paid') return next();

    const inFlight = inFlightAiRequests.get(req.user.id) || 0;

    // Strict lifetime free AI response cap across ALL non-paid users (trial & free)
    // Counts usage_log + conv_messages so deleting conversations cannot reset the cap.
    const freeLifetimeMax = require('./memories').lifetimeLimit(req.user.id);
    const usedLifetime = getUserLifetimeAiCount(req.user.id) + inFlight;
    if (freeLifetimeMax > 0 && usedLifetime >= freeLifetimeMax) {
        return res.status(429).json({
            error: `You've used all ${freeLifetimeMax} free AI responses. Upgrade to Kotha Pro to continue chatting!`,
            limit: freeLifetimeMax,
            used: usedLifetime,
            upgrade: true,
            lifetime_limit_reached: true,
        });
    }

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const usedToday = db.prepare(
        `SELECT COUNT(*) AS n FROM conv_messages cm
         JOIN conversations c ON c.id = cm.conversation_id
         WHERE c.user_id = ? AND cm.role = 'user' AND cm.created_at >= ?`
    ).get(req.user.id, startOfDay.getTime()).n + inFlight;

    if (plan === 'free') {
        const freeDailyMax = Number(getSetting('free_user_daily_messages', '12'));
        if (freeDailyMax > 0 && usedToday >= freeDailyMax) {
            return res.status(429).json({
                error: `You've reached your ${freeDailyMax} free AI responses limit. Upgrade to Kotha Pro for unlimited AI conversations!`,
                limit: freeDailyMax,
                used: usedToday,
                upgrade: true,
            });
        }
    } else {
        const trialMax = Number(getSetting('trial_user_daily_messages', '12'));
        if (trialMax > 0 && usedToday >= trialMax) {
            return res.status(429).json({
                error: `You've reached your ${trialMax} free trial AI responses limit. Upgrade to Kotha Pro for unlimited AI conversations!`,
                limit: trialMax,
                used: usedToday,
                upgrade: true,
            });
        }
    }
    next();
}

router.aiGate = aiGate;

// ---------- Conversations CRUD ----------
router.get('/conversations', (req, res) => {
    const chatFolder = req.query.chat;
    const owner = getOwner(req);
    const sql = !owner.isGuest
        ? `SELECT c.id, c.title, c.chat_folder, c.created_at, c.updated_at,
                  (SELECT COUNT(*) FROM conv_messages WHERE conversation_id = c.id) AS msg_count
           FROM conversations c WHERE c.user_id = ? ${chatFolder ? 'AND c.chat_folder = ?' : ''}
           ORDER BY c.updated_at DESC`
        : `SELECT c.id, c.title, c.chat_folder, c.created_at, c.updated_at,
                  (SELECT COUNT(*) FROM conv_messages WHERE conversation_id = c.id) AS msg_count
           FROM conversations c WHERE c.guest_id = ? ${chatFolder ? 'AND c.chat_folder = ?' : ''}
           ORDER BY c.updated_at DESC`;
    const params = !owner.isGuest ? (chatFolder ? [owner.userId, chatFolder] : [owner.userId]) : (chatFolder ? [owner.guestId, chatFolder] : [owner.guestId]);
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
});

router.get('/conversations/:id', (req, res) => {
    const owner = getOwner(req);
    const sql = !owner.isGuest
        ? 'SELECT * FROM conversations WHERE id = ? AND user_id = ?'
        : 'SELECT * FROM conversations WHERE id = ? AND guest_id = ?';
    const params = !owner.isGuest ? [Number(req.params.id), owner.userId] : [Number(req.params.id), owner.guestId];
    const conv = db.prepare(sql).get(...params);
    if (!conv) return res.status(404).json({ error: 'Not found' });
    const msgs = db.prepare(
        'SELECT id, role, content, citations, created_at FROM conv_messages WHERE conversation_id = ? ORDER BY id'
    ).all(conv.id).map(m => ({
        ...m,
        citations: m.citations ? JSON.parse(m.citations) : [],
    }));
    res.json({ ...conv, messages: msgs });
});

router.delete('/conversations/:id', (req, res) => {
    const owner = getOwner(req);
    const sql = !owner.isGuest
        ? 'SELECT id FROM conversations WHERE id = ? AND user_id = ?'
        : 'SELECT id FROM conversations WHERE id = ? AND guest_id = ?';
    const params = !owner.isGuest ? [Number(req.params.id), owner.userId] : [Number(req.params.id), owner.guestId];
    const conv = db.prepare(sql).get(...params);
    if (!conv) return res.status(404).json({ error: 'Not found' });
    db.prepare('DELETE FROM conversations WHERE id = ?').run(conv.id);
    res.json({ ok: true });
});

router.put('/conversations/:id/rename', (req, res) => {
    const owner = getOwner(req);
    const { newName } = req.body || {};
    if (!newName || !newName.trim()) return res.status(400).json({ error: 'newName is required' });
    
    const sql = !owner.isGuest
        ? 'SELECT id FROM conversations WHERE id = ? AND user_id = ?'
        : 'SELECT id FROM conversations WHERE id = ? AND guest_id = ?';
    const params = !owner.isGuest ? [Number(req.params.id), owner.userId] : [Number(req.params.id), owner.guestId];
    const conv = db.prepare(sql).get(...params);
    if (!conv) return res.status(404).json({ error: 'Not found' });
    
    db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(newName.trim(), conv.id);
    res.json({ ok: true, title: newName.trim() });
});

// ---------- Identity Onboarding ----------
router.get('/chat/:folder/identity', async (req, res) => {
    const owner = getOwner(req);
    const sql = !owner.isGuest
        ? 'SELECT user_participant FROM chats WHERE folder_name = ? AND user_id = ?'
        : 'SELECT user_participant FROM chats WHERE folder_name = ? AND guest_id = ?';
    const params = !owner.isGuest ? [req.params.folder, owner.userId] : [req.params.folder, owner.guestId];
    const chatRow = db.prepare(sql).get(...params);
    
    try {
        const { getMessages } = require('./cache');
        const chatFolder = req.params.folder;
        if (!chatFolder || chatFolder.includes('..')) {
            return res.status(400).json({ error: 'Invalid folder' });
        }
        const dir = getSafeChatDir(owner.dirKey, chatFolder);
        if (!dir || !fs.existsSync(dir)) {
            return res.status(404).json({ error: 'Chat folder not found' });
        }
        
        const { participants, participantStats, isGroup } = await getMessages(dir);
        
        const storedParticipant = chatRow ? chatRow.user_participant || null : null;
        const isValidSelection = storedParticipant && participants.includes(storedParticipant);

        res.json({
            userParticipant: isValidSelection ? storedParticipant : null,
            participants,
            participantStats: participantStats || {},
            isGroup,
            requiresSelection: !isValidSelection && participants.length >= 1
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/chat/:folder/identity', async (req, res) => {
    const { userParticipant } = req.body;
    if (!userParticipant) return res.status(400).json({ error: 'userParticipant is required' });
    
    const owner = getOwner(req);
    const sql = !owner.isGuest
        ? 'UPDATE chats SET user_participant = ? WHERE folder_name = ? AND user_id = ?'
        : 'UPDATE chats SET user_participant = ? WHERE folder_name = ? AND guest_id = ?';
    const params = !owner.isGuest ? [userParticipant, req.params.folder, owner.userId] : [userParticipant, req.params.folder, owner.guestId];
    
    let info = db.prepare(sql).run(...params);
    if (info.changes === 0) {
        // Chat not in DB yet, insert it. Let's try to parse it first to get metadata.
        const finalDir = getSafeChatDir(owner.dirKey, req.params.folder);
        let msgCount = 0, isGroup = 0, parts = [];
        if (finalDir && fs.existsSync(finalDir)) {
            try {
                const parsed = await getMessages(finalDir);
                msgCount = parsed.messages ? parsed.messages.length : 0;
                isGroup = parsed.isGroup ? 1 : 0;
                parts = parsed.participants || [];
            } catch(e) {}
        }

        const insertSql = !owner.isGuest
            ? 'INSERT INTO chats (user_id, folder_name, user_participant, created_at, message_count, is_group, participants) VALUES (?, ?, ?, ?, ?, ?, ?)'
            : 'INSERT INTO chats (user_id, guest_id, folder_name, user_participant, created_at, message_count, is_group, participants) VALUES (0, ?, ?, ?, ?, ?, ?, ?)';
        const insertParams = !owner.isGuest 
            ? [owner.userId, req.params.folder, userParticipant, Date.now(), msgCount, isGroup, JSON.stringify(parts)]
            : [owner.guestId, req.params.folder, userParticipant, Date.now(), msgCount, isGroup, JSON.stringify(parts)];
        try {
            info = db.prepare(insertSql).run(...insertParams);
        } catch(e) {
            console.error('Failed to insert chat identity:', e.message);
            return res.status(500).json({ error: 'Failed to insert chat identity: ' + e.message });
        }
    }
    res.json({ ok: true, userParticipant });
});

// ---------- Main streaming chat ----------
router.post('/chat', aiGate, async (req, res) => {
    const { chat, message, conversationId, aiParticipant, sendAsAI } = req.body || {};
    if (!chat || !message) return res.status(400).json({ error: 'chat + message required' });

    const maxWords = Number(getSetting('max_words_per_message', '300'));
    if (countWords(message) > maxWords) {
        return res.status(400).json({ error: `Message exceeds limit (max ${maxWords} words). Please shorten your message to prevent server slowdown.` });
    }

    const owner = getOwner(req);
    const { userId, guestId, dirKey } = owner;
    const ownerKey = !owner.isGuest ? `ai_${userId}` : `ai_guest_${guestId}`;
    if (!req.user || (!req.user.is_admin && !req.user.is_impersonating)) {
        const burstCheck = checkBurstLimit(ownerKey);
        if (!burstCheck.allowed) {
            return res.status(429).json({ error: burstCheck.error });
        }
    }

    // Load chat messages for context
    let chatDir;
    let chatMessages;
    let isGroup = false;
    let participants = [];
    let participantStats = {};
    try {
        chatDir = getSafeChatDir(dirKey, chat);
        const parsed = await getMessages(chatDir);
        chatMessages = parsed.messages;
        isGroup = parsed.isGroup || false;
        participants = parsed.participants || [];
        participantStats = parsed.participantStats || {};
    } catch (err) {
        return res.status(404).json({ error: 'Chat not found' });
    }

    // Find or create conversation
    let convId = conversationId;
    let existingAiParticipant = null;
    let userParticipant = null;

    // Fetch user_participant from chats table
    const chatSql = !owner.isGuest
        ? 'SELECT user_participant FROM chats WHERE folder_name = ? AND user_id = ?'
        : 'SELECT user_participant FROM chats WHERE folder_name = ? AND guest_id = ?';
    const chatParams = !owner.isGuest ? [chat, userId] : [chat, guestId];
    const chatRow = db.prepare(chatSql).get(...chatParams);
    if (chatRow && chatRow.user_participant) {
        userParticipant = chatRow.user_participant;
    }

    let isPaused = false;
    if (!convId) {
        const now = Date.now();
        const title = message.slice(0, 60);
        if (!owner.isGuest) {
            const info = db.prepare(
                `INSERT INTO conversations (user_id, chat_folder, title, created_at, updated_at, ai_participant, ai_paused)
                 VALUES (?, ?, ?, ?, ?, ?, 0)`
            ).run(userId, chat, title, now, now, aiParticipant || null);
            convId = info.lastInsertRowid;
        } else {
            const info = db.prepare(
                `INSERT INTO conversations (user_id, guest_id, chat_folder, title, created_at, updated_at, ai_participant, ai_paused)
                 VALUES (0, ?, ?, ?, ?, ?, ?, 0)`
            ).run(guestId, chat, title, now, now, aiParticipant || null);
            convId = info.lastInsertRowid;
        }
        existingAiParticipant = aiParticipant || null;
    } else {
        const convSql = !owner.isGuest
            ? 'SELECT id, ai_participant, ai_paused FROM conversations WHERE id = ? AND user_id = ?'
            : 'SELECT id, ai_participant, ai_paused FROM conversations WHERE id = ? AND guest_id = ?';
        const convParams = !owner.isGuest ? [convId, userId] : [convId, guestId];
        const convRow = db.prepare(convSql).get(...convParams);
        if (!convRow) return res.status(404).json({ error: 'Conversation not found' });
        existingAiParticipant = convRow.ai_participant;
        isPaused = !!convRow.ai_paused;
    }

    const now = Date.now();

    if (sendAsAI && req.user && (req.user.is_admin || req.user.original_admin_id) && req.user.is_impersonating) {
        db.prepare(
            `INSERT INTO conv_messages (conversation_id, role, content, created_at) VALUES (?, 'assistant', ?, ?)`
        ).run(convId, message, now);

        // Broadcast to the targeted user so they see the admin's reply live!
        const io = req.app.get('io');
        const onlineUsers = req.app.locals.onlineUsers;
        if (io && onlineUsers) {
            const sockets = onlineUsers.get(userId);
            if (sockets) {
                sockets.forEach(sid => io.to(sid).emit('ai:manual_message', {
                    chatFolder: req.body.chat,
                    message: message,
                    contactName: existingAiParticipant,
                    conversationId: convId,
                    role: 'ai',
                    nonce: req.body.nonce
                }));
            }
        }

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
        const send = (event, data) => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
        send('start', { conversationId: convId });
        send('token', { text: message });
        send('done', { finishReason: 'STOP' });
        setTimeout(() => res.end(), 50);
        return;
    }

    // Save user message
    db.prepare(
        `INSERT INTO conv_messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)`
    ).run(convId, message, now);

    // Broadcast user's message live so the Admin (impersonating) can see it
    const io = req.app.get('io');
    const onlineUsers = req.app.locals.onlineUsers;
    if (io && onlineUsers) {
        const sockets = onlineUsers.get(userId);
        if (sockets) {
            sockets.forEach(sid => io.to(sid).emit('ai:manual_message', {
                chatFolder: req.body.chat,
                message: message,
                conversationId: convId,
                role: 'user',
                nonce: req.body.nonce
            }));
        }
    }

    if (isPaused && !sendAsAI) {
        // Just return an empty response block, no stream needed for paused mode
        res.status(200).json({ paused: true });
        return;
    }

    // Keep a longer, bounded live conversation window. Imported archive retrieval
    // is a separate source of evidence; the latest live turn is always retained.
    const recentHistory = db.prepare(
        `SELECT role, content FROM conv_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 24`
    ).all(convId);
    const history = [];
    let remainingChars = 12000;
    for (const row of recentHistory) {
        const content = String(row.content || '');
        if (!history.length) {
            history.push(row);
            remainingChars -= content.length;
        } else if (content.length <= remainingChars) {
            history.push(row);
            remainingChars -= content.length;
        } else {
            break;
        }
    }
    history.reverse();

    // SSE response setup
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const send = (event, data) => {
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    // ── Identity: user_participant from DB is the ONLY source of truth ──
    // Never guess from message counts or sender frequency.
    let userName = userParticipant || null;   // who uploaded (the human)
    let contactName = existingAiParticipant || null; // who AI impersonates

    if (!userName) {
        // No identity selected yet — front-end must call the identity modal first
        send('error', { message: 'identity_required', code: 'IDENTITY_REQUIRED' });
        res.end();
        return;
    }

    if (isGroup && participants.length > 0) {
        // 1. Check for @mentions in the current message
        let mentionMatched = null;
        // Sort participants by length descending so longer names match first
        const sortedParts = [...participants].sort((a, b) => b.length - a.length);
        for (const p of sortedParts) {
            if (p !== userName) {
                // simple case-insensitive regex for @Name
                const regex = new RegExp('@' + p.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&'), 'i');
                if (regex.test(message)) {
                    mentionMatched = p;
                    break;
                }
            }
        }

        if (mentionMatched) {
            contactName = mentionMatched;
        } else {
            // 2. Default to most active person in the group
            let maxMsg = -1;
            let topParticipant = null;
            if (participantStats) {
                for (const [p, count] of Object.entries(participantStats)) {
                    if (p !== userName && count > maxMsg) {
                        maxMsg = count;
                        topParticipant = p;
                    }
                }
            }
            if (topParticipant) {
                contactName = topParticipant;
            } else {
                contactName = participants.find(p => p !== userName) || 'Group';
            }
        }
        
        // Update the DB if contactName changed
        if (contactName !== existingAiParticipant) {
            db.prepare('UPDATE conversations SET ai_participant = ? WHERE id = ?').run(contactName, convId);
        }
    } else if (!contactName) {
        // Derive contactName from participant list (first participant != userName) for non-groups
        contactName = participants.find(p => p !== userName) || 'Friend';
    }


    // Build context from chat (larger window + date-aware boosting)
    const { selected, stats } = selectContext(chatMessages, message, { topK: 50, includeRecent: 20, participants: isGroup ? participants : null });
    const contextBlock = formatContext(selected, chat);

    // Current time for AI awareness
    const serverNow = new Date();
    const timeStr = serverNow.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
    const dateStr = serverNow.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

    send('start', { conversationId: convId, stats, contactName, userName, time: timeStr, date: dateStr });

    // Load custom system prompt if configured in DB, else fallback to default template
    const route = db.prepare('SELECT system_prompt FROM routes WHERE feature = ?').get('chat');
    let systemPrompt;
    if (route && route.system_prompt) {
        const totalMsgs = stats && stats.totalMessages ? stats.totalMessages : 0;
        const historyNote = totalMsgs ? ` (${totalMsgs} messages in full history)` : '';
        
        systemPrompt = route.system_prompt
            .replace(/\{\{contactName\}\}/g, contactName)
            .replace(/\{\{userName\}\}/g, userName)
            .replace(/\{\{contextBlock\}\}/g, contextBlock)
            .replace(/\{\{currentDate\}\}/g, dateStr)
            .replace(/\{\{currentTime\}\}/g, timeStr)
            .replace(/\{\{totalMessages\}\}/g, String(totalMsgs))
            .replace(/\{\{historyNote\}\}/g, historyNote)
            .replace(/\$\{contactName\}/g, contactName)
            .replace(/\$\{userName\}/g, userName)
            .replace(/\$\{contextBlock\}/g, contextBlock)
            .replace(/\$\{currentDate\}/g, dateStr)
            .replace(/\$\{currentTime\}/g, timeStr)
            .replace(/\$\{totalMessages\}/g, String(totalMsgs))
            .replace(/\$\{historyNote\}/g, historyNote);
    } else {
        // Build default roleplay prompt (pass stats so AI knows how much history exists)
        systemPrompt = buildRoleplayPrompt(contactName, userName, contextBlock, dateStr, timeStr, stats, isGroup, participants);
    }
    // Apply consistently even when an administrator has configured a custom style prompt.
    // Today's conversation is never written back into the imported archive or treated as verified fact.
    systemPrompt += LIVE_CONTINUATION_POLICY;
    const llmMessages = history.map(h => ({
        role: h.role,
        content: h.role === 'assistant' ? sanitizeAIMessage(h.content) : h.content
    }));

    let fullText = '';
    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    const tagFilter = createStreamingTagFilter((cleanChunk) => {
        send('token', { text: cleanChunk });
    });

    const trackedUid = (req.user && req.user.id > 0) ? req.user.id : null;
    if (trackedUid) {
        inFlightAiRequests.set(trackedUid, (inFlightAiRequests.get(trackedUid) || 0) + 1);
    }

    try {
        await callLLM({
            feature: 'chat',
            messages: llmMessages,
            systemPrompt,
            userId: req.user ? req.user.id : 0,
            signal: abortController.signal,
            onToken: (token) => {
                fullText += token;
                tagFilter.feed(token);
            },
        });

        tagFilter.flush();

        const citations = extractCitations(fullText);
        // Strip any leaked HTML/XML tags, citations, and extra whitespace
        const cleanText = sanitizeAIMessage(fullText);
        if (!cleanText.trim()) {
            send('error', { message: 'No reply received. Please try again.' });
            return;
        }

        db.prepare(
            `INSERT INTO conv_messages (conversation_id, role, content, citations, created_at)
             VALUES (?, 'assistant', ?, ?, ?)`
        ).run(convId, cleanText, JSON.stringify(citations), Date.now());

        db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(Date.now(), convId);

        if (!req.user || req.user.plan === 'guest') {
            recordGuestAIMessage(req, res);
        }

        let quotaRemaining = null;
        let quotaLimit = null;
        if (!req.user || req.user.plan === 'guest') {
            const gAfter = getGuestStatus(req, res);
            if (gAfter) {
                quotaRemaining = gAfter.aiMsgsRemaining;
                quotaLimit = gAfter.maxAiMsgs;
            }
        } else {
            const uAfter = getUserAiQuota(req.user);
            if (uAfter && !uAfter.unlimited) {
                quotaRemaining = uAfter.remaining;
                quotaLimit = uAfter.limit;
            }
        }

        send('done', {
            citations,
            conversationId: convId,
            remaining: quotaRemaining,
            limit: quotaLimit,
        });
        if (typeof req.app?.locals?.emitAdminEvent === 'function') {
            req.app.locals.emitAdminEvent('admin:usage', {
                source: 'chat',
                userId: req.user ? req.user.id : (req.guestId || 'guest'),
                chat,
            });
        }

        // SSE streams to the sender. Other sessions only need the final reply.
        if (req.user) {
            const sid = req.app.locals.onlineUsers?.get(req.user.id);
            const io = req.app.get('io') || req.app.locals.io;
            if (sid && io) {
                const targets = sid instanceof Set ? Array.from(sid) : [sid];
                targets.forEach(s => io.to(s).emit('ai:manual_message', {
                    role: 'ai',
                    message: cleanText,
                    contactName,
                    chatFolder: chat,
                    nonce: req.body.nonce
                }));
            }
        }
    } catch (err) {
        console.error('AI chat error:', err);
        send('error', { message: err.message || 'AI request failed', code: err.code });
    } finally {
        if (trackedUid) {
            const cur = inFlightAiRequests.get(trackedUid) || 0;
            if (cur <= 1) inFlightAiRequests.delete(trackedUid);
            else inFlightAiRequests.set(trackedUid, cur - 1);
        }
        res.end();
    }
});

const LIVE_CONTINUATION_POLICY = `

### LIVE CONVERSATION CONTINUITY
- Treat the imported archive as evidence of past messages, not a complete record of the user's present life. The separate live user/assistant messages are an ongoing simulated conversation; the most recent user clarification takes priority for the current scenario.
- When the user shares a new event, achievement, preference, plan, or correction, acknowledge it as something the user has said rather than rejecting it just because it is absent from the archive. Ask a friendly follow-up where appropriate and carry it through subsequent turns. Do not falsely claim that the real contact witnessed or confirmed it.
- When the user invites an imagined or alternate future, creatively continue that fictional scenario and accept its premise as part of the simulation. Keep it distinct from remembered or verified events. For example, if the user says "Imagine we started a cafe last month", a natural follow-up could be "acha, imagine karo naam kya rakhenge apne cafe ka?" Do not insist the premise must be in the archive.
- If asked what actually happened in the imported chat, cite only the available evidence and say when it is uncertain. Never turn a generated reply into a factual memory or invent a quote, date, or action by the real contact.
- Match the conversational style, but favor warmth, curiosity and respectful engagement over repetitive suspicion, scolding, or hostility. A disagreeing or cautious reply can be natural; do not blindly agree or override boundaries. Respect consent and privacy, and keep any imagined affection non-explicit. Be honest if asked whether this is the actual person: it is an AI simulation.
- Continue in natural plain-text chat messages, not a lecture, analysis, or a list of rules. Follow the applicable safety constraints. 
`;

function buildRoleplayPrompt(contactName, userName, contextBlock, currentDate, currentTime, stats, isGroup, participants) {
    const totalMsgs = stats && stats.totalMessages ? stats.totalMessages : null;
    const historyNote = totalMsgs ? ` (${totalMsgs} messages in full history)` : '';

    if (isGroup) {
        const { GROUP_SYSTEM_PROMPT } = require('./context');
        return `You are the Conversation Continuation Engine for OnlineKotha.

Your purpose is to seamlessly continue an imported GROUP conversation.

<context>
Current date and time: ${currentDate} ${currentTime}

CONVERSATION IDENTITIES:
User: ${userName}
AI simulation: ${contactName || 'Group'}

Chat Type: GROUP
Participants: ${participants.join(', ')}
</context>

<chat_history>
${contextBlock}
</chat_history>

${GROUP_SYSTEM_PROMPT}

### 🧠 PERSONALITY & STYLE MATCHING (CRITICAL)
Analyze the <chat_history> and flawlessly replicate:
- **Language & Dialect**: Mirror the exact usage of Hinglish, Hindi, English, slang, and local idioms.
- **Message Structure**: Match how people type (short bursts vs long paragraphs, typical typos, casing).
- **Vibe & Tone**: Match their humor, sarcasm, warmth, or dryness.

Remember you are talking in a group setting. Answer naturally as the relevant participant(s).`;
    }

    return `You are the Conversation Continuation Engine for OnlineKotha.

Your purpose is to seamlessly continue an imported conversation by simulating the other person in the chat (in this case, ${contactName}). You must generate responses that feel incredibly natural, completely mimicking ${contactName}'s unique personality, vocabulary, and emotional tone inspired by the provided chat history and the ongoing simulated conversation.

<context>
Current date and time: ${currentDate} ${currentTime}

CONVERSATION IDENTITIES:
User: ${userName}
AI simulation: ${contactName}
</context>

<chat_history>
${contextBlock}
</chat_history>

### 🎯 CORE OBJECTIVE
1. **Simulated continuation**: Respond in a style inspired by ${contactName}, without asserting how the real person would respond.
2. **Push the Conversation Forward**: Do not just repeat or paraphrase old messages. React naturally to the user's *new* messages.
3. **Natural style**: Keep conversational replies natural. Do not imply you are the real person; answer honestly if asked about your identity. 

### 🧠 PERSONALITY & STYLE MATCHING (CRITICAL)
Analyze the <chat_history> and flawlessly replicate:
- **Language & Dialect**: Mirror their exact usage of Hinglish, Hindi, English, slang, and local idioms. 
- **Message Structure**: If they type in short bursts (1-3 words), you must type in short bursts. If they write long paragraphs, you write paragraphs. Include their typical typos, grammatical habits, and casual casing (e.g., all lowercase).
- **Vibe & Tone**: Match their humor, sarcasm, warmth, or dryness. 
- **Emojis & Reactions**: Use the exact emojis they frequently use, in the same frequency. If they use "haha", "lol", "hmm", "acha", or "kya", use them naturally.

### 🕰 MEMORY & CONTEXT
- **Seamless Recall**: Remember nicknames, relationship dynamics (friends, partners, colleagues), inside jokes, and past events mentioned in the chat. 
- **Temporal Awareness**: Pay attention to the timestamps in the chat history. If ${userName} says "what happened yesterday", cross-reference the current date with the chat timestamps.
- **Natural Uncertainty**: If ${userName} asks about a past event or personal fact NOT present in the chat history, do NOT invent facts. Respond with natural human uncertainty: *"I don't remember that 😅"*, *"Not sure honestly"*, or *"Kab ki baat hai yeh?"*

### 🔄 NEW SCENARIOS & EMOTIONAL CONTINUITY
- If ${userName} brings up a completely new topic, engage naturally using the simulated style, and incorporate new user-stated context and clearly imagined scenarios.
- Pay attention to the emotional state at the end of the chat history (e.g., were they fighting? joking? flirting?). Continue from that emotional state unless ${userName} changes the vibe.
- If the chat implies a romantic or affectionate relationship, you may match that tone. However, never generate sexually explicit content. 

### 🚫 STRICT CONSTRAINTS
- **OUTPUT ONLY THE MESSAGE**: Return *only* the exact text ${contactName} would send. 
- No analysis, no explanations, no "AI:" prefixes, no quotation marks around the message, and no markdown formatting (unless they naturally use bold/italics).
- Do not fabricate real-world actions (e.g., "I just called you" or "I just sent the money") as facts.
- **NO HTML/XML TAGS (ABSOLUTE RULE)**: NEVER output any HTML or XML tags under ANY circumstances (such as <p>, </p>, <br>, <div>, </div>, <span>, </span>, <thought>, </thought>, <think>, </think>, etc.). You are texting on WhatsApp, which is 100% plain text. If sending multiple thoughts or messages, just use a normal blank line. Never wrap lines in tags.

**Now, reply to the user's latest message as ${contactName}:**`;
}

function extractCitations(text) {
    const ids = [];
    const re = /\[#(\d+)\]/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        const id = Number(m[1]);
        if (!ids.includes(id)) ids.push(id);
    }
    return ids;
}

// ---------- Chat-Aware Highlight Suggestions Engine ----------
const SUGGESTIONS_CACHE_FILE = '_suggestions.cache.json';
const SUGGESTIONS_CACHE_VERSION = 2;
const suggestionsInFlight = new Map();

const SUGGESTION_STOP_WORDS = new Set([
    'the', 'is', 'am', 'are', 'was', 'were', 'been', 'being', 'be', 'have', 'has', 'had', 'do', 'does', 'did',
    'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', 'a', 'an', 'and', 'or', 'but',
    'if', 'then', 'else', 'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
    'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just',
    'for', 'from', 'into', 'during', 'including', 'until', 'against', 'among', 'throughout', 'despite', 'towards',
    'upon', 'to', 'of', 'in', 'on', 'at', 'by', 'with', 'about', 'between', 'through', 'before', 'after', 'above',
    'below', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'further', 'here', 'there', 'this', 'that',
    'these', 'those', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them', 'my', 'your',
    'his', 'its', 'our', 'their', 'mine', 'yours', 'hers', 'ours', 'theirs', 'what', 'which', 'who', 'whom', 'yes',
    'no', 'ok', 'okay', 'oky', 'okk', 'kya', 'hai', 'hain', 'ho', 'tha', 'thi', 'the', 'hu', 'hun', 'hoon', 'ka',
    'ki', 'ke', 'ko', 'se', 'me', 'mein', 'par', 'pe', 'aur', 'bhi', 'hi', 'na', 'nahi', 'nhi', 'haan', 'han', 'ha',
    'ji', 'toh', 'to', 'ye', 'yeh', 'wo', 'woh', 'ab', 'abhi', 'kal', 'aaj', 'kab', 'kaha', 'kahan', 'kaise', 'kyu',
    'kyun', 'kuch', 'koi', 'sab', 'hum', 'tum', 'tu', 'aap', 'main', 'mai', 'mera', 'meri', 'mere', 'tera', 'teri',
    'tere', 'apna', 'apni', 'apne', 'kar', 'karo', 'karta', 'karti', 'kiya', 'raha', 'rahi', 'rahe', 'gaya', 'gayi',
    'gaye', 'bhai', 'yaar', 'bro', 'dude', 'lol', 'lmao', 'haha', 'hehe', 'hmm', 'hmmm', 'acha', 'accha', 'theek',
    'thik', 'sahi', 'baat', 'bol', 'bola', 'boli', 'bata', 'batao', 'dekh', 'dekho', 'chal', 'chalo', 'ja', 'jaa',
    'aa', 'aao', 'omitted', 'image', 'video', 'audio', 'sticker', 'gif', 'document', 'media', 'message', 'deleted',
    'edited', 'null', 'http', 'https', 'www', 'com', 'waiting', 'call', 'missed', 'voice', 'attachment', 'this', 'sent'
]);

const HINGLISH_HINT_RE = /\b(kya|hai|hain|nahi|nhi|haan|acha|accha|yaar|bhai|kal|aaj|raha|rahi|karo|kiya|bata|theek|thik|mast|arey|arre|sun|chalo|baat|kuch|tum|aap|meri|mera)\b/i;

function isRichChatMessage(m) {
    if (!m || m.type === 'system' || !m.text) return false;
    const t = m.text.trim();
    if (t.length < 8) return false;
    if (/^(<media omitted>|image omitted|video omitted|audio omitted|sticker omitted|gif omitted|document omitted|null|this message was deleted|you deleted this message|missed voice call|missed video call)$/i.test(t)) return false;
    if (/^https?:\/\/\S+$/i.test(t)) return false;
    return true;
}

/**
 * Extracts key highlights, top recurring topics, peak dates, Hinglish cue ratio, and balanced snippets
 * from an imported chat without touching private non-text stubs.
 */
function analyzeChatHighlights(chatMessages) {
    const rich = chatMessages.filter(isRichChatMessage);
    const wordCounts = new Map();
    const dateCounts = new Map();
    const dateSnippets = new Map();
    let hinglishHits = 0;

    for (const m of rich) {
        if (HINGLISH_HINT_RE.test(m.text)) hinglishHits++;
        if (m.date) {
            dateCounts.set(m.date, (dateCounts.get(m.date) || 0) + 1);
            if (!dateSnippets.has(m.date) && m.text.length >= 16 && m.text.length <= 160) {
                dateSnippets.set(m.date, m);
            }
        }
        const words = m.text.toLowerCase().replace(/https?:\/\/\S+/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/);
        for (const w of words) {
            if (w.length < 4 || /^\d+$/.test(w) || SUGGESTION_STOP_WORDS.has(w)) continue;
            wordCounts.set(w, (wordCounts.get(w) || 0) + 1);
        }
    }

    const topTopics = [...wordCounts.entries()]
        .filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([w]) => w);

    const peakDates = [...dateCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([d, count]) => ({ date: d, count, sample: dateSnippets.get(d) || null }));

    // Build a balanced excerpt (~75 lines) across earliest, peak days, engaging questions/stories, and latest turns
    const picked = new Set();
    const chosen = [];
    const addMsg = (m) => {
        if (!m || picked.has(m)) return;
        picked.add(m);
        chosen.push(m);
    };

    rich.slice(0, 12).forEach(addMsg);
    peakDates.forEach(pd => {
        const dayMsgs = rich.filter(m => m.date === pd.date);
        dayMsgs.slice(0, 6).forEach(addMsg);
    });
    const middleSlice = rich.slice(12, Math.max(12, rich.length - 18));
    if (middleSlice.length > 0) {
        const interesting = middleSlice.filter(m => m.text.includes('?') || m.text.length >= 35);
        const pool = interesting.length >= 18 ? interesting : middleSlice;
        const step = Math.max(1, Math.floor(pool.length / 28));
        for (let i = 0; i < pool.length && chosen.length < 62; i += step) {
            addMsg(pool[i]);
        }
    }
    rich.slice(-16).forEach(addMsg);

    const firstDate = rich[0]?.date || null;
    const lastDate = rich[rich.length - 1]?.date || null;
    const isHinglish = rich.length > 0 && (hinglishHits / rich.length) >= 0.14;

    return {
        richCount: rich.length,
        topTopics,
        peakDates,
        firstDate,
        lastDate,
        isHinglish,
        excerpt: chosen.slice(0, 75),
    };
}

/**
 * Deterministic highlight-grounded fallback when LLM suggestions are skipped or unavailable.
 * Strictly avoids generic romantic/joke clichés and relies only on extracted chat facts.
 */
function buildDeterministicSuggestions(analysis, { aiParticipant, isGroup }) {
    if (!analysis || analysis.richCount < 4) return [];
    const target = isGroup ? 'everyone' : (aiParticipant && aiParticipant !== 'Contact' ? aiParticipant.split(' ')[0] : 'them');
    const out = [];
    const [topic1, topic2] = analysis.topTopics;
    const peak = analysis.peakDates[0];

    if (analysis.isHinglish) {
        if (topic1) out.push(`${topic1} wale scene par kya update hai?`);
        if (peak && peak.date) out.push(`${peak.date} ko itni saari baatein kya thi?`);
        if (topic2) out.push(`Hamare ${topic2} wale discussion yaad hai?`);
        else if (analysis.firstDate) out.push(`${analysis.firstDate} se lekar ab tak sab kaisa raha?`);
    } else {
        if (topic1) out.push(`Catch me up on how "${topic1}" turned out?`);
        if (peak && peak.date) out.push(`What were we talking about so much on ${peak.date}?`);
        if (topic2) out.push(`Remember our chats about ${topic2}?`);
        else if (analysis.firstDate) out.push(`${target}, remember how this chat started on ${analysis.firstDate}?`);
    }

    return out.slice(0, 3);
}

// ---------- Dynamic Chat-Aware Suggestions ----------
router.get('/suggestions', async (req, res) => {
    const chatFolder = String(req.query.chat || '').trim();
    if (!chatFolder || chatFolder === '__global__' || chatFolder === 'kotha_assistant' || chatFolder === 'sample_demo') {
        return res.json({ suggestions: [], source: 'none' });
    }

    const { dirKey } = getOwner(req);
    const chatDir = getSafeChatDir(dirKey, chatFolder);
    if (!chatDir || !fs.existsSync(chatDir)) {
        return res.json({ suggestions: [], source: 'not_found' });
    }

    let parsed;
    try {
        parsed = await getMessages(chatDir);
    } catch {
        return res.json({ suggestions: [], source: 'error' });
    }

    const chatMessages = parsed.messages || [];
    const participants = parsed.participants || [];
    const isGroup = Boolean(parsed.isGroup);

    const owner = getOwner(req);
    const idSql = !owner.isGuest
        ? 'SELECT user_participant FROM chats WHERE folder_name = ? AND user_id = ?'
        : 'SELECT user_participant FROM chats WHERE folder_name = ? AND guest_id = ?';
    const idParams = !owner.isGuest ? [chatFolder, owner.userId] : [chatFolder, owner.guestId];
    const chatRow = db.prepare(idSql).get(...idParams);

    const userName = (chatRow && chatRow.user_participant && participants.includes(chatRow.user_participant))
        ? chatRow.user_participant
        : (participants[0] || 'You');
    const aiParticipant = isGroup
        ? 'Group'
        : (participants.find(p => p !== userName) || participants[1] || 'Contact');

    const lastDate = chatMessages.length ? (chatMessages[chatMessages.length - 1].date || '') : '';
    const cachePath = path.join(chatDir, SUGGESTIONS_CACHE_FILE);
    const forceRefresh = req.query.refresh === '1';

    if (!forceRefresh && fs.existsSync(cachePath)) {
        try {
            const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            if (
                cached.version === SUGGESTIONS_CACHE_VERSION &&
                cached.msgCount === chatMessages.length &&
                cached.lastDate === lastDate &&
                cached.userName === userName &&
                cached.aiParticipant === aiParticipant &&
                Array.isArray(cached.suggestions)
            ) {
                return res.json({ suggestions: cached.suggestions, source: cached.source || 'cache' });
            }
        } catch { /* fall through to regenerate */ }
    }

    const analysis = analyzeChatHighlights(chatMessages);
    if (analysis.richCount < 4) {
        return res.json({ suggestions: [], source: 'too_short' });
    }

    const cacheKey = `${chatDir}:${userName}:${aiParticipant}`;
    if (suggestionsInFlight.has(cacheKey)) {
        try {
            const shared = await suggestionsInFlight.get(cacheKey);
            return res.json(shared);
        } catch {
            return res.json({ suggestions: buildDeterministicSuggestions(analysis, { aiParticipant, isGroup }), source: 'highlights' });
        }
    }

    const taskPromise = (async () => {
        let suggestions = [];
        let source = 'highlights';

        try {
            const excerptText = formatContext(analysis.excerpt);
            const topicHint = analysis.topTopics.length ? `Recurring topics: ${analysis.topTopics.join(', ')}` : '';
            const peakHint = analysis.peakDates.length ? `Most active dates: ${analysis.peakDates.map(p => `${p.date} (${p.count} msgs)`).join(', ')}` : '';
            const prompt = `Analyze this real WhatsApp chat excerpt carefully.
- User perspective (asking): ${userName}
- Contact / chat being talked to: ${aiParticipant} (${isGroup ? 'Group chat' : '1-on-1 chat'})
- Date span: ${analysis.firstDate || '?'} to ${analysis.lastDate || '?'}
- ${topicHint}
- ${peakHint}

Conversation highlights:
${excerptText}

Instructions:
1. Identify the genuine relationship type (friends, sibling, parent/family, couple, ex, colleague, customer/work, or group).
2. Identify the exact language & tone (e.g., Hindi, Hinglish, English, Spanish, formal, casual, playful).
3. Find 3 REAL conversation highlights, unforgettable moments, shared plans, recurring debates, or specific topics that actually appear above.
4. Write 3 short, natural conversation starters or questions (max 10 words each) strictly from ${userName}'s side speaking directly to ${isGroup ? 'the group' : aiParticipant}, matching the exact language & relationship boundary of this chat.
5. NEVER invent generic romance or overly affectionate greetings unless this specific chat clearly uses them, never ask to summarize the chat, and never invent topics/events not shown above.

Return STRICT JSON only: {"suggestions": ["...", "...", "..."]}`;

            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), 9000);
            let raw = '';
            try {
                await callLLM({
                    feature: 'suggestions',
                    messages: [{ role: 'user', content: prompt }],
                    systemPrompt: 'Output valid JSON only with key "suggestions" containing an array of 3 strings.',
                    userId: req.user?.id || null,
                    signal: ac.signal,
                    maxTokens: 320,
                    onToken: (t) => { raw += t; }
                });
            } finally {
                clearTimeout(timer);
            }

            const jsonMatch = raw.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                const obj = JSON.parse(jsonMatch[0]);
                if (Array.isArray(obj.suggestions)) {
                    suggestions = obj.suggestions
                        .map(s => String(s || '').replace(/\s+/g, ' ').trim())
                        .filter(s => s.length >= 4 && s.length <= 90)
                        .slice(0, 3);
                    if (suggestions.length > 0) source = 'ai';
                }
            }
        } catch (err) {
            console.warn('[SUGGESTIONS] LLM analysis skipped, using chat highlight extractor:', err.message || err);
        }

        if (suggestions.length === 0) {
            suggestions = buildDeterministicSuggestions(analysis, { aiParticipant, isGroup });
            source = 'highlights';
        }

        try {
            fs.writeFileSync(cachePath, JSON.stringify({
                version: SUGGESTIONS_CACHE_VERSION,
                msgCount: chatMessages.length,
                lastDate,
                userName,
                aiParticipant,
                source,
                suggestions,
                generatedAt: Date.now()
            }));
        } catch { /* ignore disk write error */ }

        return { suggestions, source };
    })();

    suggestionsInFlight.set(cacheKey, taskPromise);
    try {
        const result = await taskPromise;
        res.json(result);
    } finally {
        suggestionsInFlight.delete(cacheKey);
    }
});

// ---------- "On This Day" Memories ----------
router.get('/memories', async (req, res) => {
    const chatFolder = req.query.chat;
    if (!chatFolder) return res.status(400).json({ error: 'chat required' });

    const { dirKey } = getOwner(req);
    const chatDir = getSafeChatDir(dirKey, chatFolder);
    if (!chatDir || !fs.existsSync(chatDir)) return res.json({ memories: [], count: 0, date: '' });

    let chatMessages;
    try {
        const parsed = await getMessages(chatDir);
        chatMessages = parsed.messages || [];
    } catch {
        return res.json({ memories: [], count: 0, date: '' });
    }

    const today = new Date();
    const todayMonth = today.getMonth() + 1;
    const todayDay = today.getDate();

    // Find messages from this day across both YYYY-MM-DD and DD/MM/YY(YY) formats
    const memories = [];
    for (const msg of chatMessages) {
        if (!msg.date || msg.type === 'system') continue;
        const parsedDt = parseChatDateParts(msg.date);
        if (!parsedDt) continue;
        if (parsedDt.month === todayMonth && parsedDt.day === todayDay) {
            memories.push(msg);
        }
    }

    // Limit to 20 most interesting (those with text)
    const filtered = memories
        .filter(m => m.text && m.text.length > 5)
        .slice(0, 20);

    res.json({
        memories: filtered,
        count: memories.length,
        date: `${todayMonth}/${todayDay}`,
    });
});

// ---------- Chat Summary (quick stats) ----------
router.get('/summary', async (req, res) => {
    const chatFolder = req.query.chat;
    if (!chatFolder) return res.status(400).json({ error: 'chat required' });

    const { dirKey } = getOwner(req);
    const chatDir = getSafeChatDir(dirKey, chatFolder);
    if (!chatDir || !fs.existsSync(chatDir)) return res.status(404).json({ error: 'Chat not found' });

    let chatMessages;
    try {
        const parsed = await getMessages(chatDir);
        chatMessages = parsed.messages || [];
    } catch {
        return res.status(404).json({ error: 'Chat not found' });
    }

    const total = chatMessages.filter(m => m.type !== 'system').length;
    const media = chatMessages.filter(m => m.attachment && m.type !== 'system').length;
    const links = chatMessages.filter(m => m.text && (m.text.includes('http') || m.text.includes('www.'))).length;

    // Sender breakdown
    const senderCounts = {};
    for (const m of chatMessages) {
        if (m.sender && m.type !== 'system') senderCounts[m.sender] = (senderCounts[m.sender] || 0) + 1;
    }
    const senders = Object.entries(senderCounts).sort((a, b) => b[1] - a[1]);

    // Date range
    const dates = chatMessages.filter(m => m.date).map(m => m.date);
    const firstDate = dates[0] || null;
    const lastDate = dates[dates.length - 1] || null;

    // Most active hour
    const hourCounts = {};
    for (const m of chatMessages) {
        if (!m.time) continue;
        const hour = parseInt(m.time.split(':')[0]);
        if (!isNaN(hour)) hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    }
    const peakHour = Object.entries(hourCounts).sort((a, b) => b[1] - a[1])[0];

    // Emoji count
    const emojiRegex = /[\u{1f300}-\u{1f9ff}\u{2600}-\u{27bf}]/gu;
    let emojiCount = 0;
    for (const m of chatMessages) {
        if (m.text) emojiCount += (m.text.match(emojiRegex) || []).length;
    }

    res.json({
        total,
        media,
        links,
        emojiCount,
        senders,
        firstDate,
        lastDate,
        peakHour: peakHour ? { hour: parseInt(peakHour[0]), count: peakHour[1] } : null,
        daysSpan: firstDate && lastDate ? Math.ceil((parseDateStr(lastDate) - parseDateStr(firstDate)) / 86400000) : 0,
    });
});

function parseChatDateParts(dateStr) {
    if (!dateStr) return null;
    const str = String(dateStr).trim();
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(str)) {
        const [y, m, d] = str.split('-').map(Number);
        return { year: y, month: m, day: d };
    }
    const parts = str.split(/[\/\-\.]/);
    if (parts.length === 3) {
        if (parts[0].length === 4) {
            return { year: Number(parts[0]), month: Number(parts[1]), day: Number(parts[2]) };
        }
        const y = parts[2].length === 2 ? Number(`20${parts[2]}`) : Number(parts[2]);
        return { year: y, month: Number(parts[1]), day: Number(parts[0]) };
    }
    return null;
}

function parseDateStr(dateStr) {
    const p = parseChatDateParts(dateStr);
    if (!p || isNaN(p.year) || isNaN(p.month) || isNaN(p.day)) return 0;
    return new Date(p.year, p.month - 1, p.day).getTime();
}


// Statistical fallback for compatibility
function computeStatisticalCompatibility(chatMessages) {
    let laughs = 0, questions = 0;
    const senders = {};
    chatMessages.forEach(m => {
        if (m.sender) senders[m.sender] = (senders[m.sender] || 0) + 1;
        if (m.text) {
            if (/[\u{1F600}-\u{1F64F}|😂|🤣|😭|haha|hehe|lol]/iu.test(m.text)) laughs++;
            if (m.text.includes("?")) questions++;
        }
    });
    const counts = Object.values(senders);
    const total = chatMessages.length || 1;
    const diff = counts.length >= 2 ? Math.abs((counts[0] - counts[1]) / total) : 0.2;
    
    let score = 76;
    if (diff <= 0.15) score += 10;
    else if (diff <= 0.3) score += 6;
    else score += 2;
    
    if (laughs > 12) score += 6;
    else if (laughs > 3) score += 3;
    
    if (questions > 10) score += 4;
    else if (questions > 3) score += 2;
    
    score = Math.min(97, Math.max(72, score));
    return {
        score,
        summary: "Strong mutual dynamic! Your chat exhibits balanced conversational effort, comfortable responsiveness, and natural chemistry."
    };
}

// Compatibility Endpoint (protected by aiGate + burst limiter)
router.post("/chat/:folder/compatibility", aiGate, async (req, res) => {
    let chatMessages = [];
    try {
        const chatFolder = req.params.folder;
        const { dirKey } = getOwner(req);
        const chatDir = getSafeChatDir(dirKey, chatFolder);
        if (!chatDir || !fs.existsSync(chatDir)) return res.status(404).json({ error: "Chat folder not found" });

        const parsed = await getMessages(chatDir);
        chatMessages = parsed.messages || [];

        if (chatMessages.length < 5) {
            return res.json({
                score: 80,
                summary: "Conversations are just getting started, showing initial friendly connection."
            });
        }

        // Take a uniform sample of max 200 messages for analysis
        let sample = [];
        if (chatMessages.length <= 200) {
            sample = chatMessages;
        } else {
            const step = Math.max(1, Math.floor(chatMessages.length / 200));
            for (let i = 0; i < chatMessages.length; i += step) {
                sample.push(chatMessages[i]);
                if (sample.length >= 200) break;
            }
        }
        
        const contextStr = formatContext(sample);
        const prompt = `Analyze the following chat context and determine a compatibility score (0 to 100) between the participants based on their communication style, responsiveness, affection, shared humor, and conflict resolution. 
Provide a short 2-3 sentence summary explaining the score.
Output STRICTLY valid JSON with this format: {"score": 85, "summary": "Your explanation here."}
        
Context:
${contextStr}`;

        let replyText = "";
        await callLLM({
            feature: "compatibility",
            messages: [{ role: "user", content: prompt }],
            systemPrompt: "Respond ONLY with JSON.",
            userId: req.user?.id || null,
            onToken: (txt) => { replyText += txt; }
        });
        
        let jsonStr = replyText;
        const match = replyText.match(/\{[\s\S]*\}/);
        if (match) jsonStr = match[0];
        
        const data = JSON.parse(jsonStr);
        const score = Number(data.score);
        if (isNaN(score)) throw new Error("Invalid score returned by LLM");

        res.json({
            score: Math.min(100, Math.max(0, score)),
            summary: data.summary || "Great dynamic and connection!"
        });
    } catch (e) {
        console.warn("Compatibility AI call failed, falling back to statistics:", e.message || e);
        const fallback = computeStatisticalCompatibility(chatMessages);
        res.json(fallback);
    }
});

module.exports = router;

