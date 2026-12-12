const fs = require('fs');
const path = require('path');
const { parseChatFile, findChatFile } = require('./parser');

const { pipeline } = require('node:stream/promises');
const { randomUUID } = require('node:crypto');
const pending = new Map();
const CACHE_VERSION = 13;
const CACHE_NAME = '_chat.cache.json';
const META_NAME = '_meta.cache.json';
const MAX_LRU_CHATS = 24;

// Bounded in-memory LRU cache keyed by chatDir -> { sourceMtime, sourceSize, data }
const memCache = new Map();

function getLru(chatDir, sourceMtime, sourceSize) {
    const entry = memCache.get(chatDir);
    if (!entry) return null;
    if (entry.sourceMtime !== sourceMtime || entry.sourceSize !== sourceSize) {
        memCache.delete(chatDir);
        return null;
    }
    // Refresh recency
    memCache.delete(chatDir);
    memCache.set(chatDir, entry);
    return entry.data;
}

function setLru(chatDir, sourceMtime, sourceSize, data) {
    if (memCache.has(chatDir)) memCache.delete(chatDir);
    memCache.set(chatDir, { sourceMtime, sourceSize, data });
    // Bound both long messages and high object counts. Huge archives stay on disk.
    let bytes = 0, rows = 0;
    for (const entry of memCache.values()) {
        bytes += entry.sourceSize;
        rows += entry.data.messages.length;
    }
    if (sourceSize > 32 * 1024 * 1024 || data.messages.length > 250000) {
        memCache.delete(chatDir);
        return;
    }
    while (memCache.size > MAX_LRU_CHATS || bytes > 32 * 1024 * 1024 || rows > 250000) {
        const oldestKey = memCache.keys().next().value;
        const oldest = memCache.get(oldestKey);
        bytes -= oldest.sourceSize;
        rows -= oldest.data.messages.length;
        memCache.delete(oldestKey);
    }
}

function writeSidecarMeta(chatDir, metaObj) {
    try {
        fs.writeFileSync(path.join(chatDir, META_NAME), JSON.stringify(metaObj), 'utf8');
    } catch (_) {}
}

function getChatMeta(chatDir) {
    const metaPath = path.join(chatDir, META_NAME);
    if (fs.existsSync(metaPath)) {
        try {
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
            if (meta && meta.version === CACHE_VERSION && Array.isArray(meta.participants)) {
                return meta;
            }
        } catch (_) {}
    }
    const cachePath = path.join(chatDir, CACHE_NAME);
    if (fs.existsSync(cachePath)) {
        try {
            const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            if (cached && cached.version === CACHE_VERSION && Array.isArray(cached.participants)) {
                const metaObj = {
                    version: CACHE_VERSION,
                    sourceMtime: cached.sourceMtime,
                    sourceSize: cached.sourceSize,
                    format: cached.format,
                    isGroup: Boolean(cached.isGroup),
                    participants: cached.participants,
                    participantStats: cached.participantStats || {},
                    messageCount: Array.isArray(cached.messages) ? cached.messages.length : 0,
                };
                writeSidecarMeta(chatDir, metaObj);
                return metaObj;
            }
        } catch (_) {}
    }
    return null;
}

async function getMessages(chatDir) {
    const chatFile = findChatFile(chatDir);
    if (!chatFile) {
        const err = new Error('Chat file not found');
        err.code = 'NO_CHAT_FILE';
        throw err;
    }

    const cachePath = path.join(chatDir, CACHE_NAME);
    const chatStat = fs.statSync(chatFile);

    const memHit = getLru(chatDir, chatStat.mtimeMs, chatStat.size);
    if (memHit) {
        return {
            ...memHit,
            messages: memHit.messages.slice(),
            cached: true,
        };
    }

    const key = JSON.stringify([chatFile, chatStat.mtimeMs, chatStat.size, chatStat.ino]);
    let job = pending.get(chatDir);
    if (!job || job.key !== key) {
        job = { key };
        pending.set(chatDir, job);
        job.promise = loadMessages(chatDir, chatFile, chatStat, cachePath, job)
            .finally(() => {
                if (pending.get(chatDir) === job) pending.delete(chatDir);
            });
    }
    const result = await job.promise;
    return { ...result, messages: result.messages.slice() };
}

function* encodeCache(meta, messages) {
    let chunk = JSON.stringify(meta).slice(0, -1) + ',"messages":[';
    for (let i = 0; i < messages.length; i++) {
        chunk += (i ? ',' : '') + JSON.stringify(messages[i]);
        if (chunk.length >= 65536) {
            yield chunk;
            chunk = '';
        }
    }
    yield chunk + ']}';
}

