const { randomBytes, createHash } = require('node:crypto');
const { db } = require('./db');
const mail = require('./email');
const { requireAdmin, requireUser } = require('./auth');
const day = 86400000;
const site = 'https://www.onlinekotha.com';
const token = () => randomBytes(32).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
db.exec(`
CREATE TABLE IF NOT EXISTS weekly_preferences (
    owner INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    address_hash TEXT NOT NULL, requested INTEGER NOT NULL, confirmed INTEGER,
    next_at INTEGER, confirmation TEXT UNIQUE, cancellation TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS weekly_due ON weekly_preferences(next_at);
CREATE TABLE IF NOT EXISTS first_checkout (
    owner INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, started INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cohort_created ON users(created_at);
`);
const account = db.prepare('SELECT id,email FROM users WHERE id=? AND id>0 AND coalesce(is_suspended,0)=0');
const preference = db.prepare('SELECT * FROM weekly_preferences WHERE owner=?');
const activeChats = "coalesce(deleted_by_user,0)=0 AND message_count>0 AND folder_name!='kotha_assistant'";
const totals = db.prepare(`SELECT count(*) AS chats, coalesce(sum(message_count),0) AS messages,
    coalesce(sum((SELECT count(*) FROM memory_journal j WHERE j.chat_id=c.id)),0) AS notes
    FROM chats c WHERE user_id=? AND ${activeChats}`);
