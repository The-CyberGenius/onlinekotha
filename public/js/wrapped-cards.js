// Shared portrait artwork. Display, save and share all use the same canvas.
(() => {
    'use strict';
    const palettes = [
        ['#172d29','#fdf6dd','#bded70','#f68c64'],
        ['#ffd3c6','#451c36','#e74858','#f9a53d'],
        ['#251963','#fff2dd','#c3abff','#ff926c'],
        ['#d0ee79','#14372b','#168067','#fff6cd'],
        ['#ff995f','#351c42','#692e85','#fff3cc'],
        ['#242132','#fff3d6','#b89afa','#ffab8a'],
        ['#0a5145','#fff7e5','#e9f980','#ff9d90']
    ];
    const fmt = n => n.toLocaleString('en-US');
    function stories(s,hidden=true) {
        const [name,n] = s.topSenders[0];
        const pct = Math.round(n*100/s.total);
        const who = hidden ? 'Person 1' : name;
        const first = hidden ? 'Person '+(s.topSenders.findIndex(x=>x[0]===s.topStarter[0])+1) : s.topStarter[0];
        const hours = s.hours;
        const peak = hours.indexOf(Math.max(...hours));
        const hour = (peak%12||12)+(peak>=12?' PM':' AM');
        const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][s.weekdays.indexOf(Math.max(...s.weekdays))];
        const tied = s.topSenders.length===2 && n*2===s.total;
        return [
            ['THE CHAT RECORD',fmt(s.total),'messages','Across '+fmt(s.daysCount)+' active days.','That’s your story in numbers.'],
            ['FIRST HELLO',fmt(s.topStarter[1]),s.topStarter[1]===1?'day':'days',first,'sent the first message of the day.'],
            ['ON THE CLOCK',hour,'peak hour','Your busiest hour on the clock.',fmt(s.nightCount)+' texts between 11 PM and 5 AM.',hours],
            ['WEEKLY RHYTHM',day,'most messages',fmt(Math.max(...s.weekdays))+' messages on this weekday.','Your weekly chat rhythm.',s.weekdays],
            ['IN YOUR OWN WORDS',s.topEmojis.slice(0,3).join(' ')||'0','top emojis',s.topEmojis.length?'The reactions you kept coming back to.':'No emojis found in this chat.',''],
            ['THE SPLIT',tied?'50 / 50':pct+'%',tied?'perfect tie':'message share',tied?'You sent the same number of texts.':who+' sent '+fmt(n)+' messages.',s.topSenders.length===2?fmt(n)+' vs '+fmt(s.total-n)+' messages':fmt(s.topSenders.length)+' participants',pct],
            ['THE KEEPSAKE',fmt(s.streak||s.daysCount),s.streak?(s.streak===1?'day':'days in a row'):'active days',s.streak?'Your longest texting streak.':'Days with at least one message.',fmt(s.total)+' messages  ·  '+hour+' peak']
        ];
    }
    function paint(canvas,card,i,tag) {
        const c=canvas.getContext('2d');
        const [bg,ink,a,b]=palettes[i];
        const [title,value,unit,line,sub,data]=card;
        const tau=Math.PI*2;
        function disk(x,y,r,color){
            c.beginPath(); c.arc(x,y,r,0,tau); c.fillStyle=color; c.fill();
        }
        function type(str,x,y,size,color=ink,weight=700,width=920,face='Arial, sans-serif'){
            c.font=weight+' '+size+'px '+face;
            if(c.measureText(str).width>width) c.font=weight+' '+Math.max(28,Math.floor(size*width/c.measureText(str).width))+'px '+face;
            c.fillStyle=color; c.fillText(str,x,y,width);
        }
        c.fillStyle=bg;c.fillRect(0,0,1080,1920);
        c.textAlign='left';
        type('OnlineKotha',76,142,49);
        c.textAlign='right';type(tag||'CHAT WRAPPED',1004,140,36,ink,700,510);
        for(let j=0;j<7;j++){
            c.globalAlpha=j<=i?1:.23;c.fillStyle=ink;c.fillRect(76+j*134,196,122,9);
        }
        c.globalAlpha=1;c.textAlign='center';
        type(title,540,337,42);
        type(value,540,592,236,ink,900);
        type(unit,540,690,76,ink,400,925,'Georgia, serif');
        c.save();c.translate(540,1065);
        if(i===0){
            for(let j=0;j<14;j++){
                c.save();c.rotate(j*tau/14);c.fillStyle=j===2?b:a;
                c.beginPath();c.ellipse(0,-167,62,150,0,0,tau);c.fill();c.restore();
            }
            disk(0,0,128,bg);disk(0,0,91,ink);disk(0,0,27,bg);
        } else if(i===1||i===6){
            c.rotate(i===1?-.19:.18);
            for(let j=0;j<10;j++){
                c.beginPath();
                const r=1-j*.09;
                c.moveTo(0,310*r);c.bezierCurveTo(-780*r,-160*r,-200*r,-430*r,0,-180*r);
                c.bezierCurveTo(200*r,-430*r,780*r,-160*r,0,310*r);
                c.fillStyle=[a,b,bg][j%3];c.fill();
            }
        } else if(i===2||i===3){
            const w=870/data.length, max=Math.max(...data,1);
            for(let j=0;j<data.length;j++){
                const x=-435+w*(j+.5),h=20+408*data[j]/max;
                c.lineCap='round';c.strokeStyle=data[j]===max?b:a;c.lineWidth=w*.68;
                c.beginPath();c.moveTo(x,192);c.lineTo(x,192-h);c.stroke();
                if(i===3)type('SMTWTFS'[j],x,302,38);
                else if(j%6===0)type(['12a','6a','12p','6p'][j/6],x+24,284,33);
            }
        } else if(i===4){
            for(let j=0;j<3;j++){
                c.save();c.translate((j-1)*264,j===1?-105:90);c.rotate((j-1)*.4);
                disk(0,0,156,j===1?b:a);disk(-47,-35,15,bg);disk(47,-35,15,bg);
                c.strokeStyle=bg;c.lineWidth=15;c.beginPath();c.arc(0,2,80,.15*tau/2,.85*tau/2);c.stroke();c.restore();
            }
        } else {
            for(let j=0;j<100;j++) disk((j%10-4.5)*63,(Math.floor(j/10)-4.5)*63,25,j<data?a:b);
        }
        c.restore();
        type(line,540,1518,50);type(sub,540,1594,43,ink,400);
        c.fillStyle=ink;c.globalAlpha=.35;c.fillRect(76,1710,928,3);c.globalAlpha=1;
        c.textAlign='left';type('Make yours free · onlinekotha.com',76,1810,36,ink,700,760);
        c.textAlign='right';type('0'+(i+1)+' / 07',1004,1810,40);
        canvas.setAttribute('aria-label',[title,value,unit,line,sub].join(' '));
    }
    function mount(root,s,tag){
        root.innerHTML='<canvas role="img" width="1080" height="1920" tabindex="0"></canvas><div class="wk-row"><button aria-label="Previous card">←</button><span aria-live="polite"></span><button aria-label="Next card">→</button></div>';
        const canvas=root.querySelector('canvas'),[prev,next]=root.querySelectorAll('button');
        let idx=0,hidden=true,start;
        function show(i){
            idx=(i+7)%7;
            const slide=stories(s,hidden)[idx];
            paint(canvas,slide,idx,tag);
            root.querySelector('span').textContent=(idx+1)+' / 7 · '+slide[0];
        }
        prev.onclick=()=>show(idx-1);next.onclick=()=>show(idx+1);
        canvas.onkeydown=e=>{
            if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(idx+(e.key==='ArrowRight'?1:-1));}
        };
        canvas.onpointerdown=e=>{start=[e.clientX,e.clientY];canvas.setPointerCapture?.(e.pointerId);};
        canvas.onpointercancel=()=>{start=null};
        canvas.onpointerup=e=>{
            if(!start)return;
            const dx=e.clientX-start[0],dy=e.clientY-start[1];start=null;
            if(Math.abs(dy)>Math.max(16,Math.abs(dx)))return;
            const rect=canvas.getBoundingClientRect();
            show(idx+(Math.abs(dx)>30?dx<0?1:-1:e.clientX<rect.left+rect.width/2?-1:1));
        };
        show(0);
        return {canvas,show,mask(v){hidden=v;show(idx)},index:()=>idx,
            renderCard(i,target){paint(target,stories(s,hidden)[i],i,tag)}
        };
    }
    async function save(player,share=false){
        const filename='OnlineKotha-Wrapped-'+(player.index()+1)+'.png';
        const blob=await new Promise(resolve=>player.canvas.toBlob(resolve,'image/png'));
        if(!blob)throw Error('PNG unavailable');
        if(share && navigator.canShare && navigator.share){
            const files=[new File([blob],filename,{type:'image/png'})];
            try{
                if(navigator.canShare({files})){
                    await navigator.share({files,title:'Chat Wrapped',text:'Who texts first? Make your free Chat Wrapped: https://www.onlinekotha.com/whatsapp-wrapped?utm_source=story&utm_medium=share&utm_campaign=newyear2027'});
                    return;
                }
            }catch(e){if(e.name==='AbortError')return;}
        }
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);link.download=filename;link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }
    async function saveAll(player,Zip){
        const zip=new Zip(), canvas=document.createElement('canvas');
        canvas.width=1080; canvas.height=1920;
        for(let i=0;i<7;i++){
            player.renderCard(i,canvas);
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
            if(!blob)throw Error('Could not export card');
            zip.file('OnlineKotha-Wrapped-'+(i+1)+'.png',blob);
        }
        const blob=await zip.generateAsync({type:'blob'});
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);link.download='OnlineKotha-Wrapped.zip';link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }
    window.KothaCards={mount,save,saveAll};
})();
