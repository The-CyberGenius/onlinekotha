 // Run from the repository root with node scripts/test-retention.cjs. Uses SQLite in memory and a fake outbox.
const fs=require('fs'),assert=require('node:assert/strict'),req=require('module').createRequire(process.cwd()+'/server/retention.js')
const db=new (req('better-sqlite3'))(':memory:')
let now=Date.now(),day=86400000;Date.now=()=>now
db.exec(`
CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT,plan TEXT,is_admin INTEGER,created_at INTEGER,is_suspended INTEGER);
CREATE TABLE chats(id INTEGER PRIMARY KEY,user_id INTEGER,display_name TEXT,folder_name TEXT,message_count INTEGER,created_at INTEGER,deleted_by_user INTEGER);
CREATE TABLE memory_journal(chat_id INTEGER);
CREATE TABLE conversations(id INTEGER PRIMARY KEY,user_id INTEGER);
CREATE TABLE conv_messages(conversation_id INTEGER,role TEXT);
CREATE TABLE payments(id INTEGER PRIMARY KEY,user_id INTEGER,provider TEXT,status TEXT,amount INTEGER,plan TEXT,created_at INTEGER);
INSERT INTO users VALUES(1,'a@example.test','paid',0,${now},0),(2,'b@example.test','free',0,${now},0),(3,'admin@example.test','paid',1,${now},0),(4,'test@example.test','free',0,1,0);
INSERT INTO chats VALUES(1,1,'PrivateName','private-folder',321,10,0),(2,1,'XXX','secret',20,11,1),(3,2,'Assistant','kotha_assistant',12,0,0);
INSERT INTO memory_journal VALUES(1),(2);
INSERT INTO conversations VALUES(1,1);
INSERT INTO conv_messages VALUES(1,'assistant');
INSERT INTO payments VALUES(1,1,'dodo','captured',600,'pro_monthly',1),(2,1,'dodo','captured',4900,'pro_lifetime',2),(3,2,'dodo','failed',4900,'pro_lifetime',3),(4,2,'manual','captured',600,'pro_monthly',5);`)
const sent=[],routes={},mod={}
const mocks={'./db':{db},'./auth':{requireAdmin:'admin',requireUser:'self'},'./email':{configured:()=>true,sendMail:async m=>{sent.push(m);return {ok:true,mode:'smtp'}}}}
new Function('require','module',fs.readFileSync('server/retention.js','utf8'))(n=>mocks[n]||req(n),mod)
const api=mod.exports
const add=(name,...f)=>{routes[name]=f}
api.mount({get:add,post:add})
assert.equal(routes['/api/admin/analytics/conversion'][0],'admin')
assert.equal(routes['/api/memory-home'][0],'self')
api.markCheckout(1);api.markCheckout(1)
assert.deepEqual(api.conversion(),{signups:2,imports:1,ai:1,checkouts:1,paid:1,monthly:1,lifetime:0})
const user=id=>db.prepare('SELECT * FROM users WHERE id=?').get(id)
function home(id){let data;routes['/api/memory-home'].at(-1)({weeklyAccount:user(id)},{json:d=>data=d});return data}
assert.equal(home(1).messages,321);assert.equal(home(1).notes,1);assert.equal(home(2).chats,0)
const key=()=>sent.at(-1).text.match(/#\w+\/([a-f0-9]+)/)[1]
;(async()=>{
await api.sendDue();assert.equal(sent.length,0)
await api.requestWeekly(user(1));let k=key()
assert.equal(api.status(user(1)),'pending')
await api.sendDue();assert.equal(sent.length,1)
assert(api.updateFromLink('confirm',k));assert(!api.updateFromLink('confirm',k))
await api.requestWeekly(user(2));assert(api.updateFromLink('confirm',key()))
await api.requestWeekly(user(4));const expired=key()
now+=7*day-1;await api.sendDue();assert.equal(sent.length,3)
assert(!api.updateFromLink('confirm',expired))
now++;await Promise.all([api.sendDue(),api.sendDue()]);assert.equal(sent.length,4)
assert(sent[3].text.includes('321'));assert(!/PrivateName|private-folder|secret/.test(sent[3].html))
assert(api.updateFromLink('unsubscribe',key()));assert.equal(api.status(user(1)),'off')
now+=8*day;await api.sendDue();assert.equal(sent.length,4)
console.log('PASS consent, expiry, scope, totals, admin-only report, purchase deduplication, overlap guard, empty archives, unsubscribe')
})()