function status(u) {
    const row = preference.get(u.id);
    if (!row || row.address_hash !== digest(u.email)) return 'off';
    if (row.confirmed) return 'on';
    return row.confirmation && row.requested > Date.now()-day ? 'pending' : 'off';
}
async function deliver(u, subject, body, label, url, type, footer='') {
    if (!mail.configured()) return false;
    const result = await mail.sendMail({to:u.email, userId:u.id, subject, type,
        text:body+'\n\n'+label+' '+url+(footer?'\n\nUnsubscribe '+footer:''),
        html:'<div style="max-width:480px;margin:auto;font:16px/1.6 system-ui;color:#163c34"><strong>OnlineKotha</strong><h2>'+subject+'</h2><p>'+body+'</p><a style="display:inline-block;background:#116550;color:white;padding:10px 16px;border-radius:10px" href="'+url+'">'+label+'</a><p style="font-size:13px">'+(footer?'You opted in to weekly memories. <a href="'+footer+'">Unsubscribe</a>':'If you did not request this, ignore this email.')+'</p></div>'});
    return result.ok && result.mode==='smtp';
}
async function requestWeekly(u) {
    const now = Date.now(), prev = preference.get(u.id);
    if (status(u)==='on') return 'on';
    if (prev && prev.requested>now-60000) return 'wait';
    const key = token();
    db.prepare('INSERT OR REPLACE INTO weekly_preferences(owner,address_hash,requested,confirmation) VALUES(?,?,?,?)')
        .run(u.id,digest(u.email),now,digest(key));
    const sent = await deliver(u,'Confirm weekly memories','Would you like a weekly reminder to revisit your archive? Emails include counts only. You can unsubscribe at any time.','Confirm subscription',site+'/weekly.html#confirm/'+key,'weekly_confirm').catch(()=>false);
    if (!sent) {
        db.prepare('DELETE FROM weekly_preferences WHERE confirmation=?').run(digest(key));
        return 'failed';
    }
    return status(u);
}
function updateFromLink(action,key) {
    if (typeof key!=='string' || !/^[a-f0-9]{64}$/.test(key)) return false;
    if (action==='unsubscribe') return !!db.prepare('DELETE FROM weekly_preferences WHERE cancellation=?').run(key).changes;
    if (action!=='confirm') return false;
    const row = db.prepare('SELECT * FROM weekly_preferences WHERE confirmation=?').get(digest(key));
    const u = row && account.get(row.owner);
    const now = Date.now();
    if (!u || row.requested<=now-day || row.address_hash!==digest(u.email)) return false;
    db.prepare('UPDATE weekly_preferences SET confirmed=?,next_at=?,confirmation=NULL,cancellation=? WHERE owner=?')
        .run(now,now+7*day,token(),u.id);
    return true;
}
let running = false;
async function sendDue() {
    if (running || !mail.configured()) return;
    running = true;
    try {
        const due = db.prepare('SELECT owner FROM weekly_preferences WHERE confirmed IS NOT NULL AND next_at<=? ORDER BY next_at LIMIT 10').all(Date.now());
        for (const {owner} of due) {
            const row = preference.get(owner);
            if (!row?.confirmed || row.next_at>Date.now()) continue;
            const u = account.get(owner);
            if (!u || row.address_hash!==digest(u.email)) {
                db.prepare('DELETE FROM weekly_preferences WHERE owner=?').run(owner);
                continue;
            }
            const stats = totals.get(owner);
            const now = Date.now();
            // Reserve before SMTP so concurrent ticks or a restart cannot duplicate a digest.
            const changed = db.prepare('UPDATE weekly_preferences SET next_at=? WHERE owner=? AND next_at=?')
                .run(now+(stats.chats?7:1)*day,owner,row.next_at).changes;
            if (!changed || !stats.chats) continue;
            const body = 'Your archive holds '+stats.messages.toLocaleString('en-US')+' messages across '+stats.chats+(stats.chats===1?' chat.':' chats.')+' Open a chat and choose Memories to revisit a day from your timeline.';
            const sent = await deliver(u,'Your weekly memories',body,'Open my archive',site+'/app?memories=1','weekly',site+'/weekly.html#unsubscribe/'+row.cancellation).catch(()=>false);
            if (!sent) db.prepare('UPDATE weekly_preferences SET next_at=? WHERE owner=? AND cancellation=?').run(now+day,owner,row.cancellation);
        }
    } finally { running = false; }
}
function markCheckout(id) {
    db.prepare('INSERT OR IGNORE INTO first_checkout(owner,started) VALUES(?,?)').run(id,Date.now());
}
function conversion() {
    const since = Date.now()-30*day;
    return db.prepare(`WITH cohort AS (
        SELECT u.id,
          EXISTS(SELECT 1 FROM chats WHERE user_id=u.id AND ${activeChats}) AS imported,
          EXISTS(SELECT 1 FROM conversations c JOIN conv_messages m ON c.id=m.conversation_id
            WHERE c.user_id=u.id AND m.role='assistant') AS replied,
          EXISTS(SELECT 1 FROM first_checkout WHERE owner=u.id) AS checkout,
          (SELECT plan FROM payments WHERE user_id=u.id AND provider='dodo' AND status='captured'
            AND amount>0 ORDER BY created_at,id LIMIT 1) AS purchased
        FROM users u WHERE u.created_at>=? AND u.id>0 AND u.is_admin=0 AND u.plan!='guest'
    ) SELECT count(*) signups, count(*) FILTER(WHERE imported) imports,
        count(*) FILTER(WHERE replied) ai, count(*) FILTER(WHERE checkout) checkouts,
        count(purchased) paid, count(*) FILTER(WHERE purchased='pro_monthly') monthly,
        count(*) FILTER(WHERE purchased='pro_lifetime') lifetime FROM cohort`).get(since);
}
// Compare actions in the same browser tab. Repeated clicks count only once.
function trialActivity() {
    return db.prepare(`WITH trials AS (
        SELECT visitor_id, session_id,
            min(created_at) FILTER (WHERE event_type IN ('moment_shown','moment_opened','hero_import','hero_demo')) AS first_seen,
            max(created_at) FILTER (WHERE event_type='moment_opened') AS tried,
            max(created_at) FILTER (WHERE event_type='hero_demo') AS demo,
            max(created_at) FILTER (WHERE event_type='hero_import') AS intent,
            max(created_at) FILTER (WHERE event_type='import_opened') AS opened,
            max(created_at) FILTER (WHERE event_type='import_selected') AS selected,
            max(created_at) FILTER (WHERE event_type='import_error') AS errors,
            max(created_at) FILTER (WHERE event_type='import_ready') AS ready
        FROM analytics_events
        WHERE created_at >= ? AND session_id IS NOT NULL
          AND event_type IN ('moment_shown','moment_opened','hero_demo','hero_import',
              'import_opened','import_selected','import_error','import_ready')
        GROUP BY visitor_id, session_id
    ) SELECT count(first_seen) AS seen, count(tried) AS tried, count(demo) AS demo,
        count(intent) AS intent, count(*) FILTER (WHERE opened>=first_seen) AS opened,
        count(*) FILTER (WHERE selected>=first_seen) AS selected,
        count(*) FILTER (WHERE errors>=first_seen) AS errors,
        count(*) FILTER (WHERE ready>=first_seen) AS ready FROM trials`).get(Date.now()-30*day);
}
function wrappedActivity() {
    return db.prepare(`SELECT event_type, count(DISTINCT visitor_id || ':' || session_id) AS sessions
        FROM analytics_events WHERE created_at>=? AND session_id IS NOT NULL
        AND event_type IN ('wrapped_file_selected','wrapped_preview_ready','wrapped_png_saved','wrapped_share_used',
        'wrapped_bulk_signup_prompt','wrapped_bulk_saved','wrapped_import_confirmed','wrapped_plans_click')
        GROUP BY event_type`).all(Date.now()-30*day).reduce((out,row)=>(out[row.event_type]=row.sessions,out),{});
}
function mount(app) {
    const self = (req,res,next)=>{
        const u = !req.user.is_impersonating && !req.user.original_admin_id && account.get(req.user.id);
        if (!u) return res.sendStatus(403);
        res.set('Cache-Control','private, no-store');
        req.weeklyAccount=u;
        next();
    };
    app.get('/api/memory-home',requireUser,self,(req,res)=>{
        const u=req.weeklyAccount;
        const recent=db.prepare(`SELECT folder_name,display_name,message_count FROM chats
            WHERE user_id=? AND ${activeChats} ORDER BY created_at DESC,id DESC LIMIT 5`).all(u.id);
        res.json({...totals.get(u.id),recent,weekly:status(u)});
    });
    app.post('/api/memory-home/weekly',requireUser,self,async(req,res)=>{
        if (!req.is('application/json') || typeof req.body?.enable!=='boolean') return res.sendStatus(400);
        const u=req.weeklyAccount;
        if (!req.body.enable) {
            db.prepare('UPDATE weekly_preferences SET confirmed=NULL,next_at=NULL,confirmation=NULL,cancellation=NULL WHERE owner=?').run(u.id);
            return res.json({weekly:'off'});
        }
        try {
            const weekly=await requestWeekly(u);
            if (weekly==='wait') return res.status(429).json({error:'Wait one minute before requesting another link.'});
            if (weekly==='failed') return res.status(503).json({error:'Email unavailable. Try again later.'});
            res.json({weekly});
        } catch { res.status(503).json({error:'Please try again later.'}); }
    });
    app.post('/api/weekly-link',(req,res)=>{
        const ok=req.is('application/json') && updateFromLink(req.body?.action,req.body?.key);
        res.status(ok?200:400).json({ok:!!ok});
    });
    app.get('/api/admin/analytics/conversion',requireAdmin,(req,res)=>{
        res.set('Cache-Control','private, no-store').json({...conversion(), trial:trialActivity(), wrapped:wrappedActivity()});
    });
    setInterval(()=>sendDue().catch(()=>console.error('Weekly memory job failed')),60000).unref();
}
module.exports = {mount,markCheckout,conversion,requestWeekly,sendDue,updateFromLink,status};
