const fs = require('fs');
const path = require('path');
const { parseChatFile, findChatFile } = require('./parser');

const CACHE_VERSION = 12;
const CACHE_NAME = '_chat.cache.json';

async function getMessages(chatDir) {
    const chatFile = findChatFile(chatDir);
    if (!chatFile) {
        const err = new Error('Chat file not found');
        err.code = 'NO_CHAT_FILE';
        throw err;
    }

    const cachePath = path.join(chatDir, CACHE_NAME);
    const chatStat = fs.statSync(chatFile);

    if (fs.existsSync(cachePath)) {
        try {
            const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            if (
                cached.version === CACHE_VERSION &&
                cached.sourceMtime === chatStat.mtimeMs &&
                cached.sourceSize === chatStat.size &&
                Array.isArray(cached.messages)
            ) {
                return { 
                    messages: cached.messages, 
                    cached: true, 
                    format: cached.format,
                    isGroup: cached.isGroup || false,
                    participants: cached.participants || [],
                    participantStats: cached.participantStats || {}
                };
            }
        } catch {
            // fall through, will re-parse
        }
    }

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

    try {
        const ws = fs.createWriteStream(cachePath);
        const meta = {
            version: CACHE_VERSION,
            sourceMtime: chatStat.mtimeMs,
            sourceSize: chatStat.size,
            format,
            isGroup,
            participants,
            participantStats
        };
        ws.write(JSON.stringify(meta).slice(0, -1)); // remove closing brace
        ws.write(',"messages":[');
        let first = true;
        for (const m of messages) {
            if (!first) ws.write(',');
            ws.write(JSON.stringify(m));
            first = false;
        }
        ws.write(']}');
        ws.end();
        
        await new Promise((resolve, reject) => {
            ws.on('finish', resolve);
            ws.on('error', reject);
        });
    } catch (err) {
        console.warn('Cache write failed:', err.message);
    }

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
            db.prepare(`UPDATE chats SET is_group = ?, participants = ?, message_count = ?, display_name = ? WHERE ${whereClause}`)
              .run(isGroup ? 1 : 0, JSON.stringify(participants), messages.length, dispName, folderName, ownerKey);
        } else {
            db.prepare(`UPDATE chats SET is_group = ?, participants = ?, message_count = ? WHERE ${whereClause}`)
              .run(isGroup ? 1 : 0, JSON.stringify(participants), messages.length, folderName, ownerKey);
        }
    } catch (e) {}

    return { messages, cached: false, format, isGroup, participants, participantStats };
}

function invalidateCache(chatDir) {
    const cachePath = path.join(chatDir, CACHE_NAME);
    if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath);
}

module.exports = { getMessages, invalidateCache };
