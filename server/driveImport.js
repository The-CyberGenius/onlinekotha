const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const express=require('express');
const {pipeline}=require('node:stream/promises');
const {db}=require('./db');
const {encrypt,decrypt}=require('./crypto');
const drive=require('./driveStorage');
const zip=require('./driveZip');
const uploads=require('./upload');
const {part,wireSize,fail}=drive;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const GiB=1024**3,active=new Set();
db.exec(`
CREATE TABLE IF NOT EXISTS drive_imports (
 id TEXT PRIMARY KEY,owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 fingerprint TEXT NOT NULL,size INTEGER NOT NULL,secret TEXT NOT NULL,remote TEXT NOT NULL,
 session TEXT,updated INTEGER NOT NULL,received INTEGER NOT NULL DEFAULT 0,
 chat INTEGER UNIQUE REFERENCES chats(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS drive_pending ON drive_imports(owner) WHERE chat IS NULL;
CREATE TABLE IF NOT EXISTS drive_parts (
 upload TEXT REFERENCES drive_imports(id) ON DELETE CASCADE, idx INTEGER, digest TEXT NOT NULL,
 PRIMARY KEY(upload,idx)
);
CREATE TABLE IF NOT EXISTS drive_items (
 chat INTEGER REFERENCES chats(id) ON DELETE CASCADE, name TEXT, entry TEXT NOT NULL,
 PRIMARY KEY(chat,name)
);
CREATE TABLE IF NOT EXISTS drive_trash (remote TEXT PRIMARY KEY);
CREATE TRIGGER IF NOT EXISTS discard_drive_archive AFTER DELETE ON drive_imports
 BEGIN INSERT OR IGNORE INTO drive_trash VALUES(OLD.remote); END;
`);
const pending=db.prepare('SELECT * FROM drive_imports WHERE owner=? AND chat IS NULL');
const remove=db.prepare('DELETE FROM drive_imports WHERE id=? AND chat IS NULL');
let cleaning=false;
async function cleanup(){
    if(cleaning)return;
    cleaning=true;
    try{
        for(const row of db.prepare('SELECT id,owner FROM drive_imports WHERE chat IS NULL AND updated<?').all(Date.now()-48*3600000))
            if(!active.has(row.owner))remove.run(row.id);
        for(const {remote} of db.prepare('SELECT remote FROM drive_trash LIMIT 8').all()){
            await drive.trash(remote);
            db.prepare('DELETE FROM drive_trash WHERE remote=?').run(remote);
        }
    }finally{cleaning=false;}
}
setInterval(()=>cleanup().catch(()=>{}),600000).unref();
const valid=req=>req.user?.id>0 && req.user.plan!=='guest' && !req.user.is_impersonating && !req.user.original_admin_id;
const route=fn=>async(req,res)=>{
    if(!valid(req))return res.status(401).json({requireAuth:true,error:'Sign in to import a large archive with media.'});
    const owner=req.user.id;
    if(active.has(owner)||active.size>=3)return res.status(429).json({error:'Another upload is in progress. Retry shortly.'});
    active.add(owner);
    try{await fn(req,res,owner);}
    catch(err){
        if(!res.headersSent)res.status(err.publicMessage?err.status:503).json({error:err.publicMessage||'Import paused. Select the same ZIP again to resume.'});
    }finally{active.delete(owner);}
};
function identify(req,owner){
    const row=pending.get(owner);
    if(!row || row.id!==req.params.id)throw fail(410,'This upload has expired. Select your ZIP again.');
    return row;
}
function quota(req,res){
    const q=uploads.checkUploadQuota(req,res);
    if(!q.allowed)res.status(q.status).json(q.body);
    return q.allowed;
}
function mount(router){
    router.post('/storage',async(req,res)=>{
        const size=Number(req.body?.size);
        const hasMedia=Boolean(req.body?.hasMedia);
        if(!Number.isSafeInteger(size)||size<=0||size>7*GiB)return res.status(413).json({error:'Choose one ZIP up to 7 GB.'});
        let low=false;
        try{await uploads.checkSpace(3*size);}catch{low=true;}
        const isSignedIn=valid(req);
        const driveReady=Boolean(drive.config());
        const hasPending=Boolean(isSignedIn&&pending.get(req.user.id)?.size===size);
        const mustUseCloud=size>2*GiB||low||hasPending;
        const preferCloud=isSignedIn&&driveReady&&(hasMedia||size>25*1024*1024);
        if(!mustUseCloud&&!preferCloud)return res.json({cloud:false});
        if(!isSignedIn)return res.status(401).json({requireAuth:true,error:'Sign in to import this ZIP with media.'});
        if(!driveReady){
            if(!mustUseCloud)return res.json({cloud:false});
            return res.status(503).json({error:'Large archive storage is not connected yet. Try a smaller export.'});
        }
        if(!quota(req,res))return;
        res.json({cloud:true,part});
    });
    router.post('/drive/start',route(async(req,res,owner)=>{
        const {size,fingerprint}=req.body;
        if(!Number.isSafeInteger(size)||size<22||size>7*GiB||!/^[a-f0-9]{64}$/.test(fingerprint))throw fail(400,'Invalid ZIP details.');
        if(!quota(req,res))return;
        let row=pending.get(owner);
        if(row && (row.size!==size||row.fingerprint!==fingerprint)){
            remove.run(row.id);row=null;
        }
        if(!row){
            const remote=await drive.create(wireSize(size));
            db.prepare('INSERT INTO drive_imports(id,owner,fingerprint,size,secret,remote,session,updated) VALUES(?,?,?,?,?,?,?,?)')
                .run(crypto.randomUUID(),owner,fingerprint,size,encrypt(crypto.randomBytes(32).toString('hex')),remote.id,encrypt(remote.url),Date.now());
            row=pending.get(owner);
        }
        const hashes=db.prepare('SELECT digest FROM drive_parts WHERE upload=? ORDER BY idx').all(row.id).map(x=>x.digest);
        res.json({id:row.id,received:row.received,hashes});
    }));
    const raw=express.raw({type:'application/octet-stream',limit:part});
    router.put('/drive/:id/:idx',route(async(req,res,owner)=>{
        const row=identify(req,owner),idx=Number(req.params.idx);
        if(!req.is('application/octet-stream')||req.headers['content-encoding']||!Number.isInteger(idx)||idx<0||idx*part>=row.size)
            throw fail(400,'Invalid upload block.');
        if(idx*part<row.received)return res.json({received:row.received});
        if(idx*part!==row.received)throw fail(409,'Select the same file to resume.');
        await new Promise((resolve,reject)=>raw(req,res,e=>e?reject(e):resolve()));
        const data=req.body;
        if(!Buffer.isBuffer(data)||data.length!==Math.min(part,row.size-row.received))throw fail(400,'Incomplete file block.');
        const digest=hash(data);
        const old=db.prepare('SELECT digest FROM drive_parts WHERE upload=? AND idx=?').get(row.id,idx);
        if(old && old.digest!==digest)throw fail(409,'File changed. Select the original ZIP.');
        const start=wireSize(row.received),end=wireSize(row.received+data.length);
        let offset=start;
        try{
            if(old)offset=await drive.put(row,0,null);
            else db.prepare('INSERT INTO drive_parts VALUES(?,?,?)').run(row.id,idx,digest);
            if(offset<start||offset>end)throw fail(409,'Upload changed. Start a new import.');
            if(offset<end){
                const block=drive.seal(Buffer.from(decrypt(row.secret),'hex'),idx*32,data);
                offset=await drive.put(row,offset,block.subarray(offset-start));
            }
            if(offset!==end)throw fail(503,'Retry this block.');
        }catch(e){if(e.status===410)remove.run(row.id);throw e;}
        const received=row.received+data.length;
        db.prepare('UPDATE drive_imports SET received=?,updated=? WHERE id=?').run(received,Date.now(),row.id);
        res.json({received});
    }));
    router.post('/drive/:id/finish',route(async(req,res,owner)=>{
        const row=identify(req,owner);
        if(row.received!==row.size)throw fail(400,'Upload incomplete.');
        const release=await uploads.reserveImport('u'+owner);
        let dir;
        try{
            if(!quota(req,res))return;
            const read=drive.reader(row);
            const {files,text}=await zip.index(row.size,read);
            try{await uploads.checkSpace(text.size+files.size*512);}catch{throw fail(507,'Not enough space for the chat index. Retry later.');}
            dir=await fs.promises.mkdtemp(path.join(uploads.TMP_DIR,'cloud-'));
            await pipeline(zip.contents(text,read),fs.createWriteStream(path.join(dir,'_chat.txt'),{flags:'wx'}));
            const parts=db.prepare('SELECT digest FROM drive_parts WHERE upload=? ORDER BY idx').all(row.id);
            req.importDigest=hash('drive-v1:'+parts.map(p=>p.digest).join(''));
            req.attachArchive=chat=>{
                const insert=db.prepare('INSERT INTO drive_items VALUES(?,?,?)');
                for(const [name,entry] of files)if(entry!==text)insert.run(chat,hash(name),JSON.stringify(entry));
                const update=db.prepare('UPDATE drive_imports SET session=NULL,chat=? WHERE id=? AND owner=? AND chat IS NULL').run(chat,row.id,owner);
                if(!update.changes)throw fail(409,'Upload expired.');
                db.prepare('DELETE FROM drive_parts WHERE upload=?').run(row.id);
            };
            const originalName=path.basename(String(req.body.name||'chat.zip')).slice(0,140);
            await uploads.finalizeChatImport({sessionDir:dir,fileName:'_chat.txt',originalName,ownerId:owner,req,res});
            if(res.headersSent)remove.run(row.id);
        }catch(err){
            if(err.status===400||err.status===413||err.code==='Z_DATA_ERROR')remove.run(row.id);
            if(err.code==='Z_DATA_ERROR')throw fail(400,'The ZIP is corrupted.');
            throw err;
        }finally{
            release();
            if(dir)await fs.promises.rm(dir,{recursive:true,force:true});
        }
    }));
}
let streams=0;
async function media(req,res,owner,rel){
    const [folder,name,...rest]=rel.split('/');
    if(!valid(req)||owner!==req.user.id||!name||rest.length)return false;
    const row=db.prepare(`SELECT d.*,i.entry FROM chats c JOIN drive_imports d ON d.chat=c.id AND c.user_id=d.owner
        JOIN drive_items i ON i.chat=c.id WHERE c.user_id=? AND c.folder_name=? AND c.deleted_by_user=0 AND i.name=?`).get(owner,folder,hash(name));
    if(!row)return false;
    if(streams>=6){res.set('Retry-After','3').sendStatus(503);return true;}
    streams++;
    try{await zip.serve(req,res,JSON.parse(row.entry),drive.reader(row),name);}
    catch{if(!res.headersSent)res.sendStatus(503);else res.destroy();}
    finally{streams--;}
    return true;
}
module.exports={mount,media,cleanup};
