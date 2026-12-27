// Archive tools work only with the chat already loaded in this tab.
(() => {
    const byId = id => document.getElementById(id);
    const dialog = byId('memory-dialog');
    const content = byId('memory-content');
    const status = byId('memory-status');
    const form = byId('memory-ask');
    const input = form.querySelector('input');
    const chat = () => window.kothaGetCurrentChat?.();
    const rows = () => window.kothaGetAllMessages?.();
    const event = name => window.trackKothaEvent?.(name);
    const cache = new WeakMap();
    const user = () => window.__USER__?.id > 0 && !window.__USER__.is_impersonating;
    const available = () => chat() && chat() === window.kothaLoadedChat && rows()?.length &&
        !['__global__','kotha_assistant'].includes(chat()) && window.kothaGetMyName?.();
    const sample = () => rows() === window.__SAMPLE_CHAT_DATA__?.messages || chat() === window.__SAMPLE_CHAT_DATA__?.name;
    const key = () => 'ok:position:' + JSON.stringify([window.__USER__?.id || 'guest',chat(),rows().length,rows()[0]?.date]);
    const pause = () => new Promise(resolve => setTimeout(resolve,0));
    let source, name, generation = 0, saveTimer;
    const current = n => n === generation && dialog.open && chat() === name && source === rows();
    const el = (tag,text,cls='') => {
        const node = document.createElement(tag);
        node.className = cls;
        node.textContent = text;
        return node;
    };
    function action(label,fn,cls='') {
        const btn = el('button',label,cls);
        btn.type = 'button';
        btn.onclick = fn;
        return btn;
    }
    function go(m) {
        if (chat() !== name || source !== rows()) return dialog.close();
        dialog.close();
        window.jumpToMsg(m.id);
        event('memory_revisited');
    }
    function result(m) {
        const btn = action('',()=>go(m),'memory-result');
        btn.append(el('small',[m.date,m.time,m.sender].filter(Boolean).join(' · ')),
            el('span',String(m.text || m.attachment || 'Media').slice(0,190)));
        return btn;
    }
    const area = byId('chat-scroll-area');
    let interacted;
    for (const type of ['wheel','pointerdown','touchstart','keydown']) {
        area.addEventListener(type,()=>{interacted=chat();},{passive:true});
    }
    area.addEventListener('scroll',()=>{
        clearTimeout(saveTimer);
        if (!available() || interacted!==chat() || dialog.open) return;
        const active = rows();
        saveTimer = setTimeout(()=>{
            if (!available() || active !== rows() || dialog.open || !area.clientHeight) return;
            const box = area.getBoundingClientRect();
            const target = document.elementFromPoint(box.left+box.width/2, box.top+box.height*.45)?.closest('[id^="msg-"]');
            if (target && area.contains(target)) {
                try { localStorage.setItem(key(),target.id.slice(4)); } catch {}
            }
        },350);
    },{passive:true});

    function start(tab) {
        generation++;
        content.replaceChildren();
        status.textContent = '';
        dialog.querySelectorAll('[data-memory-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.memoryTab===tab)));
        form.hidden = tab !== 'find';
        content.scrollTop = 0;
        return generation;
    }
    async function timeline() {
        const n = start('timeline');
        const list = source;
        let saved;
        try { saved = localStorage.getItem(key()); } catch {}
        status.textContent = 'Finding your moments…';
        let groups = cache.get(list);
        if (!groups) {
            groups = new Map();
            for (let i=0;i<list.length;i++) {
                if (i && i%4000===0) { await pause(); if (!current(n)) return; }
                const m = list[i];
                if (!m.sender || m.type==='system' || !/^\d{4}-(0[1-9]|1[0-2])-\d\d/.test(m.date)) continue;
                const month = m.date.slice(0,7);
                if (!groups.has(month)) groups.set(month,{first:m,count:0});
                groups.get(month).count++;
            }
            cache.set(list,groups);
        }
        if (!current(n)) return;
        status.textContent = list.length.toLocaleString()+' messages · '+groups.size+' months';
        const resume = saved != null && list.find(m=>String(m.id)===saved);
        if (resume) content.append(action('Continue reading · '+resume.date,()=>go(resume),'memory-primary'));
        const now = new Date();
        const day = String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
        const past = list.find(m=>m.sender && m.date?.slice(5)===day && Number(m.date.slice(0,4))<now.getFullYear());
        const pick = past || list[(Math.floor(Date.now()/86400000)*997)%list.length];
        content.append(el('h3',past?'On this day':'A memory for today'),result(pick));
        if (groups.size) content.append(el('h3','Jump to a month'));
        for (const [month,g] of [...groups].sort(([a],[b])=>b.localeCompare(a))) {
            const label = new Date(month+'-01T12:00:00').toLocaleDateString('en',{month:'long',year:'numeric'});
            const line = el('div','','memory-month');
            const open = action(label,()=>go(g.first));
            open.append(el('small', g.count === 1 ? '1 message' : g.count.toLocaleString() + ' messages'));
            line.append(open);
            if (g.count>=5) line.append(action('Wrapped ↗',()=>{
                if (!current(n)) return;
                dialog.close();
                event('monthly_wrapped');
                window.kothaMonthlyWrapped(month);
            },'memory-tag'));
            content.append(line);
        }
    }
    const normalize = text => String(text||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
    async function search(query) {
        const n = start('find');
        const list = source;
        const words = normalize(query).split(/ +/);
        if (words.includes('first') || words.includes('last')) words.splice(0,words.length,...words.filter(w=>w!=='message'));
        const terms = words.filter(w=>w && !/^(when|what|where|who|did|was|we|our|the|a|an|i|in|my|of|about|for|first|last|mention|mentioned|talk|talked|say|said|kab|tha|thi|humne|pehli|baar)$/.test(w));
        const first = words.includes('first') || words.includes('pehli');
        if (!terms.length && !first && !words.includes('last')) {
            status.textContent='Try a topic, name or year. Search stays on this device.';
            for (const q of ['Our first message','When did we mention birthday?','Last message']) content.append(action(q,()=>{input.value=q;search(q)},'memory-tag'));
            return;
        }
        status.textContent='Searching this chat…';
        let count=0;
        for (let i=0;i<list.length;i++) {
            if (i && i%1500===0) { await pause(); if (!current(n)) return; }
            const m=list[first?i:list.length-1-i];
            if (!m.sender || m.type==='system') continue;
            const text=normalize([m.text,m.sender,m.date,m.attachment].join(' '));
            if (!terms.every(t=>text.includes(t))) continue;
            content.append(result(m));
            if (++count>=30 || first || words.includes('last')) break;
        }
        status.textContent=count ? (first?'Earliest match':count===1?'Matching message':'Latest '+count+' matches') : 'No match. Try fewer words or a different spelling.';
        event('memory_search');
    }
    async function notes(data) {
        const r=await fetch('/api/user/journal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat:name,...data})});
        const json=await r.json().catch(()=>({}));
        if (!r.ok) throw new Error(json.error || 'Could not access notes. Please retry.');
        return json;
    }
    async function journal() {
        const n=start('journal');
        const writable=user() && !sample();
        const starred=window.kothaSavedMoments();
        let saved=[];
        if (writable) {
            try { saved=await notes({}); }
            catch(e){ if(current(n)) status.textContent=e.message; return; }
        }
        if (!current(n)) return;
        const map=new Map(saved.map(x=>[String(x.id),x.note]));
        const items=source.filter(m=>starred.has(String(m.id)) || map.has(String(m.id))).reverse();
        status.textContent=items.length ? (writable?'Notes are saved to your account.':'Sign in and import your own chat to add notes.') : 'Tap the star on a message to save it here.';
        let offset=0;
        function more() {
            for (const m of items.slice(offset,offset+20)) {
                content.append(result(m));
                if (!writable) continue;
                const box=el('textarea','');
                box.value=map.get(String(m.id)) || '';
                box.placeholder='What do you want to remember?';
                box.setAttribute('aria-label','Note for '+m.date);
                box.maxLength=500;
                const btn=action('Save note',async()=>{
                    if(!current(n)) return;
                    btn.disabled=true;
                    const note=box.value.trim();
                    try {
                        await notes({id:Number(m.id),note});
                        if(current(n)) status.textContent=note?'Note saved.':'Note removed.';
                    } catch(e){if(current(n)) status.textContent=e.message;}
                    finally {btn.disabled=false;}
                },'memory-tag');
                content.append(box,btn);
            }
            offset+=20;
            if(offset<items.length) content.append(action('Show more',e=>{e.currentTarget.remove();more()},'memory-primary'));
        }
        more();
    }
    function open(){
        if(!available()) return window.kothaToast?.('Open an imported chat or the sample chat first.');
        name=chat();source=rows();
        byId('memory-title').textContent=window.kothaGetOtherPersonName?.() || 'Memories';
        dialog.showModal();
        timeline();
        event('memories_opened');
    }
    dialog.addEventListener('close',()=>{generation++;source=null;name=null;input.value='';content.replaceChildren();});
    document.querySelectorAll('[data-open-memories]').forEach(b=>b.onclick=open);
    dialog.querySelectorAll('[data-memory-tab]').forEach(b=>b.onclick=()=>{
        if(b.dataset.memoryTab==='timeline') timeline();
        else if(b.dataset.memoryTab==='journal') journal();
        else { search(input.value);input.focus(); }
    });
    form.onsubmit=e=>{e.preventDefault();search(input.value);};
    const invite=byId('invite-friend');
    Promise.resolve(window.__AUTH_READY__).then(()=>{invite.hidden=!user() || window.hasKothaPro?.();});
    invite.onclick=async()=>{
        const info=byId('invite-info');
        try {
            const r=await fetch('/api/user/invite',{method:'POST'});
            const data=await r.json();
            if(!r.ok) throw new Error(data.error || 'Please try again.');
            const url=location.origin+'/invite/'+data.code;
            info.textContent=data.earned+' of '+data.max+' replies earned. Share this link with a new user who verifies their email and imports within 7 days.';
            const link=el('input','');
            link.value=url;link.readOnly=true;link.setAttribute('aria-label','Your invitation link');
            info.append(link);
            link.onclick=()=>link.select();
            try {await navigator.clipboard.writeText(url);invite.textContent='Invite link copied';} catch { link.select(); }
            event('invite_link_created');
        } catch(e){info.textContent=e.message;}
    };
})();
