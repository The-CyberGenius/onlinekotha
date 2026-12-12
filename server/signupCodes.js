const { randomInt, randomBytes, createHmac, timingSafeEqual } = require('crypto');

// Single-process EC2 app. Restarting invalidates pending codes, never accounts.
const challenges = new Map();
const key = randomBytes(32);
const digest = (email, code) => createHmac('sha256', key).update(email + ':' + code).digest();
function validEmail(email) {
    return typeof email === 'string' && email.length <= 254 &&
        /^[a-z0-9_+%'-]+(?:\.[a-z0-9_+%'-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(email);
}
async function issue(email, deliver) {
    const now = Date.now();
    for (const [addr, row] of challenges) if (row.expires <= now) challenges.delete(addr);
    if (!validEmail(email)) throw new Error('Invalid email');
    if (challenges.size >= 5000 || challenges.get(email)?.retry > now) return false;
    const code = String(randomInt(100000, 1000000));
    const row = { hash: digest(email, code), tries: 5, expires: now + 600000, retry: now + 60000 };
    challenges.set(email, row);
    try {
        await deliver(email, code);
        return true;
    } catch (error) {
        if (challenges.get(email) === row) challenges.delete(email);
        throw error;
    }
}
function consume(email, code) {
    const row = challenges.get(email);
    if (!row || row.expires <= Date.now() || row.tries <= 0) return false;
    row.tries--;
    if (typeof code !== 'string' || !/^\d{6}$/.test(code) || !timingSafeEqual(row.hash, digest(email, code))) return false;
    challenges.delete(email);
    return true;
}
module.exports = { issue, consume, validEmail };
