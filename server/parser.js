const fs = require('fs');
const path = require('path');
const readline = require('readline');

// Robust Date and Time matching to support WhatsApp exports across locales & platforms
// (English, Hindi, Spanish, Portuguese, French, German, Italian, Indonesian, Russian, Chinese, Japanese, Korean, Arabic)
const MERIDIAN_WORDS = 'AM|PM|am|pm|a\\.\\s*m\\.|p\\.\\s*m\\.|a\\.m\\.|p\\.m\\.|A\\.M\\.|P\\.M\\.|上午|下午|中午|晚上|早上|凌晨|午夜|午前|午後|오전|오후|ص|م';
const NUMERIC_DATE_PAT = `\\d{1,4}\\s*[\\/\\-\\.]\\s*\\d{1,2}\\s*[\\/\\-\\.]\\s*\\d{1,4}\\.?`;
const CJK_DATE_PAT = `\\d{4}[年년]\\s*\\d{1,2}[月월]\\s*\\d{1,2}[日일](?:\\([^)]{1,4}\\))?`;
const DATE_PAT = `(?:${CJK_DATE_PAT}|${NUMERIC_DATE_PAT})`;
const CLOCK_PAT = `\\d{1,2}[:\\.]\\d{2}(?:[:\\.]\\d{2})?`;
const TIME_PAT = `(?:(?:${MERIDIAN_WORDS})\\s*)?${CLOCK_PAT}(?:\\s*(?:${MERIDIAN_WORDS}))?`;
const DT_JOIN_PAT = `(?:[,\\s]+|\\s+(?:à|um|at|om|kl\\.?)\\s+)`;

// Bracketed iOS / Desktop / Web copy-paste: [3/22/23, 4:51 PM] or [16:51, 3/22/23] or [12/05/2024 à 14:30:22]
const BRACKET_REGEX = new RegExp(`^\\[([^\\]]+)\\]\\s*([^:]+?)(?:\\s*:\\s*(.*))?$`);
const BRACKET_TIME_REGEX = new RegExp(TIME_PAT);
const BRACKET_DATE_REGEX = new RegExp(DATE_PAT);

// Standard Android / Desktop with dash delimiter: 3/22/23, 4:51 PM - Sender: Message
const STANDARD_DASH_REGEX = new RegExp(`^(${DATE_PAT})${DT_JOIN_PAT}(${TIME_PAT})\\s*[-–—]\\s+([^:]+?)(?:\\s*:\\s*(.*))?$`);
// Korean / comma fallback when lines lack dashes but have explicit `Sender: Message`
const STANDARD_NODASH_REGEX = new RegExp(`^(${DATE_PAT})${DT_JOIN_PAT}(${TIME_PAT})[,\\s]+([^:]+?)\\s*:\\s*(.*)$`);

// System-message phrases that sometimes contain a colon (e.g., group description/subject changes)
const SYSTEM_ACTION_IN_SENDER_RX = /(?:\bchanged the subject\b|\bchanged the group\b|\bchanged this group|\bpinned a message\b|\bdisappearing messages\b|\bsecurity code\b|\bencryption key\b|\bmessages and calls are end-to-end\b)/i;

// Universal Attachments across all languages
const EXT_LIST = 'jpg|jpeg|png|webp|gif|heic|tif|tiff|bmp|svg|mp4|mov|avi|mkv|3gp|webm|m4a|opus|oga|ogg|mp3|wav|aac|amr|pdf|docx?|xlsx?|pptx?|csv|vcf|vcard|zip|rar|7z|txt|apk';

// iOS attachment: <attached: filename.ext> or <adjunto: filename.ext> or <pièce jointe : filename.ext>
const IOS_ATTACH_REGEX = new RegExp(`<[^:>]+:\\s*([^>]+?\\.(?:${EXT_LIST}))\\s*>`, 'i');

// Android attachment: supports Unicode filenames (accented, Hindi, CJK, spaces, etc.)
const ANDROID_ATTACH_REGEX = new RegExp(`^([^\\r\\n\\/\\\\<>:"|?*]+?\\.(?:${EXT_LIST}))\\s*(?:\\([^)]+\\)|（[^）]+）)\\s*(.*)$`, 'i');

