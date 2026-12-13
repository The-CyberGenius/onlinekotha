const {createInflateRaw,crc32}=require('node:zlib');
const {Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {fail}=require('./driveStorage');
const MiB=1024**2;
function check(test){
    if(!test)throw fail(400,'Invalid or unsupported ZIP. Choose an unencrypted WhatsApp export.');
}
function big(b,p){
    const n=Number(b.readBigUInt64LE(p));
    check(Number.isSafeInteger(n));
    return n;
}
// Read only the directory and selected entries, including offsets beyond 4 GiB.
async function index(size,read){
    const start=Math.max(0,size-65577);
    const tail=await read(start,size-start);
    let p=tail.length-22;
    while(p>=0 && (tail.readUInt32LE(p)!==0x06054b50 || p+22+tail.readUInt16LE(p+20)!==tail.length))p--;
    check(p>=0 && !tail.readUInt32LE(p+4));
    let count=tail.readUInt16LE(p+10),length=tail.readUInt32LE(p+12),offset=tail.readUInt32LE(p+16);
    if(count===65535||length===0xffffffff||offset===0xffffffff){
        check(p>=20 && tail.readUInt32LE(p-20)===0x07064b50);
        const end=await read(big(tail,p-12),56);
        check(end.readUInt32LE(0)===0x06064b50 && !end.readUInt32LE(16) && !end.readUInt32LE(20));
        count=big(end,32);length=big(end,40);offset=big(end,48);
    }
    check(count>0 && count<=100000 && length<=16*MiB && offset+length<=start+p);
    const dir=await read(offset,length);
    const files=new Map();
    let total=0,text,rank=-1;
    for(let n=0,pos=0;n<count;n++){
        check(pos+46<=dir.length && dir.readUInt32LE(pos)===0x02014b50);
        const method=dir.readUInt16LE(pos+10);
        check(!(dir.readUInt16LE(pos+8)&1) && [0,8].includes(method));
        const e={method,crc:dir.readUInt32LE(pos+16),packed:dir.readUInt32LE(pos+20),size:dir.readUInt32LE(pos+24),at:dir.readUInt32LE(pos+42)};
        const extra=pos+46+dir.readUInt16LE(pos+28),end=extra+dir.readUInt16LE(pos+30);
        const path=dir.toString('utf8',pos+46,extra);
        pos=end+dir.readUInt16LE(pos+32);
        check(pos<=dir.length);
        for(let x=extra;x+4<=end;){
            const kind=dir.readUInt16LE(x),next=x+4+dir.readUInt16LE(x+2);
            check(next<=end);
            if(kind===1){
                let cursor=x+4;
                for(const k of ['size','packed','at'])if(e[k]===0xffffffff){
                    check(cursor+8<=next);e[k]=big(dir,cursor);cursor+=8;
                }
                break;
            }
            x=next;
        }
        if(!e.size||path.endsWith('/')||path.startsWith('__MACOSX/'))continue;
        const name=path.split('/').pop();
        check(name.length<=512 && !/[\\\0]/.test(name) && !path.split('/').includes('..'));
        check(e.at+30+e.packed<=offset && (method!==0||e.packed===e.size));
        total+=e.size;
        check(total<=14*1024**3);
        if(/\.txt$/i.test(name)){
            const r=/^_chat\.txt$/i.test(name)?2:/chat/i.test(name)?1:0;
            if(r>rank || (r===rank && e.size>text.size)){text=e;rank=r;}
        }
        if(!files.has(name))files.set(name,e);
    }
    if(!text)throw fail(400,'No WhatsApp chat text was found in the ZIP.');
    if(text.size>24*MiB)throw fail(413,'The chat text inside this ZIP exceeds 24 MB. Export a shorter conversation.');
    return {files,text};
}
async function* contents(e,read,from=0,to=e.size){
    const header=await read(e.at,30);
    check(header.readUInt32LE(0)===0x04034b50 && !(header.readUInt16LE(6)&1) && header.readUInt16LE(8)===e.method);
    const base=e.at+30+header.readUInt16LE(26)+header.readUInt16LE(28);
    async function* chunks(start,end){
        for(let pos=start;pos<end;){
            const buf=await read(base+pos,Math.min(2*MiB,end-pos));
            check(buf.length>0);pos+=buf.length;yield buf;
        }
    }
    if(!e.method && (from!==0||to!==e.size)){yield* chunks(from,to);return;}
    const raw=Readable.from(chunks(0,e.packed),{objectMode:false});
    const src=e.method?createInflateRaw():raw;
    if(e.method)raw.on('error',err=>src.destroy(err)).pipe(src);
    let pos=0,crc=0;
    try{
        for await(const buf of src){
            const next=pos+buf.length;
            check(next<=e.size);
            crc=crc32(buf,crc);
            if(next>from && pos<to)yield buf.subarray(Math.max(0,from-pos),Math.min(to-pos,buf.length));
            pos=next;
            if(pos>=to && to<e.size)return;
        }
        check(pos===e.size && crc===e.crc);
    }finally{raw.destroy();src.destroy();}
}
async function serve(req,res,e,read,name){
    const mime={mp4:'video/mp4',mov:'video/quicktime',m4v:'video/mp4',webm:'video/webm','3gp':'video/3gpp',mkv:'video/x-matroska',
        m4a:'audio/mp4',aac:'audio/aac',mp3:'audio/mpeg',ogg:'audio/ogg',opus:'audio/ogg; codecs=opus',wav:'audio/wav',
        jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',png:'image/png',gif:'image/gif',heic:'image/heic'};
    const ext=name.split('.').pop().toLowerCase();
    const type=Object.hasOwn(mime,ext)?mime[ext]:'application/octet-stream';
    let a=0,b=e.size;
    if(req.headers.range){
        const range=req.range(e.size);
        if(!Array.isArray(range)||range.type!=='bytes'||range.length!==1)return res.status(416).set('Content-Range','bytes */'+e.size).end();
        a=range[0].start;b=range[0].end+1;
        res.status(206).set('Content-Range','bytes '+a+'-'+(b-1)+'/'+e.size);
    }
    if(type==='application/octet-stream')res.attachment(name);
    res.set({'Content-Type':type,'Content-Length':String(b-a),'Cache-Control':'private, no-store','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'});
    if(req.method==='HEAD')return res.end();
    await pipeline(contents(e,read,a,b),res);
}
module.exports={index,contents,serve};
