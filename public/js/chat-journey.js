(() => {
    const board = document.querySelector('.journey-board');
    if (!board) return;
    const nodes = [...board.querySelectorAll('.j-node')];
    const buttons = [...board.querySelectorAll('[data-path]')];
    const note = board.querySelector('.journey-note p');
    const link = board.querySelector('[data-journey-link]');
    const modes = {
        import: {
            steps: nodes.map(n=>[n.querySelector('use').getAttribute('href'), ...[...n.querySelectorAll('small,strong,span')].map(el=>el.textContent)]),
            text: note.textContent,
            target: ['/app?action=import','Import a chat →']
        },
        wrapped: {
            steps: [
                ['#j-phone','YOUR DEVICE','Chat export','TXT or ZIP up to 64 MB'],
                ['#j-chart','IN YOUR BROWSER','Local analysis','Counts and patterns'],
                ['#j-card','PREVIEW','Seven cards','Names hidden by default'],
                ['#j-phone','YOUR CHOICE','Save or share','You choose the card']
            ],
            text: 'The free Wrapped preview reads the file in your browser. Your chat stays on this device unless you choose to upload it to the full app. Check the card before sharing it.',
            target: ['/whatsapp-wrapped','Try free Wrapped →']
        },
        ai: {
            steps: [
                ['#j-chat','YOUR DEVICE','Your question','Sent over HTTPS'],
                ['#j-db','ONLINEKOTHA','Chat context','Selects relevant messages'],
                ['#j-spark','AI PROVIDER','Reply generation','Prompt and chat excerpts'],
                ['#j-chat','ONLINEKOTHA','AI history','Saves the conversation']
            ],
            text: 'For a chat-based AI reply, OnlineKotha sends your prompt and selected messages to an AI provider. The reply is a simulation. No message goes to your WhatsApp contact.',
            target: ['#live-playground','Try a sample reply →']
        }
    };
    function select(path) {
        const mode = modes[path];
        if (!mode || board.dataset.route === path) return;
        buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.path===path)));
        board.dataset.route=path;
        for(const [i,node] of nodes.entries()){
            const [icon,...labels]=mode.steps[i];
            node.querySelector('use').setAttribute('href',icon);
            node.querySelectorAll('small,strong,span').forEach((el,j)=>el.textContent=labels[j]);
        }
        note.textContent=mode.text;
        [link.href,link.textContent]=mode.target;
        if(!motion.matches && !paused && board.animate){
            board.querySelector('.journey-map').animate([{opacity:.55,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:260,easing:'ease-out'});
        }
    }
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const toggle=board.querySelector('.journey-motion');
    let paused=false, visible=true;
    function sync(){
        board.classList.toggle('running',visible&&!paused&&!document.hidden&&!motion.matches);
        toggle.hidden=motion.matches;
        toggle.title=paused?'Play animation':'Pause animation';
        toggle.setAttribute('aria-label',toggle.title);
        toggle.textContent=paused?'▶':'Ⅱ';
    }
    toggle.addEventListener('click',()=>{paused=!paused;sync();});
    document.addEventListener('visibilitychange',sync);
    motion.addEventListener?.('change',sync);
    if(window.IntersectionObserver){
        new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();}).observe(board);
    }
    sync();
    buttons.forEach(b=>b.addEventListener('click',()=>select(b.dataset.path)));
    const narrow=matchMedia('(max-width:740px)');
    const paths=[...board.querySelectorAll('.j-wire path')];
    const wide=paths.map(p=>p.getAttribute('d'));
    function layout(){
        paths.forEach((p,i)=>p.setAttribute('d',narrow.matches?
            (i<2?'M50 0V100':'M50 0V34Q50 50 42 50H8Q0 50 0 66V100 M50 0V34Q50 50 58 50H92Q100 50 100 66V100'):wide[i]));
    }
    narrow.addEventListener?.('change',layout);
    layout();
})();