const MEDIA_EXT = {
    image: ['.jpg', '.jpeg', '.png', '.gif', '.heic'],
    video: ['.mp4', '.mov', '.avi', '.mkv', '.3gp'],
    audio: ['.m4a', '.opus', '.mp3', '.wav', '.ogg', '.aac'],
};

function classifyAttachment(filename) {
    if (!filename) return 'document';
    const ext = path.extname(filename).toLowerCase();
    const base = path.basename(filename).toUpperCase();
    if (ext === '.webp' || base.startsWith('STK-')) return 'sticker';
    for (const [type, exts] of Object.entries(MEDIA_EXT)) {
        if (exts.includes(ext)) return type;
    }
    return 'document';
}

function sanitizeRawLine(rawLine) {
    if (!rawLine) return '';
    return rawLine
        .replace(/[\uFEFF\u200E\u200F\u200B\u202A\u202B\u202C\u202D\u202E\u2060\u2066\u2067\u2068\u2069]/g, '')
        .replace(/[\u202F\u00A0\u2000-\u200A\u205F\u3000]/g, ' ');
}

function isValidBracketHeader(inside) {
    if (!inside || inside.length > 64) return false;
    return BRACKET_TIME_REGEX.test(inside) && BRACKET_DATE_REGEX.test(inside);
}

function detectFormat(line) {
    const bm = line.match(BRACKET_REGEX);
    if (bm && isValidBracketHeader(bm[1].trim())) return 'bracket';
    if (STANDARD_DASH_REGEX.test(line)) return 'standard';
    if (STANDARD_NODASH_REGEX.test(line)) return 'standard-nodash';
    return null;
}

function normalizeTime(rawTime) {
    if (!rawTime) return '';
    let t = rawTime.trim();

    // Normalize dot-separated times used in Indonesian/Italian/Dutch exports (14.30 / 14.30.22 -> 14:30 / 14:30:22)
    t = t.replace(/(\d{1,2})\.(\d{2})(?:\.(\d{2}))?/g, (_, h, m, s) => s ? `${h}:${m}:${s}` : `${h}:${m}`);

    // Check Chinese / East Asian / Arabic / Latin prefixes
    const prefixMatch = t.match(/^(上午|早上|凌晨|午夜|中午|下午|晚上|午前|午後|오전|오후|ص|م|AM|PM|am|pm|a\.\s*m\.|p\.\s*m\.)\s*(\d{1,2}:\d{2}(?::\d{2})?)/i);
    if (prefixMatch) {
        const pfx = prefixMatch[1].toLowerCase().replace(/\s+/g, '');
        const timeDigits = prefixMatch[2];
        const isPM = ['下午', '晚上', '中午', '午後', '오후', 'م', 'pm', 'p.m.'].includes(pfx);
        const parts = timeDigits.split(':');
        let h = parseInt(parts[0], 10);
        const m = parts[1];
        const s = parts[2] ? ':' + parts[2] : '';

        if (pfx === '中午') {
            return `${h}:${m}${s} PM`;
        } else if (pfx === '午夜' || pfx === '凌晨') {
            if (h === 12) h = 0;
            return `${h === 0 ? 12 : h}:${m}${s} AM`;
        } else if (isPM) {
            return `${h}:${m}${s} PM`;
        } else {
            return `${h}:${m}${s} AM`;
        }
    }

    // Check Chinese / East Asian / Arabic / Latin suffixes
    const suffixMatch = t.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s*(上午|早上|凌晨|午夜|中午|下午|晚上|午前|午後|오전|오후|ص|م|AM|PM|am|pm|a\.\s*m\.|p\.\s*m\.)/i);
    if (suffixMatch) {
        const timeDigits = suffixMatch[1];
        const sfx = suffixMatch[2].toLowerCase().replace(/\s+/g, '');
        const isPM = ['下午', '晚上', '中午', '午後', '오후', 'م', 'pm', 'p.m.'].includes(sfx);
        const parts = timeDigits.split(':');
        let h = parseInt(parts[0], 10);
        const m = parts[1];
        const s = parts[2] ? ':' + parts[2] : '';
        return `${h}:${m}${s} ${isPM ? 'PM' : 'AM'}`;
    }

    return t;
}

