(() => {
    const id = name => document.getElementById(name);
    const panel = id('archive-panel'), view = id('archive-view'), entry = id('archive-home');
    const initial = new URL(location.href);
    const member = () => window.__USER__?.id > 0 && !window.__USER__.is_impersonating;
    const marker = () => 'ok:tour:1:' + (window.__USER__?.id || 'guest');
    const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
    const event = name => window.trackKothaEvent?.(name);
    let generation = 0;
    function node(tag,text='',cls='') {
        const el=document.createElement(tag);
        el.textContent=text; el.className=cls;
        return el;
    }
    function btn(text,fn,cls='') {
        const el=node('button',text,cls);
        el.type='button'; el.onclick=fn;
        return el;
    }
    function leave(fn) { panel.close(); fn(); }
    function page(title,subtitle) {
        generation++;
        const head=node('h2',title);
        head.id='archive-title'; head.tabIndex=-1;
        view.replaceChildren(head,node('p',subtitle));
        if (!panel.open) panel.showModal();
        panel.scrollTop=0;
        head.focus({preventScroll:true});
    }
    function upload() { leave(()=>window.openUploadModal()); }
    function demo() { leave(()=>window.openSampleChat()); }
    function tour(step=1) {
        if (step===1) {
            try { localStorage.setItem(marker(),'1'); } catch {}
            event('walkthrough_started');
            page('Find a moment','1 of 3 · Try a search in Sarah and Alex’s sample chat. No upload needed.');
            const matches=node('div','','ah-card');
            matches.setAttribute('aria-live','polite');
            const input=node('input');
            input.type='search'; input.placeholder='Try “concert” or “project”';
            input.setAttribute('aria-label','Search the sample chat');
            const next=btn('Next · Explore the timeline',()=>tour(2));
            function search() {
                const term=input.value.toLowerCase().trim();
                const hit=term && window.__SAMPLE_CHAT_DATA__?.messages.find(m=>m.text?.toLowerCase().includes(term));
                if (hit) matches.replaceChildren(node('small',hit.sender+' · '+hit.date),node('strong',hit.text));
                else matches.textContent=term?'No matches. Try “concert”.':'Pick a word or type your own.';
            }
            const chips=node('div','','ah-row');
            for (const word of ['concert','project']) chips.append(btn(word,()=>{input.value=word;search();},'ah-light'));
            input.oninput=search;
            search();
            view.append(input,chips,matches,next);
        } else if (step===2) {
            page('Jump back in time','2 of 3 · Pick a month to see its first message. In your chats, open Memories to explore the full timeline.');
            const months=new Map();
            for (const m of window.__SAMPLE_CHAT_DATA__?.messages || []) {
                const key=m.date.slice(0,7);
                if (!months.has(key)) months.set(key,m);
            }
            const preview=node('div','','ah-card'), row=node('div','','ah-row');
            preview.setAttribute('aria-live','polite');
            for (const [key,m] of [...months].slice(0,3)) {
                const label=new Date(key+'-01T12:00:00').toLocaleString('en',{month:'short'});
                const b=btn(label,()=>{
                    for (const item of row.children) item.setAttribute('aria-pressed',String(item===b));
                    preview.replaceChildren(node('small',m.sender+' · '+m.date),node('strong',m.text));
                },'ah-light');
                row.append(b);
            }
            row.firstChild?.click();
            view.append(row,preview,btn('Next · Choose a chat',()=>tour(3)));
        } else {
            page('Make it yours','3 of 3 · In WhatsApp, open a chat and choose Export chat. Import the TXT or ZIP here. You can also explore the sample first.');
            view.append(btn('Import a chat',upload),btn('Explore Sarah & Alex',demo,'ah-light'),btn('Go to my memories',home,'ah-light'));
            event('walkthrough_completed');
        }
        const row=node('div','','ah-row');
        if (step>1) row.append(btn('Back',()=>tour(step-1),'ah-link'));
        row.append(btn(step===3?'Done':'Skip tour',()=>panel.close(),'ah-link'));
        view.append(row);
    }
    function openChat(folder) {
        const item=[...document.querySelectorAll('.chat-item[data-chat]')].find(el=>el.dataset.chat===folder);
        if (item) return leave(()=>item.click());
        location.assign('/app?chat='+encodeURIComponent(folder));
    }
    function weekly(state) {
        const card=node('div','','ah-card');
        const note=node('p'), msg=node('small');
        msg.setAttribute('role','status');
        const actions=node('div','','ah-row');
        async function change(enable) {
            for (const button of actions.children) button.disabled=true;
            msg.textContent='Saving…';
            try {
                const res=await fetch('/api/memory-home/weekly',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({enable})});
                const data=await res.json();
                if (!res.ok) throw Error(data.error || 'Try again later.');
                state=data.weekly;
                paint();
                msg.textContent=enable && state==='pending'?'Check your inbox. The link expires in 24 hours.':'Saved.';
            } catch(e) {
                msg.textContent=e.message;
                for (const button of actions.children) button.disabled=false;
            }
        }
        function paint() {
            note.textContent=state==='on'?'On · One weekly email with archive counts and a link back here.':state==='pending'?'Waiting for your confirmation. No weekly emails yet.':'Off · Get one email a week with counts and a link back here. No names or chat text. Unsubscribe anytime.';
            actions.replaceChildren();
            if (state!=='on') actions.append(btn(state==='pending'?'Resend link':'Email me a confirmation',()=>change(true),'ah-light'));
            if (state!=='off') actions.append(btn(state==='pending'?'Cancel':'Unsubscribe',()=>change(false),'ah-link'));
        }
        paint();
        card.append(node('strong','Weekly memories'),note,actions,msg);
        return card;
    }
    async function home() {
        page('My memories','Your archive at a glance');
        const stamp=generation;
        event('memory_dashboard_opened');
        const content=node('div','Loading…','ah-stack');
        view.append(content,btn('Replay the tour',()=>tour(),'ah-link'));
        if (!member()) {
            content.replaceChildren(node('p','Open the sample or sign in to see your saved chats and journal.'),btn('Explore sample chat',demo),btn('Import a chat',upload,'ah-light'));
            if (!window.__USER__) content.append(btn('Sign in or create an account',()=>leave(()=>window.openAuthModal()),'ah-light'));
            return;
        }
        try {
            const res=await fetch('/api/memory-home',{cache:'no-store'});
            if (!res.ok) throw Error();
            const data=await res.json();
            if (stamp!==generation || !panel.open) return;
            const stats=node('div','','ah-row ah-card');
            for (const [key,label] of [['chats','Chats'],['messages','Messages'],['notes','Notes']]) {
                const stat=node('div');
                stat.append(node('strong',data[key].toLocaleString()),node('small',label));
                stats.append(stat);
            }
            content.replaceChildren(stats);
            if (data.recent.length) {
                const last=read('kotha_active_chat');
                const list=[...data.recent].sort((a,b)=>Number(b.folder_name===last)-Number(a.folder_name===last));
                content.append(node('strong','Recently imported'));
                for (const chat of list) {
                    const b=btn('',()=>openChat(chat.folder_name),'ah-chat ah-light');
                    b.append(node('span',chat.display_name||chat.folder_name),node('small',chat.folder_name===last?'Resume →':chat.message_count.toLocaleString()+' →'));
                    content.append(b);
                }
                if (window.kothaLoadedChat && !id('memory-launch').hidden) content.append(btn('Current chat timeline',()=>leave(()=>id('memory-launch').click())));
            } else content.append(node('p','Import your first chat to start a timeline.'),btn('Try the sample',demo,'ah-light'));
            content.append(btn('Import a chat',upload,'ah-light'),weekly(data.weekly));
            if (!window.hasKothaPro?.()) content.append(btn('Compare Pro · $6/month or $49 lifetime',()=>leave(()=>window.openUpgradeModal()),'ah-light'));
        } catch {
            if (stamp===generation) content.replaceChildren(node('p','Couldn’t load your archive.'),btn('Retry',home));
        }
    }
    entry.onclick=home;
    id('archive-close').onclick=()=>panel.close();
    panel.onclose=()=>{generation++;view.replaceChildren();};
    Promise.resolve(window.__AUTH_READY__).then(()=>{
        if (window.__USER__?.is_impersonating) {entry.hidden=true;return;}
        if (initial.searchParams.get('memories')==='1') return home();
        if (initial.search || initial.hash || read(marker()) || read('kotha_active_chat') || read('kotha_onboarded') || read('kotha_dm_active_conv')) return;
        if (window.__USER__ && Date.now()-Number(window.__USER__.created_at)>dayMs) return;
        if (!document.querySelector('dialog[open],#upload-modal:not(.hidden)')) tour();
    });
    const dayMs=86400000;
})();