async function loadMessages(chatDir, chatFile, chatStat, cachePath, job) {
    const current = () => pending.get(chatDir) === job;
    if (fs.existsSync(cachePath)) {
        try {
            const cached = JSON.parse(await fs.promises.readFile(cachePath, 'utf8'));
            if (current() &&
                cached.version === CACHE_VERSION &&
                cached.sourceMtime === chatStat.mtimeMs &&
                cached.sourceSize === chatStat.size &&
                Array.isArray(cached.messages)
            ) {
                const payload = {
                    messages: cached.messages,
                    format: cached.format,
                    isGroup: cached.isGroup || false,
                    participants: cached.participants || [],
                    participantStats: cached.participantStats || {},
                };
                setLru(chatDir, chatStat.mtimeMs, chatStat.size, payload);
                if (!fs.existsSync(path.join(chatDir, META_NAME))) {
                    writeSidecarMeta(chatDir, {
                        version: CACHE_VERSION,
                        sourceMtime: chatStat.mtimeMs,
                        sourceSize: chatStat.size,
                        format: cached.format,
                        isGroup: Boolean(cached.isGroup),
                        participants: cached.participants || [],
                        participantStats: cached.participantStats || {},
                        messageCount: cached.messages.length,
                    });
                }
                return {
                    ...payload,
                    cached: true,
                };
            }
        } catch {
            // fall through, will re-parse
        }
    }

    if (!current()) throw new Error('Chat changed');
    const { messages, format } = await parseChatFile(chatFile);

    const sendersCount = {};
    let totalMessages = 0;
    
    for (const m of messages) {
        if (m.type !== 'system' && m.sender) {
            sendersCount[m.sender] = (sendersCount[m.sender] || 0) + 1;
            totalMessages++;
        }
    }
    
    const sortedSenders = Object.keys(sendersCount).sort((a, b) => sendersCount[b] - sendersCount[a]);
    const dynamicThreshold = Math.min(2, Math.max(1, Math.floor(totalMessages * 0.005)));
    const realParticipants = sortedSenders.filter(s => sendersCount[s] >= dynamicThreshold);
    
    if (realParticipants.length === 0) realParticipants.push(...sortedSenders);


    let isGroup = realParticipants.length > 2;
    if (isGroup && sortedSenders.length >= 2) {
        const top2Messages = sendersCount[sortedSenders[0]] + sendersCount[sortedSenders[1]];
        if (top2Messages / Math.max(totalMessages, 1) > 0.95) {
            isGroup = false;
            realParticipants.length = 2; // Trim to top 2
            realParticipants[0] = sortedSenders[0];
            realParticipants[1] = sortedSenders[1];
        }
    }
    
    const participants = realParticipants;

    // Build stats for the identified real participants
    const participantStats = {};
    for (const p of participants) {
        participantStats[p] = sendersCount[p] || 0;
    }

    const tempPath = cachePath + '.' + randomUUID() + '.tmp';
    const meta = {
        version: CACHE_VERSION, sourceMtime: chatStat.mtimeMs, sourceSize: chatStat.size,
        format, isGroup, participants, participantStats
    };
    if (!current()) throw new Error('Chat changed');
    try {
        await pipeline(encodeCache(meta, messages),
            fs.createWriteStream(tempPath, { flags: 'wx', mode: 0o600 }));
        if (current()) {
            fs.renameSync(tempPath, cachePath);
            writeSidecarMeta(chatDir, { ...meta, messageCount: messages.length });
        }
    } catch (err) {
        console.warn('Cache write failed:', err.message);
    } finally {
        if (fs.existsSync(tempPath)) await fs.promises.unlink(tempPath).catch(() => {});
    }
    if (!current()) throw new Error('Chat changed');

    setLru(chatDir, chatStat.mtimeMs, chatStat.size, {
        messages,
        format,
        isGroup,
        participants,
        participantStats,
    });

    try {
        const { db } = require('./db');
        const folderName = path.basename(chatDir);
        const ownerDirName = path.basename(path.dirname(chatDir));
        const isGuestDir = ownerDirName.startsWith('u_gst_');
        const ownerVal = ownerDirName.replace(/^u_/, '');

        let dispName = null;
        if (participants.length === 2 && !isGroup) {
            dispName = `${participants[0]} & ${participants[1]}`;
        }
        const whereClause = isGuestDir ? 'folder_name = ? AND guest_id = ?' : 'folder_name = ? AND user_id = ?';
        const ownerKey = isGuestDir ? ownerVal : Number(ownerVal);
        if (!isGuestDir && isNaN(ownerKey)) return { messages, cached: false, format, isGroup, participants, participantStats };

        if (dispName) {
            db.prepare(`UPDATE chats SET is_group = ?, participants = ?, message_count = ?, display_name = CASE WHEN display_name IS NULL OR TRIM(display_name) = '' OR LOWER(TRIM(display_name)) IN ('_chat','chat','whatsapp chat','shared_chat','whatsapp_chat') THEN ? ELSE display_name END WHERE ${whereClause}`)
              .run(isGroup ? 1 : 0, JSON.stringify(participants), messages.length, dispName, folderName, ownerKey);
        } else {
            db.prepare(`UPDATE chats SET is_group = ?, participants = ?, message_count = ? WHERE ${whereClause}`)
              .run(isGroup ? 1 : 0, JSON.stringify(participants), messages.length, folderName, ownerKey);
        }
    } catch (e) {}

    return { messages, cached: false, format, isGroup, participants, participantStats };
}

function invalidateCache(chatDir) {
    pending.delete(chatDir);
    memCache.delete(chatDir);
    const cachePath = path.join(chatDir, CACHE_NAME);
    const metaPath = path.join(chatDir, META_NAME);
    if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath);
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
}

module.exports = { getMessages, getChatMeta, invalidateCache };