function parseLine(line, format) {
    let regex = STANDARD_DASH_REGEX;
    if (format === 'bracket') regex = BRACKET_REGEX;
    else if (format === 'standard-nodash') regex = STANDARD_NODASH_REGEX;

    const match = line.match(regex);
    if (!match) return null;

    let date, time, sender, rawText;

    if (format === 'bracket') {
        const inside = match[1].trim();
        if (!isValidBracketHeader(inside)) return null;
        // Extract time pattern: e.g. 23:18:22 or 4:51 PM or 下午5:43 or 14.30.22
        const timeMatch = inside.match(BRACKET_TIME_REGEX);
        if (timeMatch) {
            time = normalizeTime(timeMatch[0].trim());
            date = inside.replace(timeMatch[0], '')
                         .replace(/^[\s\,\@à\–\—\-]+|[\s\,\@à\–\—\-]+$/g, '')
                         .trim();
        } else {
            const dtParts = inside.split(',');
            if (dtParts.length === 2) {
                const p1 = dtParts[0].trim();
                const p2 = dtParts[1].trim();
                if (p1.includes(':')) { time = normalizeTime(p1); date = p2; }
                else { date = p1; time = normalizeTime(p2); }
            } else {
                date = inside;
                time = '';
            }
        }
        sender = match[2];
        rawText = match[3];
    } else {
        date = match[1];
        time = normalizeTime(match[2].trim());
        sender = match[3];
        rawText = match[4];
    }

    // Normalize CJK / Korean written dates to YYYY-MM-DD immediately
    if (date) {
        const cjkMatch = date.match(/^(\d{4})[年년]\s*(\d{1,2})[月월]\s*(\d{1,2})[日일]/);
        if (cjkMatch) {
            date = `${cjkMatch[1]}-${cjkMatch[2].padStart(2, '0')}-${cjkMatch[3].padStart(2, '0')}`;
        } else {
            date = date.replace(/\s+/g, '').replace(/\.+$/, '');
        }
    }

    let text = rawText || '';
    let type = 'text';

    // Normalize international "Media omitted" tags
    if (text.includes('<省略影音内容>') || text.includes('<已省略媒體>') || text.includes('<省略媒體>') ||
        /<(?:Multimedia omitido|archivo omitido|Arquivo de mídia oculto|mídia omitida|Médias omis|Medien weggelassen|Medien ausgelassen|File multimediale omesso|Без медиафайлов|Media tidak disertakan)>/i.test(text)) {
        text = text.replace(/<省略影音内容>|<已省略媒體>|<省略媒體>|<(?:Multimedia omitido|archivo omitido|Arquivo de mídia oculto|mídia omitida|Médias omis|Medien weggelassen|Medien ausgelassen|File multimediale omesso|Без медиафайлов|Media tidak disertakan)>/gi, '<Media omitted>');
    }

    // Normalize international "This message was edited" tags
    if (text.includes('<这条消息已经过编辑>') || text.includes('<這條訊息已編輯>') ||
        /<(?:Este mensaje fue editado|Esta mensagem foi editada|Ce message a été modifié|Diese Nachricht wurde bearbeitet|Questo messaggio è stato modificato|Сообщение изменено|Pesan ini telah diedit)>/i.test(text)) {
        text = text.replace(/<这条消息已经过编辑>|<這條訊息已編輯>|<(?:Este mensaje fue editado|Esta mensagem foi editada|Ce message a été modifié|Diese Nachricht wurde bearbeitet|Questo messaggio è stato modificato|Сообщение изменено|Pesan ini telah diedit)>/gi, '<This message was edited>');
    }

    // Treat lines without a sender colon — OR system notices that happen to contain a colon — as system messages
    if (rawText === undefined || SYSTEM_ACTION_IN_SENDER_RX.test(sender)) {
        text = rawText !== undefined ? `${sender.trim()}: ${rawText}` : sender.trim();
        sender = 'system';
        type = 'system';
    }
    
    let attachment = null;

    if (type !== 'system') {
        const iosAttach = text.match(IOS_ATTACH_REGEX);
        const androidAttach = text.match(ANDROID_ATTACH_REGEX);

        if (iosAttach) {
            attachment = iosAttach[1].trim();
            text = text.replace(iosAttach[0], '').trim();
            type = classifyAttachment(attachment);
        } else if (androidAttach) {
            attachment = androidAttach[1].trim();
            text = (androidAttach[2] || '').trim();
            type = classifyAttachment(attachment);
        }
    }

    return {
        date,
        time,
        sender: sender.trim(),
        text,
        attachment,
        type,
    };
}

