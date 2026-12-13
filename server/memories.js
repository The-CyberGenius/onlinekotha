const { randomBytes } = require('node:crypto');
const { db, getSetting } = require('./db');
const { encrypt, decrypt } = require('./crypto');

db.exec(`
    CREATE TABLE IF NOT EXISTS memory_journal (
        chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        message_id INTEGER NOT NULL, note TEXT NOT NULL,
        PRIMARY KEY(chat_id, message_id)
    );
    CREATE TABLE IF NOT EXISTS memory_imports (
        chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
        digest TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS memory_import_digest ON memory_imports(digest);
    CREATE TABLE IF NOT EXISTS invite_codes (
        owner INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        code TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS invite_rewards (
        recipient INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        inviter INTEGER REFERENCES users(id) ON DELETE SET NULL,
        awarded INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS invite_rewards_owner ON invite_rewards(inviter);
`);

const maxRewards = 5;
const week = 7 * 86400000;
const earned = db.prepare('SELECT count(*) AS n FROM invite_rewards WHERE inviter=?');
function lifetimeLimit(id) {
    const base = Number(getSetting('free_lifetime_messages','12'));
    return base > 0 ? base + Math.min(maxRewards, earned.get(id).n) : base;
}
const eligible = user => user?.id > 0 && user.plan !== 'guest' && !user.is_impersonating && !user.is_suspended;
const award = db.transaction((user, token) => {
    const { code, start } = JSON.parse(decrypt(token));
    const inviter = db.prepare('SELECT owner FROM invite_codes JOIN users ON owner=users.id WHERE code=? AND COALESCE(is_suspended,0)=0').get(code)?.owner;
    const now = Date.now();
    if (!inviter || inviter === user.id || !Number.isFinite(start) || start > now || now-start > week) return true;
    const account = db.prepare('SELECT created_at,email_verified FROM users WHERE id=?').get(user.id);
    if (!account || account.created_at < start || earned.get(inviter).n >= maxRewards) return true;
    if (!account.email_verified || !db.prepare('SELECT 1 FROM chats WHERE user_id=? AND deleted_by_user=0 AND message_count>0').get(user.id)) return false;
    db.prepare('INSERT OR IGNORE INTO invite_rewards(recipient,inviter,awarded) VALUES(?,?,?)').run(user.id,inviter,now);
    return true;
});
function claim(req,res) {
    const token = req.cookies?.kotha_invite;
    if (!token || !eligible(req.user)) return;
    try {
        if (!award(req.user,token)) return;
    } catch { /* Ignore expired or unreadable cookies without disrupting login. */ }
    res.clearCookie('kotha_invite',{path:'/'});
}

function mount(app) {
    require('./retention').mount(app);
    app.get('/invite/:code',(req,res) => {
        res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex','Referrer-Policy':'no-referrer'});
        const code = req.params.code;
        if (!req.user && !req.cookies.kotha_invite && /^[a-f0-9]{32}$/.test(code) && db.prepare('SELECT 1 FROM invite_codes WHERE code=?').get(code)) {
            res.cookie('kotha_invite',encrypt(JSON.stringify({code,start:Date.now()})),{httpOnly:true,secure:true,sameSite:'lax',maxAge:week,path:'/'});
        }
        res.redirect('/app');
    });
    app.get('/api/auth/me',(req,res,next)=>{claim(req,res);next();});
    app.post('/api/user/invite',(req,res)=>{
        if (!eligible(req.user)) return res.sendStatus(403);
        if (!db.prepare('SELECT 1 FROM users WHERE id=? AND email_verified=1').get(req.user.id))
            return res.status(403).json({error:'Verify your email before creating an invite.'});
        db.prepare('INSERT OR IGNORE INTO invite_codes VALUES(?,?)').run(req.user.id,randomBytes(16).toString('hex'));
        res.set('Cache-Control','no-store').json({code:db.prepare('SELECT code FROM invite_codes WHERE owner=?').get(req.user.id).code,earned:earned.get(req.user.id).n,max:maxRewards});
    });
    app.post('/api/user/journal',(req,res)=>{
        if (!eligible(req.user)) return res.sendStatus(403);
        res.set('Cache-Control','no-store');
        const { chat, id, note } = req.body || {};
        if (typeof chat !== 'string') return res.sendStatus(400);
        const row=db.prepare('SELECT id FROM chats WHERE user_id=? AND folder_name=? AND deleted_by_user=0').get(req.user.id,chat);
        if (!row) return res.sendStatus(404);
        if (id === undefined) {
            const notes=db.prepare('SELECT message_id,note FROM memory_journal WHERE chat_id=? ORDER BY message_id DESC LIMIT 200').all(row.id);
            return res.json(notes.map(n=>({id:n.message_id,note:decrypt(n.note)})));
        }
        if (!Number.isSafeInteger(id) || id<0 || typeof note!=='string' || note.length>500) return res.sendStatus(400);
        if (note.trim()) {
            const entries=db.prepare('SELECT count(*) n FROM memory_journal WHERE chat_id=? AND message_id<>?').get(row.id,id);
            if (entries.n>=200) return res.status(409).json({error:'Journal full. Remove an older note first.'});
            db.prepare('INSERT OR REPLACE INTO memory_journal VALUES(?,?,?)').run(row.id,id,encrypt(note.trim()));
        } else db.prepare('DELETE FROM memory_journal WHERE chat_id=? AND message_id=?').run(row.id,id);
        res.json({ok:true});
    });
}
module.exports={mount,lifetimeLimit,claim};
