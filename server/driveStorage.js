// The owner grants drive.file once. No browser, including the admin UI, receives
// a Drive access token, refresh token, or resumable upload URL.
const {randomBytes,createHash,createCipheriv,createDecipheriv}=require('node:crypto');
const {db}=require('./db');
const {encrypt,decrypt}=require('./crypto');
const integ=require('./integrations');
const root='https://www.googleapis.com/drive/v3';
const scope='https://www.googleapis.com/auth/drive.file';
const cookie={httpOnly:true,sameSite:'lax',path:'/api/auth/google/callback',secure:true};
const client=()=>({client_id:integ.get('integ.oauth.google_client_id'),client_secret:integ.get('integ.oauth.google_client_secret')});
db.exec(`CREATE TABLE IF NOT EXISTS drive_owner(id INTEGER PRIMARY KEY CHECK(id=1), config TEXT NOT NULL)`);
const config=()=>{
    const row=db.prepare('SELECT config FROM drive_owner WHERE id=1').get();
    return row && JSON.parse(decrypt(row.config));
};
const fail=(status,message)=>Object.assign(new Error(message),{status,publicMessage:message});
const unavailable=()=>fail(503,'Archive storage is temporarily unavailable. Please try again.');
const owner=req=>req.user?.is_admin && !req.user.is_impersonating && !req.user.original_admin_id;
const fetchGoogle=(url,options={})=>fetch(url,{...options,redirect:'manual',signal:AbortSignal.timeout(100000)});
async function tokens(params){
    const res=await fetchGoogle('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...client(),...params})});
    if(!res.ok)throw unavailable();
    return res.json();
}
let cached,refreshing;
async function access(){
    if(cached?.until>Date.now())return cached.value;
    if(!refreshing) refreshing=(async()=>{
        const cfg=config();
        if(!cfg) throw unavailable();
        const t=await tokens({grant_type:'refresh_token',refresh_token:cfg.refresh});
        cached={value:t.access_token,until:Date.now()+(t.expires_in-90)*1000};
        return cached.value;
    })().finally(()=>{refreshing=null;});
    return refreshing;
}
async function call(url,opts={},bearer){
    const parsed=new URL(url);
    if(parsed.origin!=='https://www.googleapis.com') throw unavailable();
    const res=await fetchGoogle(url,{...opts,headers:{...opts.headers,Authorization:'Bearer '+(bearer||await access())}});
    if(res.status===401) cached=null;
    return res;
}
async function json(url,opts,token){
    const res=await call(url,opts,token);
    if(!res.ok)throw unavailable();
    return res.json();
}
function connect(req,res,redirect){
    if(!owner(req)||!req.is('application/x-www-form-urlencoded')||req.body?.consent!=='connect')return res.sendStatus(403);
    const state='drive_'+randomBytes(24).toString('hex');
    const verifier=randomBytes(48).toString('base64url');
    const q=new URLSearchParams({client_id:client().client_id,redirect_uri:redirect,response_type:'code',
        scope,access_type:'offline',prompt:'select_account consent',state,code_challenge_method:'S256',
        code_challenge:createHash('sha256').update(verifier).digest('base64url')});
    res.cookie('ok_drive',encrypt(JSON.stringify({state,verifier,id:req.user.id,redirect,expires:Date.now()+600000})),{...cookie,maxAge:600000});
    res.redirect('https://accounts.google.com/o/oauth2/v2/auth?'+q);
}
async function callback(req,res){
    const done=result=>res.redirect('/admin.html?drive='+result+'#integrations');
    res.clearCookie('ok_drive',cookie);
    try{
        const pending=JSON.parse(decrypt(req.cookies?.ok_drive));
        if(!owner(req)||pending?.id!==req.user.id||pending.expires<Date.now()||pending.state!==req.query.state||!req.query.code)return done('retry');
        const t=await tokens({grant_type:'authorization_code',code:req.query.code,code_verifier:pending.verifier,redirect_uri:pending.redirect});
        if(!t.refresh_token||!t.scope?.split(' ').includes(scope))return done('retry');
        const about=await json(root+'/about?fields=user(emailAddress,permissionId),storageQuota',{},t.access_token);
        const old=config();
        if(!about.user?.permissionId || (old && old.owner!==about.user.permissionId))return done('wrong-account');
        let folder=old?.folder;
        if(!folder){
            const made=await json(root+'/files?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({name:'OnlineKotha · Encrypted archives',mimeType:'application/vnd.google-apps.folder'})},t.access_token);
            folder=made.id;
        }
        if(!folder)throw unavailable();
        db.prepare('INSERT OR REPLACE INTO drive_owner(id,config) VALUES(1,?)').run(encrypt(JSON.stringify({
            owner:about.user.permissionId,email:about.user.emailAddress,folder,refresh:t.refresh_token
        })));
        cached=null;
        done('connected');
    }catch{done('check-drive-api');}
}
async function create(size){
    const cfg=config();
    if(!cfg)throw unavailable();
    const {storageQuota:q}=await json(root+'/about?fields=storageQuota');
    if(q.limit && Number(q.limit)-Number(q.usage)<size+64*1024**2) throw fail(507,'Archive storage is full. Try again later.');
    const {ids:[id]}=await json(root+'/files/generateIds?count=1&space=drive');
    const res=await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size',{
        method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(size)},
        body:JSON.stringify({id,name:randomBytes(18).toString('hex')+'.okenc',parents:[cfg.folder],mimeType:'application/octet-stream'})});
    const url=res.headers.get('location');
    if(!res.ok||!url||new URL(url).origin!=='https://www.googleapis.com')throw unavailable();
    return {id,url};
}
async function put(row,offset,body){
    const total=wireSize(row.size);
    const range=body?'bytes '+offset+'-'+(offset+body.length-1)+'/'+total:'bytes */'+total;
    const res=await call(decrypt(row.session),{method:'PUT',headers:{'Content-Range':range,'Content-Type':'application/octet-stream'},body:body||Buffer.alloc(0)});
    if(res.status===308){
        const end=res.headers.get('range')?.match(/^bytes=0-(\d+)$/i);
        await res.body?.cancel();
        return end?Number(end[1])+1:0;
    }
    if(res.status===404||res.status===410){
        const file=await call(root+'/files/'+row.remote+'?fields=size');
        if(file.ok && Number((await file.json()).size)===total)return total;
        if(file.status===404)throw fail(410,'Upload expired. Select the ZIP again.');
        throw unavailable();
    }
    if(!res.ok || (await res.json()).id!==row.remote)throw unavailable();
    return total;
}
async function trash(id){
    const res=await call(root+'/files/'+id+'?fields=id',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});
    if(!res.ok && res.status!==404)throw unavailable();
}
// Keep full frames aligned with Drive's 256 KiB resumable upload granularity.
// The last frame can be short. Each frame has its own nonce and authentication tag.
const frame=256*1024,plain=frame-28,part=plain*32;
const wireSize=size=>size+28*Math.ceil(size/plain);
function seal(key,index,buf){
    const output=Buffer.allocUnsafe(wireSize(buf.length));
    for(let pos=0,out=0;pos<buf.length;pos+=plain,out+=frame){
        // Identical authenticated blocks must be reproducible after a partial HTTP 308.
        const iv=require('node:crypto').createHmac('sha256',key).update('iv:'+index+':').update(buf.subarray(pos,pos+plain)).digest().subarray(0,12);
        const cipher=createCipheriv('aes-256-gcm',key,iv);
        cipher.setAAD(Buffer.from(String(index++)));
        iv.copy(output,out);
        cipher.update(buf.subarray(pos,pos+plain)).copy(output,out+28);
        cipher.final();
        cipher.getAuthTag().copy(output,out+12);
    }
    return output;
}
function unseal(key,index,buf){
    const blocks=[];
    for(let p=0;p<buf.length;p+=frame){
        const d=createDecipheriv('aes-256-gcm',key,buf.subarray(p,p+12));
        d.setAAD(Buffer.from(String(index++)));
        d.setAuthTag(buf.subarray(p+12,p+28));
        blocks.push(d.update(buf.subarray(p+28,p+frame)),d.final());
    }
    return Buffer.concat(blocks);
}
function reader(row){
    const key=Buffer.from(decrypt(row.secret),'hex');
    let cache;
    return async (start,len)=>{
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(len)||len<0||len>16*1024**2||start<0||start+len>row.size)throw fail(400,'Invalid archive offsets.');
        if(!len)return Buffer.alloc(0);
        if(cache && start>=cache.start && start+len<=cache.end)return cache.data.subarray(start-cache.start,start-cache.start+len);
        const i=Math.floor(start/plain),end=Math.min(wireSize(row.size),Math.ceil((start+len)/plain)*frame);
        const res=await call(root+'/files/'+row.remote+'?alt=media',{headers:{Range:'bytes='+i*frame+'-'+(end-1)}});
        if(res.status!==206||Number(res.headers.get('content-length'))!==end-i*frame){await res.body?.cancel();throw unavailable();}
        const data=unseal(key,i,Buffer.from(await res.arrayBuffer()));
        cache={start:i*plain,end:i*plain+data.length,data};
        return data.subarray(start-cache.start,start-cache.start+len);
    };
}
module.exports={connect,callback,config,create,put,trash,reader,seal,unseal,part,plain,wireSize,fail,owner};