async function* readLinesUtfSafe(chatFilePath) {
    // Sniff first 4 bytes for UTF-16LE / UTF-16BE BOMs so Windows/old mobile exports decode cleanly
    const fd = fs.openSync(chatFilePath, 'r');
    const head = Buffer.alloc(4);
    const bytesRead = fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);

    if (bytesRead >= 2 && head[0] === 0xFF && head[1] === 0xFE) {
        const buf = await fs.promises.readFile(chatFilePath);
        const text = buf.subarray(2).toString('utf16le');
        for (const line of text.split(/\r?\n/)) yield line;
        return;
    }
    if (bytesRead >= 2 && head[0] === 0xFE && head[1] === 0xFF) {
        const buf = await fs.promises.readFile(chatFilePath);
        const body = buf.subarray(2);
        const evenLen = body.length - (body.length % 2);
        const swapped = Buffer.from(body.subarray(0, evenLen));
        swapped.swap16();
        const text = swapped.toString('utf16le');
        for (const line of text.split(/\r?\n/)) yield line;
        return;
    }

    const fileStream = fs.createReadStream(chatFilePath);
    const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });
    for await (const line of rl) {
        yield line;
    }
}

async function parseChatFile(chatFilePath) {
    const messages = [];
    let detectedFormat = null;
    let currentMessage = null;

    for await (const rawLine of readLinesUtfSafe(chatFilePath)) {
        const line = sanitizeRawLine(rawLine);

        if (!detectedFormat) {
            detectedFormat = detectFormat(line);
            if (!detectedFormat) continue;
        }

        const parsed = parseLine(line, detectedFormat);
        if (parsed) {
            if (currentMessage) messages.push(currentMessage);
            currentMessage = { id: messages.length, ...parsed };
        } else if (currentMessage && currentMessage.type !== 'system') {
            currentMessage.text = currentMessage.text ? (currentMessage.text + '\n' + line) : line;
        }
    }

    if (currentMessage) messages.push(currentMessage);

    // Normalize dates across the entire chat to YYYY-MM-DD
    let isUSFormat = false; // MM/DD/YY
    let ambiguous = true;
    for (const msg of messages) {
        if (!msg.date) continue;
        const parts = msg.date.split(/[\/\-\.]/);
        if (parts.length === 3) {
            if (parts[0].length === 4) continue; // Already YYYY-MM-DD
            const p0 = parseInt(parts[0]);
            const p1 = parseInt(parts[1]);
            if (p0 > 12 && p1 <= 12) {
                isUSFormat = false;
                ambiguous = false;
                break;
            } else if (p1 > 12 && p0 <= 12) {
                isUSFormat = true;
                ambiguous = false;
                break;
            }
        }
    }

    if (ambiguous) {
        let p0s = new Set();
        let p1s = new Set();
        let sampleParts = null;
        
        for (const msg of messages) {
            if (!msg.date) continue;
            const parts = msg.date.split(/[\/\-\.]/);
            if (parts.length === 3 && parts[0].length !== 4) {
                p0s.add(parts[0]);
                p1s.add(parts[1]);
                if (!sampleParts) sampleParts = parts;
            }
        }

        if (p0s.size > p1s.size) {
            isUSFormat = false; // p0 changes more, so p0 is day
        } else if (p1s.size > p0s.size) {
            isUSFormat = true; // p1 changes more, so p1 is day
        } else if (sampleParts) {
            // Check if one interpretation results in a future date
            const p0 = parseInt(sampleParts[0]);
            const p1 = parseInt(sampleParts[1]);
            let yearStr = sampleParts[2].replace(/\D/g, '');
            let year = yearStr.length === 2 ? 2000 + parseInt(yearStr) : parseInt(yearStr);
            
            const now = new Date();
            const dateIfUS = new Date(year, p0 - 1, p1); // MM/DD
            const dateIfNotUS = new Date(year, p1 - 1, p0); // DD/MM
            
            if (dateIfNotUS > now && dateIfUS <= now) {
                isUSFormat = true; // DD/MM is impossible (future), so it must be MM/DD
            } else if (dateIfUS > now && dateIfNotUS <= now) {
                isUSFormat = false; // MM/DD is impossible (future), so it must be DD/MM
            } else {
                // Fallback heuristic: leading zeros (e.g. 9/10/26 vs 09/10/26)
                if (sampleParts[0].length === 1 && sampleParts[1].length === 2) {
                    isUSFormat = true; // M/DD/YY is typical for US
                } else if (sampleParts[0].length === 2 && sampleParts[1].length === 1) {
                    isUSFormat = false; // DD/M/YY
                }
            }
        }
    }

    for (const msg of messages) {
        if (!msg.date) continue;
        const parts = msg.date.split(/[\/\-\.]/);
        if (parts.length === 3) {
            if (parts[0].length >= 4) {
                let yStr = parts[0].trim();
                if (yStr.length > 4) yStr = yStr.substring(0, 4);
                const mNum = Math.min(12, Math.max(1, parseInt(parts[1], 10) || 1));
                const dNum = Math.min(31, Math.max(1, parseInt(parts[2], 10) || 1));
                msg.date = `${yStr}-${String(mNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
                continue;
            }

            let day, month;
            if (isUSFormat) {
                month = parseInt(parts[0], 10);
                day = parseInt(parts[1], 10);
            } else {
                day = parseInt(parts[0], 10);
                month = parseInt(parts[1], 10);
            }
            // Defensive swap if single malformed line had month > 12 while day <= 12
            if (month > 12 && day >= 1 && day <= 12) {
                const tmp = month;
                month = day;
                day = tmp;
            }
            month = Math.min(12, Math.max(1, month || 1));
            day = Math.min(31, Math.max(1, day || 1));

            let yearStr = parts[2].trim().split(/\s+/)[0].replace(/\D/g, '');
            if (yearStr.length > 4) yearStr = yearStr.substring(0, 4);
            let year = yearStr.length === 2 ? 2000 + parseInt(yearStr, 10) : parseInt(yearStr, 10);
            if (!year || isNaN(year)) year = new Date().getFullYear();
            const dd = String(day).padStart(2, '0');
            const mm = String(month).padStart(2, '0');
            msg.date = `${year}-${mm}-${dd}`;
        }
    }

    return { messages, format: detectedFormat || 'unknown' };
}

function collectTxtCandidates(dir, out = []) {
    if (!fs.existsSync(dir)) return out;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        if (entry.name === '__MACOSX' || entry.name === '.git' || entry.name === 'node_modules' || entry.name.startsWith('._') || entry.name === '.DS_Store') {
            continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            collectTxtCandidates(full, out);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.txt')) {
            let size = 0;
            try { size = fs.statSync(full).size; } catch {}
            out.push({ path: full, name: entry.name, size });
        }
    }
    return out;
}

function findChatFile(folderPath) {
    if (!fs.existsSync(folderPath)) return null;

    const direct = path.join(folderPath, '_chat.txt');
    if (fs.existsSync(direct)) {
        try { if (fs.statSync(direct).size > 0) return direct; } catch { return direct; }
    }

    const candidates = collectTxtCandidates(folderPath);
    if (!candidates.length) return null;

    // Prefer non-empty _chat.txt anywhere inside archive
    const exactChat = candidates.filter(c => c.name === '_chat.txt' && c.size > 0).sort((a, b) => b.size - a.size);
    if (exactChat.length) return exactChat[0].path;

    // Prefer filenames matching chat pattern (largest first)
    const namedChat = candidates.filter(c => /^.*chat.*\.txt$/i.test(c.name) && c.size > 0).sort((a, b) => b.size - a.size);
    if (namedChat.length) return namedChat[0].path;

    // Fallback: largest non-empty .txt file (ignoring 0-byte placeholders when real logs exist)
    const nonEmpty = candidates.filter(c => c.size > 0).sort((a, b) => b.size - a.size);
    if (nonEmpty.length) return nonEmpty[0].path;

    return candidates[0].path;
}

module.exports = {
    parseChatFile,
    findChatFile,
    classifyAttachment,
};
