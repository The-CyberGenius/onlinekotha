// dm.js — Direct Messages
(function () {
    'use strict';

    // ── Helpers ───────────────────────────────────────────────
    // ── Global Online Presence Store ──────────────────────────
    const onlineUserIds = new Set();
    
    let titleBlinkInterval = null;
    let originalTitle = document.title;
    function startTitleBlink(name) {
        if (titleBlinkInterval) clearInterval(titleBlinkInterval);
        originalTitle = document.title;
        let showMessage = true;
        titleBlinkInterval = setInterval(() => {
            document.title = showMessage ? `💬 New message from ${name}` : originalTitle;
            showMessage = !showMessage;
        }, 1500);
    }
    function stopTitleBlink() {
        if (titleBlinkInterval) clearInterval(titleBlinkInterval);
        titleBlinkInterval = null;
        document.title = 'OnlineKotha'; // Reset safely to original
    }
    window.addEventListener('focus', stopTitleBlink);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) stopTitleBlink(); });

    function esc(s) {
        return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    function dk() { return document.documentElement.classList.contains('dark'); }

    function compressImage(file, quality=0.7, maxDim=1200) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = e => {
                const img = new Image();
                img.src = e.target.result;
                img.onload = () => {
                    let w = img.width, h = img.height;
                    if (w > maxDim || h > maxDim) {
                        if (w > h) { h = Math.round((h*maxDim)/w); w = maxDim; }
                        else { w = Math.round((w*maxDim)/h); h = maxDim; }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = w; canvas.height = h;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, w, h);
                    canvas.toBlob(blob => {
                        resolve(new File([blob], file.name, {type: 'image/jpeg'}));
                    }, 'image/jpeg', quality);
                };
            };
        });
    }


    function appendMsg(m) {
        if (!chatMsgs) return;
        const msgElId = `dm-msg-${m.id}`;
        if (document.getElementById(msgElId)) return; // dedup
        
        const isMe = m.sender_id === me?.id;
        const deleted = m.type === 'deleted';
        let contentHtml = '';
        let extraClass = '';
        
        function linkify(text) {
            if (!text) return '';
            let escaped = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const urlRegex = /(https?:\/\/[^\s]+)/g;
            return escaped.replace(urlRegex, function(url) {
                return `<a href="${url}" target="_blank" class="text-blue-500 hover:underline" rel="noopener noreferrer">${url}</a>`;
            });
        }
        const mediaUrlLower = (m.media_url || '').toLowerCase().split('?')[0];
        const isImgType = m.type === 'image' || (m.media_url && (
            mediaUrlLower.endsWith('.svg') || mediaUrlLower.endsWith('.png') ||
            mediaUrlLower.endsWith('.jpg') || mediaUrlLower.endsWith('.jpeg') ||
            mediaUrlLower.endsWith('.gif') || mediaUrlLower.endsWith('.webp') ||
            mediaUrlLower.endsWith('.heic')
        ));

        if (deleted) {
            contentHtml = `
                <div class="flex items-center gap-1.5 opacity-70 italic text-[14px]">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="opacity-80"><circle cx="12" cy="12" r="10"></circle><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line></svg>
                    This message was deleted
                </div>`;
        } else if (isImgType && m.media_url) {
            extraClass = '!p-1'; // tighter padding for images
            const caption = m.body && !/^(favicon\.svg|image\.(jpg|png|svg|jpeg|webp)|voice note|_chat\.txt)$/i.test(m.body.trim()) ? m.body : '';
            const safeMedia = esc(m.media_url);
            contentHtml = `
            <div class="relative group/media overflow-hidden rounded-2xl border border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5 p-1.5 shadow-sm backdrop-blur-sm transition-all duration-300 hover:shadow-md hover:border-indigo-400/50 w-[240px] sm:w-[260px] h-[220px] sm:h-[240px] flex flex-col justify-between">
                <div class="relative overflow-hidden rounded-xl bg-white/80 dark:bg-black/40 flex items-center justify-center flex-1 w-full p-2.5">
                    <img src="${safeMedia}" 
                         alt="${esc(caption || 'Media')}" 
                         class="w-full h-full object-contain rounded-lg cursor-zoom-in transition-transform duration-300 group-hover/media:scale-105" 
                         onclick="window.kothaOpenLightbox(this.src)" 
                         loading="lazy"
                         onerror="this.onerror=null;this.src='../img/favicon.svg';">
                </div>
                ${caption ? `<div class="px-2 pb-1 pt-1.5 text-[13px] leading-snug break-words truncate shrink-0">${linkify(caption)}</div>` : ''}
            </div>`;
        } else if (m.type === 'video' && m.media_url) {
            extraClass = '!p-1';
            const safeMedia = esc(m.media_url);
            contentHtml = `
            <div class="relative group/media overflow-hidden rounded-2xl border border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5 p-1.5 shadow-sm backdrop-blur-sm transition-all duration-300 w-[240px] sm:w-[260px] h-[220px] sm:h-[240px] flex flex-col justify-between">
                <div class="relative overflow-hidden rounded-xl bg-black flex items-center justify-center flex-1 w-full">
                    <video src="${safeMedia}" style="width: 100%; height: 100%; object-fit: contain;" controls preload="metadata" playsinline class="block shadow-sm"></video>
                </div>
                ${m.body ? `<div class="px-2 pb-1 pt-1.5 text-[13px] leading-snug break-words truncate shrink-0">${linkify(m.body)}</div>` : ''}
            </div>`;
        } else if (m.type === 'audio' && m.media_url) {
            const avatarUrl = esc(isMe ? (me?.avatar_url || '/images/default-avatar.png') : (document.getElementById('dm-chat-avatar')?.src || '/images/default-avatar.png'));
            const safeMedia = esc(m.media_url);
            extraClass = '!pr-2 !pl-1.5 !pt-1.5 !pb-1';
            contentHtml = `
            <div class="kotha-audio-player flex items-center gap-2" style="width: 250px;">
                <div class="relative shrink-0 ml-0.5">
                    <img src="${avatarUrl}" class="w-11 h-11 rounded-full object-cover border-2 ${isMe ? 'border-[#d9fdd3] dark:border-[#005c4b]' : 'border-white dark:border-[#202c33]'} shadow-sm">
                    <div class="absolute -bottom-0.5 -right-0.5 w-4 h-4 bg-[#25D366] rounded-full border-2 border-white dark:border-[#005c4b] flex items-center justify-center">
                        <svg width="8" height="8" viewBox="0 0 24 24" fill="currentColor" class="text-white"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/><path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/></svg>
                    </div>
                </div>
                <button onclick="window.kothaToggleAudio(this)" class="w-9 h-9 flex items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-300 dark:hover:text-white shrink-0 transition outline-none focus:outline-none">
                    <svg class="play-icon" width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    <svg class="pause-icon hidden" width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
                </button>
                <div class="flex-1 min-w-0 flex flex-col justify-center -mt-0.5 mr-1">
                    <div class="relative flex items-center w-full h-4">
                        <input type="range" min="0" max="100" value="0" class="audio-slider w-full cursor-pointer outline-none focus:outline-none" style="accent-color: #53bdeb; height: 3px;" oninput="window.kothaSeekAudioNative(this)">
                    </div>
                    <div class="flex justify-between items-center text-[10px] text-gray-500 dark:text-gray-400 font-medium tracking-wide" style="margin-top: 1px;">
                        <span class="audio-time"><span class="current-time">0:00</span> <span class="time-separator hidden">/</span> <span class="total-time"></span></span>
                    </div>
                </div>
                <audio src="${safeMedia}" preload="metadata" onloadedmetadata="window.kothaAudioLoaded(this)" ontimeupdate="window.kothaUpdateAudioTime(this)" onended="window.kothaAudioEnded(this)" onerror="window.kothaAudioError(this)" class="hidden"></audio>
            </div>
            `;
        } else if (m.type === 'document' && m.media_url) {
            const safeMedia = esc(m.media_url);
            const isPdf = m.media_url.toLowerCase().split('?')[0].endsWith('.pdf') || (m.body && m.body.toLowerCase().endsWith('.pdf'));
            if (isPdf) {
                contentHtml = `
                <a href="${safeMedia}" target="_blank" rel="noopener" class="block w-[240px] bg-white dark:bg-[#202c33] rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden hover:opacity-90 transition shadow-sm">
                    <div class="h-24 bg-red-50 dark:bg-red-950/30 flex flex-col items-center justify-center relative">
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" class="text-red-500"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3v5h5M16 13H8M16 17H8M10 9H8"/></svg>
                        <span class="absolute bottom-2 right-2 text-[10px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded shadow-sm tracking-wider">PDF</span>
                    </div>
                    <div class="p-3 bg-gray-50 dark:bg-[#111b21] border-t border-gray-100 dark:border-gray-800">
                        <div class="text-[13px] font-semibold text-gray-800 dark:text-gray-200 truncate" title="${esc(m.body || 'Document.pdf')}">${esc(m.body || 'Document.pdf')}</div>
                        <div class="text-[10px] text-gray-500 mt-0.5 uppercase tracking-wide">Document</div>
                    </div>
                </a>`;
            } else {
                contentHtml = `<a href="${safeMedia}" target="_blank" rel="noopener" class="flex items-center gap-2 bg-black/10 dark:bg-white/10 p-2.5 rounded-lg hover:bg-black/20 dark:hover:bg-white/20 transition underline shadow-sm"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3v5h5M16 13H8M16 17H8M10 9H8"/></svg><span class="truncate max-w-[180px] text-[13px]">${esc(m.body || 'Document')}</span></a>`;
            }
        } else {
            contentHtml = `<div class="text-[15px] leading-snug break-words" style="word-break: break-word;">${linkify(m.body || '')}</div>`;
        }

        // Reply-to preview (shows above the message content)
        let replyHtml = '';
        if (m.reply_to_id && (m.reply_to_body || m.reply_to_type)) {
            const replyName = m.reply_to_sender_id === me?.id ? 'You' : (m.reply_to_sender_name || 'User');
            const replyBodyRaw = m.reply_to_type === 'image' ? '📷 Photo' : m.reply_to_type === 'audio' ? '🎤 Voice note' : m.reply_to_type === 'video' ? '🎥 Video' : m.reply_to_type === 'document' ? '📄 Document' : (m.reply_to_body || '').substring(0, 160);
            const replyBody = linkify(replyBodyRaw);
            replyHtml = `
                <div class="dm-reply-quote w-full max-w-full min-w-0 mb-1.5 px-2.5 py-1.5 rounded-lg cursor-pointer border-l-[3px] border-emerald-500 ${isMe ? 'dm-reply-me' : 'dm-reply-them'}" onclick="window.dmScrollToMsg && window.dmScrollToMsg('${m.reply_to_id}')" title="Jump to original message">
                    <div class="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 truncate leading-tight">${esc(replyName)}</div>
                    <div class="dm-quote-text text-[11px] opacity-75 mt-0.5">${replyBody}</div>
                </div>`;
        }

        const timeStr = new Date(m.created_at || Date.now()).toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit', hour12:true});
        
        let readHtml = '';
        if (isMe) {
            readHtml = m.read_at ? 
            `<svg id="dm-tick-${m.id}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="dm-tick text-[#53bdeb] ml-1 shrink-0"><path d="M5 12l5 5L20 7"/><path d="M5 17l5-5-5-5" class="opacity-0"/><path d="M10 17l10-10"/></svg>` 
            : 
            `<svg id="dm-tick-${m.id}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="dm-tick text-gray-400 ml-1 shrink-0"><path d="M5 12l5 5L20 7"/></svg>`;
        }

        let timeOverlay = '';
        if (isImgType || m.type === 'video') {
            timeOverlay = `<div class="absolute bottom-2 right-3 flex items-center gap-1 bg-black/40 text-white text-[10px] px-1.5 py-0.5 rounded-full z-10 shadow-sm backdrop-blur-sm" style="font-size: 10px;"><span class="opacity-90">${timeStr}</span>${readHtml ? readHtml.replace('text-gray-400', 'text-white/80') : ''}</div>`;
        } else {
            timeOverlay = `<div class="flex items-center justify-end mt-1 space-x-1" style="min-width: 45px;"><span class="text-[10px] opacity-60" style="font-size: 10px;">${timeStr}</span>${readHtml}</div>`;
        }

        const lastMsgNode = chatMsgs.lastElementChild;
        const isSameSender = lastMsgNode && lastMsgNode.dataset.senderId == m.sender_id;
        
        // Native grouping styles
        const mtClass = isSameSender ? 'mt-0.5' : 'mt-2';
        
        // Use standard Tailwind classes that are already compiled
        const cornerClass = isMe ? 'rounded-2xl rounded-tr-sm' : 'rounded-2xl rounded-tl-sm';
        
        // If same sender, update the previous bubble to connect with this one
        if (isSameSender) {
            const prevBubble = lastMsgNode.querySelector('.dm-bubble');
            if (prevBubble) {
                if (isMe) {
                    prevBubble.classList.remove('rounded-br-2xl');
                    prevBubble.classList.add('rounded-br-sm');
                } else {
                    prevBubble.classList.remove('rounded-bl-2xl');
                    prevBubble.classList.add('rounded-bl-sm');
                }
            }
        }
        
        const html = `
            <div id="${msgElId}" data-sender-id="${m.sender_id}" class="flex gap-2 text-[15px] ${isMe ? 'flex-row-reverse' : 'flex-row'} ${mtClass} relative w-full max-w-full min-w-0">
                ${!isMe ? `<img src="${m.avatar_url || ''}" class="w-7 h-7 rounded-full object-cover shadow-xs bg-emerald-100 shrink-0 ${isSameSender ? 'invisible' : ''}" onerror="this.outerHTML='<div class=\\'w-7 h-7 rounded-full bg-emerald-700 text-white flex items-center justify-center font-semibold text-[10px] shrink-0 shadow-xs ${isSameSender ? 'invisible' : ''}\\'>${(m.display_name||'?')[0].toUpperCase()}</div>'">` : ''}
                <div class="max-w-[60%] min-w-0 flex flex-col ${isMe ? 'items-end' : 'items-start'}">
                    <div class="dm-bubble break-words px-2.5 py-1.5 md:px-3 md:py-2 shadow-sm leading-snug md:leading-relaxed relative ${cornerClass} ${isMe ? 'bg-[#d9fdd3] dark:bg-[#005c4b] text-gray-900 dark:text-gray-100' : 'bg-white dark:bg-[#202c33] border border-gray-100 dark:border-gray-800 text-gray-800 dark:text-gray-100'} ${extraClass}">
                        ${replyHtml}
                        ${contentHtml}
                        ${timeOverlay}
                    </div>
                </div>
            </div>`;
        chatMsgs.insertAdjacentHTML('beforeend', html);

        if (!deleted) {
            const el = document.getElementById(msgElId);
            if (el) {
                const bubble = el.querySelector('.dm-bubble');
                if (bubble) {
                    let lastTap = 0;
                    bubble.addEventListener('contextmenu', e => { e.preventDefault(); showCtxMenu(e, m, isMe); });
                    
                    bubble.addEventListener('touchend', ev => {
                        const currentTime = new Date().getTime();
                        const tapLength = currentTime - lastTap;
                        if (tapLength < 350 && tapLength > 0) {
                            // Double tap detected
                            showCtxMenu(ev.changedTouches[0] || ev, m, isMe);
                            ev.preventDefault();
                        }
                        lastTap = currentTime;
                    });
                }
            }
        }
    }
    function timeAgo(ts) {
        if (!ts) return '';
        const d = Date.now() - ts;
        if (d < 60000)    return 'just now';
        if (d < 3600000)  return Math.floor(d/60000) + 'm ago';
        if (d < 86400000) return Math.floor(d/3600000) + 'h ago';
        return new Date(ts).toLocaleDateString('en-IN', {day:'numeric',month:'short'});
    }
    function fmtTime(ts) {
        return new Date(ts).toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit', hour12:true});
    }
    function avatar(user, px) {
        const name = user.display_name || user.email || '?';
        const init = name.charAt(0).toUpperCase();
        const s = `width:${px}px;height:${px}px;border-radius:50%;flex-shrink:0;`;
        if (user.avatar_url) {
            return `<img src="${esc(user.avatar_url)}" style="${s}object-fit:cover" onerror="this.style.display='none';this.nextSibling.style.display='flex'">
                    <div style="${s}background:var(--action,#111214);color:var(--action-text,#fff);font-weight:700;font-size:${Math.floor(px*.36)}px;display:none;align-items:center;justify-content:center">${esc(init)}</div>`;
        }
        return `<div style="${s}background:var(--action,#111214);color:var(--action-text,#fff);font-weight:700;font-size:${Math.floor(px*.36)}px;display:flex;align-items:center;justify-content:center">${esc(init)}</div>`;
    }

    // ── State ─────────────────────────────────────────────────
    let me = null, socket = null, activeConvId = null;
    let convs = [];
    let contextMenu = null;
    let renderedIds = new Set();   // message IDs already on screen (dedup socket+poll)
    let replyingTo = null;         // { id, body, type, sender_name, sender_id }

    // ── DOM ───────────────────────────────────────────────────
    const tabChatsBtn  = document.getElementById('tab-chats-btn');
    const tabDmBtn     = document.getElementById('tab-dm-btn');
    const chatsTab     = document.getElementById('sidebar-chats-tab');
    const dmTab        = document.getElementById('sidebar-dm-tab');
    const convList     = document.getElementById('dm-conv-list');
    const searchInput  = document.getElementById('dm-search-email');
    const searchBtn    = document.getElementById('dm-search-btn');
    const searchResult = document.getElementById('dm-search-result');
    const newMsgBtn    = document.getElementById('dm-new-btn');
    const unreadBadge  = document.getElementById('dm-unread-badge');
    const chatArea     = document.getElementById('dm-chat-area');
    const chatMsgs     = document.getElementById('dm-messages');
    const chatInput    = document.getElementById('dm-input');
    const chatSend     = document.getElementById('dm-send-btn');
    const chatName     = document.getElementById('dm-chat-name');
    const chatStatus   = document.getElementById('dm-chat-status');
    const chatAvatar   = document.getElementById('dm-chat-avatar');
    const backBtn      = document.getElementById('dm-back-btn');
    const clearBtn     = document.getElementById('dm-clear-btn');
    const typingEl     = document.getElementById('dm-typing-indicator');
    const scrollBottomBtn = document.getElementById('dm-scroll-bottom-btn');
    const scrollUnreadBadge = document.getElementById('dm-scroll-unread-badge');
    const replyPreview  = document.getElementById('dm-reply-preview');
    const replyNameEl   = document.getElementById('dm-reply-name');
    const replyBodyEl   = document.getElementById('dm-reply-body');
    const replyCloseBtn = document.getElementById('dm-reply-close');

    const dmMicBtn         = document.getElementById('dm-mic-btn');
    const dmRecOverlay     = document.getElementById('dm-recording-overlay');
    const dmRecTime        = document.getElementById('dm-recording-time');
    const dmRecCancel      = document.getElementById('dm-recording-cancel');
    const dmRecSend        = document.getElementById('dm-recording-send');

    if (!tabDmBtn) return;

    // ── State persistence (survives refresh) ──────────────────
    const LS = {
        view:  'kotha_dm_view',          // 'chats' | 'messages'
        conv:  'kotha_dm_active_conv',    // open conversation id
        draft: (id) => 'kotha_dm_draft_' + id,
    };
    function saveDraft() {
        if (!activeConvId || !chatInput) return;
        const v = chatInput.value;
        if (v) localStorage.setItem(LS.draft(activeConvId), v);
        else   localStorage.removeItem(LS.draft(activeConvId));
    }

    // ── Tab switching ─────────────────────────────────────────
    function showChatsTab() {
        chatsTab?.classList.remove('hidden');
        dmTab?.classList.add('hidden');
        tabChatsBtn?.classList.remove('text-gray-500','dark:text-gray-400','hover:bg-gray-100','dark:hover:bg-gray-800');
        tabChatsBtn?.classList.add('bg-zinc-900','dark:bg-emerald-700','text-white','shadow-xs');
        tabDmBtn?.classList.remove('bg-zinc-900','dark:bg-emerald-700','text-white','shadow-xs','bg-indigo-600','shadow-sm');
        tabDmBtn?.classList.add('text-gray-500','dark:text-gray-400','hover:bg-gray-100','dark:hover:bg-gray-800');
        // Hide DM chat overlay so imported chats are visible again
        if (chatArea) chatArea.style.display = 'none';
        document.getElementById('dm-empty-state')?.classList.add('hidden');
        activeConvId = null;
        closeCtxMenu();
        localStorage.setItem(LS.view, 'chats');
        localStorage.removeItem(LS.conv);
        if (typeof window.kothaSyncChatDetails === 'function') window.kothaSyncChatDetails();
    }
    function showDmTab() {
        chatsTab?.classList.add('hidden');
        dmTab?.classList.remove('hidden');
        tabDmBtn?.classList.remove('text-gray-500','dark:text-gray-400','hover:bg-gray-100','dark:hover:bg-gray-800');
        tabDmBtn?.classList.add('bg-zinc-900','dark:bg-emerald-700','text-white','shadow-xs');
        tabChatsBtn?.classList.remove('bg-zinc-900','dark:bg-emerald-700','text-white','shadow-xs','bg-indigo-600','shadow-sm');
        tabChatsBtn?.classList.add('text-gray-500','dark:text-gray-400','hover:bg-gray-100','dark:hover:bg-gray-800');
        localStorage.setItem(LS.view, 'messages');
        if (!me || !me.id || window.__IS_GUEST__) {
            document.getElementById('dm-empty-state')?.classList.remove('hidden');
            renderConvs();
            return;
        }
        // Only show empty state if no chat is currently open AND no saved conv to restore
        const savedConv = Number(localStorage.getItem(LS.conv));
        if (!activeConvId && !savedConv) {
            document.getElementById('dm-empty-state')?.classList.remove('hidden');
        }
        loadConvs();
    }

    tabChatsBtn?.addEventListener('click', showChatsTab);
    tabDmBtn?.addEventListener('click', showDmTab);
    newMsgBtn?.addEventListener('click', () => {
        if (window.__IS_GUEST__) {
            if (window.openAuthModal) {
                window.openAuthModal('Sign in with Google to send direct messages to other users!');
            }
            return;
        }
        searchInput?.focus();
    });

    let _dmAudioCtx = null;
    function getDmAudioCtx() {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!_dmAudioCtx) _dmAudioCtx = new AC();
        if (_dmAudioCtx.state === 'suspended') _dmAudioCtx.resume().catch(() => {});
        return _dmAudioCtx;
    }

    // ── Init ─────────────────────────────────────────────────
    async function init() {
        try {
            if (window.__AUTH_READY__) {
                await Promise.resolve(window.__AUTH_READY__);
            }
            if (window.__USER__) {
                me = window.__USER__;
            } else if (!window.__IS_GUEST__) {
                const r = await fetch('/api/auth/me');
                const d = await r.json();
                if (d && d.user) me = d.user;
            }
            if (me) me.id = Number(me.id);
        } catch (e) { /* ignore — polling still runs below */ }

        // Listen for theme toggles to dynamically re-render colors & typography
        window.addEventListener('kotha-theme-change', () => {
            renderConvs();
        });

        // Do not open DM WebSocket or hit /api/dm/conversations|presence while browsing as a guest (avoids 401 console errors)
        if (!me || !me.id || window.__IS_GUEST__) {
            if (localStorage.getItem(LS.view) === 'messages') {
                showDmTab();
            }
            return;
        }

        connectSocket();
        startPolling();      // active-conversation real-time (always on)
        startConvPolling();  // conversation-list real-time

        // ── Restore previous view/conversation after refresh or direct URL hash ──
        const initialHash = window.location.hash;
        if (initialHash && initialHash.startsWith('#chat-')) {
            const hashConvId = Number(initialHash.replace('#chat-', ''));
            if (hashConvId) {
                showDmTab();
                await loadConvs();
                await openConv(hashConvId);
                return;
            }
        }

        if (localStorage.getItem(LS.view) === 'messages') {
            showDmTab();              // switch to Messages tab (also loads convs)
            await loadConvs();        // ensure list is ready
            const savedConv = Number(localStorage.getItem(LS.conv));
            if (savedConv && convs.find(c => c.conv_id === savedConv)) {
                await openConv(savedConv);  // reopen the same conversation + restore draft
                if (window.innerWidth < 768 || window.kothaCompact) {
                    if (window.kothaSidebarClose) window.kothaSidebarClose();
                }
            }
        }
    }

    // ── Socket ────────────────────────────────────────────────
    function connectSocket() {
        if (!window.io) return;
        socket = io({ transports: ['websocket','polling'] });

        socket.on('dm:message', msg => {
            msg.sender_id = Number(msg.sender_id);
            const isFromMe = msg.sender_id === (me?.user?.id || me?.id);

            // Strong Notification Logic (Sound + In-App Toast + Browser Notification)
            if (!isFromMe) {
                // 1. Play "Pop" Sound using Web Audio API
                try {
                    const ctx = getDmAudioCtx();
                    if (ctx) {
                        const osc = ctx.createOscillator();
                        const gain = ctx.createGain();
                        osc.type = 'sine';
                        osc.frequency.setValueAtTime(800, ctx.currentTime);
                        osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.08);
                        gain.gain.setValueAtTime(0, ctx.currentTime);
                        gain.gain.linearRampToValueAtTime(0.45, ctx.currentTime + 0.02);
                        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
                        osc.connect(gain);
                        gain.connect(ctx.destination);
                        osc.start(ctx.currentTime);
                        osc.stop(ctx.currentTime + 0.15);
                    }
                } catch(e) {}

                const title = msg.display_name || 'New Message';
                const bodyText = msg.type === 'image' ? '📷 Image' : (msg.body || 'New message');

                // 2. In-App Toast (always shows if activeConvId is not this chat, or if document is hidden)
                if (document.hidden || msg.conv_id !== activeConvId) {
                    const toast = document.createElement('div');
                    toast.innerHTML = `
                        <div style="display:flex;align-items:center;gap:12px;">
                            <img src="${esc(msg.avatar_url || '../img/favicon-96.png')}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;">
                            <div>
                                <div style="font-weight:700;font-size:14px;color:#111827;">${esc(title)}</div>
                                <div style="font-size:12px;color:#4b5563;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${esc(bodyText)}</div>
                            </div>
                        </div>
                    `;
                    toast.style.cssText = 'position:fixed;top:-100px;left:50%;transform:translateX(-50%);background:rgba(255,255,255,0.95);backdrop-filter:blur(8px);border:1px solid #e5e7eb;padding:12px 16px;border-radius:16px;z-index:9999;box-shadow:0 12px 32px rgba(0,0,0,0.12);cursor:pointer;transition:top 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);max-width:90%;width:max-content;';
                    document.body.appendChild(toast);
                    
                    toast.onclick = () => {
                        toast.remove();
                        window.focus();
                        openConv(msg.conv_id, title, msg.avatar_url, msg.sender_id);
                    };

                    if (document.hidden) {
                        startTitleBlink(title);
                    }

                    requestAnimationFrame(() => toast.style.top = '24px');
                    setTimeout(() => {
                        toast.style.top = '-100px';
                        setTimeout(() => toast.remove(), 400);
                    }, 4000);
                }

                // 3. Browser Native Notification (if hidden)
                try {
                    if ('Notification' in window) {
                        if (Notification.permission === 'default') {
                            Notification.requestPermission();
                        } else if (Notification.permission === 'granted' && document.hidden) {
                            const n = new Notification(title, { body: bodyText, icon: msg.avatar_url || '../img/favicon-96.png' });
                            n.onclick = () => {
                                window.focus();
                                openConv(msg.conv_id, title, msg.avatar_url, msg.sender_id);
                            };
                        }
                    }
                } catch(e) { /* notification API not available */ }
            }

            const idx = convs.findIndex(c => c.conv_id === msg.conv_id);
            if (idx >= 0) {
                convs[idx].last_msg = msg.body;
                convs[idx].last_at  = msg.created_at;
                if (msg.conv_id !== activeConvId && !isFromMe)
                    convs[idx].unread = (convs[idx].unread||0) + 1;
                convs.unshift(...convs.splice(idx,1));
            } else { loadConvs(); return; }
            
            renderConvs();
            updateBadge();
            
            if (msg.conv_id === activeConvId) {
                if (!isFromMe) {
                    socket.emit('dm:mark_read', { conv_id: msg.conv_id });
                }
                appendMsg(msg); 
                const distanceToBottom = chatMsgs.scrollHeight - chatMsgs.scrollTop - chatMsgs.clientHeight;
                if (distanceToBottom > 200) {
                    if (scrollUnreadBadge) {
                        scrollUnreadBadge.classList.remove('hidden');
                        const currentBadge = parseInt(scrollUnreadBadge.textContent || '0');
                        scrollUnreadBadge.textContent = currentBadge + 1;
                        scrollBottomBtn.classList.add('animate-bounce');
                        setTimeout(() => scrollBottomBtn.classList.remove('animate-bounce'), 1000);
                    }
                } else {
                    scrollBottom(); 
                }
            }
        });

        socket.on('dm:deleted', ({msg_id, conv_id}) => {
            if (conv_id === activeConvId) {
                const el = document.getElementById(`dm-msg-${msg_id}`);
                if (el) {
                    const bubble = el.querySelector('.dm-bubble');
                    if (bubble) {
                        bubble.style.fontStyle = 'italic';
                        bubble.style.opacity   = '0.6';
                        bubble.textContent     = 'This message was deleted';
                    }
                }
            }
        });

        socket.on('dm:typing', ({conv_id, user_id, typing}) => {
            if (conv_id !== activeConvId || Number(user_id) === me?.id) return;
            if (typingEl) typingEl.style.display = typing ? 'block' : 'none';
        });

        // Broadcast to ai-panel.js for live manual AI impersonation
        socket.on('ai:manual_message', (data) => {
            document.dispatchEvent(new CustomEvent('ai:manual_message', { detail: data }));
        });
        socket.on('ai:manual_message_token', (data) => {
            document.dispatchEvent(new CustomEvent('ai:manual_message_token', { detail: data }));
        });

        socket.on('presence:init', ({ online_user_ids }) => {
            onlineUserIds.clear();
            if (Array.isArray(online_user_ids)) {
                online_user_ids.forEach(id => onlineUserIds.add(Number(id)));
            }
            renderConvs();
            if (activeConvId) {
                const c = convs.find(x => x.conv_id === activeConvId);
                if (c) setDot(Number(c.other.id), onlineUserIds.has(Number(c.other.id)));
            }
        });

        socket.on('user:online',  ({user_id}) => setDot(Number(user_id), true));
        socket.on('user:offline', ({user_id}) => setDot(Number(user_id), false));
        socket.on('dm:error', ({ error }) => {
            alert(error || 'Failed to send message');
        });
        socket.on('dm:read', ({conv_id}) => {
            if (activeConvId === conv_id) {
                // Update all grey ticks to blue double ticks
                document.querySelectorAll('.dm-tick').forEach(t => {
                    if (t.classList.contains('text-[#53bdeb]')) return; // already read
                    t.classList.remove('text-gray-400', 'dark:text-gray-500');
                    t.classList.add('text-[#53bdeb]');
                    t.innerHTML = '<path d="M5 12l5 5L20 7"/><path d="M5 17l5-5-5-5" class="opacity-0"/><path d="M10 17l10-10"/>';
                });
            }
        });
    }

    // ── Load conversations ────────────────────────────────────
    async function loadConvs() {
        try {
            const [rConvs, rPresence] = await Promise.all([
                fetch('/api/dm/conversations'),
                fetch('/api/dm/presence').catch(() => null)
            ]);
            if (rPresence && rPresence.ok) {
                const pData = await rPresence.json();
                if (Array.isArray(pData.online_user_ids)) {
                    onlineUserIds.clear();
                    pData.online_user_ids.forEach(id => onlineUserIds.add(Number(id)));
                }
            }
            if (!rConvs.ok) return;
            convs = await rConvs.json();
            renderConvs();
            updateBadge();
        } catch(e) { console.error('[loadConvs]', e); }
    }

    function renderConvs() {
        if (!convList) return;
        const dark = dk();
        if (!me || !me.id || window.__IS_GUEST__) {
            convList.innerHTML = `
                <div style="text-align:center;padding:36px 16px">
                    <div style="width:48px;height:48px;margin:0 auto 12px;border-radius:14px;background:var(--tint);color:var(--brand-accent);display:flex;align-items:center;justify-content:center">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><path d="M22 6l-10 7L2 6"/></svg>
                    </div>
                    <div class="dm-row-title" style="font-size:14px;font-weight:700;margin-bottom:6px;color:var(--ink)">Direct Messages</div>
                    <div class="dm-row-msg" style="font-size:12px;color:var(--soft-ink);margin-bottom:14px;line-height:1.45">Sign in free to message friends directly inside OnlineKotha.</div>
                    <button type="button" onclick="window.openAuthModal && window.openAuthModal('Sign in free to send direct messages inside OnlineKotha.')" style="padding:10px 18px;min-height:40px;border-radius:12px;background:var(--action);color:var(--action-text);font-size:12.5px;font-weight:700;cursor:pointer">Sign in free</button>
                </div>`;
            return;
        }
        if (!convs.length) {
            convList.innerHTML = `
                <div style="text-align:center;padding:48px 16px">
                    <div style="width:48px;height:48px;margin:0 auto 12px;border-radius:14px;background:var(--tint);color:var(--brand-accent);display:flex;align-items:center;justify-content:center">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                    </div>
                    <div class="dm-row-title" style="font-size:14px;font-weight:700;margin-bottom:6px;color:var(--ink)">No messages yet</div>
                    <div class="dm-row-msg" style="font-size:12px;color:var(--soft-ink)">Search by email above to start chatting</div>
                </div>`;
            return;
        }
        const hover  = 'var(--tint)';
        const active = 'var(--tint)';
        convList.innerHTML = convs.map(c => {
            const isOnline = onlineUserIds.has(Number(c.other.id));
            const dotBg = isOnline ? '#22c55e' : '#9ca3af';
            return `
            <div class="dm-row" data-id="${c.conv_id}"
                style="display:flex;align-items:center;gap:12px;padding:11px 14px;cursor:pointer;border-radius:14px;margin:2px 8px;transition:background .15s;${c.conv_id===activeConvId?`background:${active}`:''}">
                <div style="position:relative;flex-shrink:0">
                    ${avatar(c.other, 46)}
                    <span class="dm-dot-${c.other.id}" style="position:absolute;bottom:1px;right:1px;width:11px;height:11px;border-radius:50%;background:${dotBg};border:2px solid ${dark?'#111b21':'#fff'}"></span>
                </div>
                <div style="flex:1;min-width:0">
                    <div style="display:flex;justify-content:space-between;gap:4px;align-items:baseline;margin-bottom:2px">
                        <span class="dm-row-title">${esc(c.other.display_name)}</span>
                        <span class="dm-row-time">${timeAgo(c.last_at)}</span>
                    </div>
                    <div class="dm-row-msg">${esc(c.last_msg||'Tap to open')}</div>
                </div>
                ${c.unread?`<span style="background:var(--action,#111214);color:var(--action-text,#fff);font-size:9px;font-weight:800;border-radius:99px;min-width:18px;height:18px;display:flex;align-items:center;justify-content:center;padding:0 4px;flex-shrink:0">${c.unread>9?'9+':c.unread}</span>`:''}
            </div>`;
        }).join('');

        convList.querySelectorAll('.dm-row').forEach(el => {
            el.addEventListener('mouseenter', () => { if(+el.dataset.id!==activeConvId) el.style.background=hover; });
            el.addEventListener('mouseleave', () => { if(+el.dataset.id!==activeConvId) el.style.background=''; });
            el.addEventListener('click', () => openConv(+el.dataset.id));
        });
    }

    // ── Open conversation ─────────────────────────────────────
    async function openConv(convId) {
        try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch(e) {}
        if (window.location.hash !== `#chat-${convId}`) {
            history.pushState(null, '', `#chat-${convId}`);
        }
        activeConvId = convId;
        window.activeDmConvId = convId;

        // Ensure convs are loaded so we can find metadata
        if (!convs.length) {
            await loadConvs();
        }
        let c = convs.find(x => x.conv_id === convId);
        if (!c) {
            await loadConvs();
            c = convs.find(x => x.conv_id === convId);
        }
        if (!c) {
            c = { conv_id: convId, other: { id: 0, display_name: 'Chat #' + convId, email: '' }, unread: 0 };
        }
        c.unread = 0;
        updateBadge();
        renderConvs();

        // On mobile / compact mode → close sidebar so chat takes full screen
        if (window.innerWidth < 768 || window.kothaCompact) {
            if (window.kothaSidebarClose) window.kothaSidebarClose();
            const sidebar = document.getElementById('sidebar');
            if (sidebar) {
                sidebar.classList.add('-translate-x-full');
                sidebar.classList.remove('translate-x-0');
            }
            const bd = document.getElementById('sidebar-backdrop');
            if (bd) bd.classList.add('hidden');
        }

        renderedIds = new Set();        // reset dedup tracker for this conversation
        lastPollAt = 0;
        localStorage.setItem(LS.conv, convId);
        if (chatArea)   chatArea.style.display = 'flex';
        document.getElementById('dm-empty-state')?.classList.add('hidden');

        // Remove empty state from WhatsApp chat container if present
        const emptyState = document.getElementById('empty-state');
        if (emptyState) emptyState.remove();

        if (chatName) {
            chatName.innerHTML = `
                <div style="display:inline-flex;align-items:center;gap:6px">
                    <span>${esc(c.other.display_name)}</span>
                    <button id="dm-rename-btn" title="Rename contact (only visible to you)" style="background:transparent;border:none;cursor:pointer;font-size:12px;opacity:0.6;padding:2px 4px;border-radius:4px;transition:all .15s" onmouseenter="this.style.opacity='1';this.style.background='rgba(99,102,241,0.1)'" onmouseleave="this.style.opacity='0.6';this.style.background='transparent'">✏️</button>
                </div>
            `;
            document.getElementById('dm-rename-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                promptRename(c.other);
            });
        }
        if (chatAvatar) chatAvatar.innerHTML  = avatar(c.other, 38);
        const isOtherOnline = onlineUserIds.has(Number(c.other.id));
        if (chatStatus) {
            const emailHtml = c.other.email ? `<span style="font-size:11px;opacity:0.75;margin-right:6px">${esc(c.other.email)}</span>` : '';
            const onlineHtml = isOtherOnline 
                ? `<span style="color:#22c55e;font-weight:600;font-size:11px;display:inline-flex;align-items:center;gap:3px;"><span style="width:6px;height:6px;border-radius:50%;background:#22c55e;display:inline-block;"></span>online</span>` 
                : '';
            chatStatus.innerHTML = `${emailHtml}${onlineHtml}`;
        }
        if (chatMsgs)   chatMsgs.innerHTML = `<div style="text-align:center;color:#8696a0;font-size:12px;padding:24px">Loading…</div>`;
        if (typingEl)   typingEl.style.display = 'none';

        const r    = await fetch(`/api/dm/conversations/${convId}/messages`);
        const data = await r.json();
        const msgs = data.messages || data; // backward compat

        // Server tells us definitively which ID is "mine" — no race condition
        if (data.my_id) me = me || {};
        if (data.my_id) me.id = Number(data.my_id);

        if (chatMsgs) {
            chatMsgs.innerHTML = '';
            if (!msgs.length) {
                chatMsgs.innerHTML = `<div style="text-align:center;padding:40px 16px">
                    <div style="font-size:28px;margin-bottom:8px">👋</div>
                    <div style="font-size:13px;color:#8696a0">Send a message to start the conversation</div>
                </div>`;
            } else {
                let lastDate = '';
                msgs.forEach(m => {
                    m.sender_id = Number(m.sender_id);
                    if (m.created_at > lastPollAt) lastPollAt = m.created_at;
                    const d = new Date(m.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});
                    if (d !== lastDate) { appendDateDivider(d); lastDate = d; }
                    appendMsg(m);
                });
            }
        }
        scrollBottom();

        // Persist + restore draft
        localStorage.setItem(LS.conv, String(convId));
        if (chatInput) {
            chatInput.value = localStorage.getItem(LS.draft(convId)) || '';
            chatInput.dispatchEvent(new Event('input')); // Trigger toggle logic
            chatInput.focus();
        }
    }

    function closeConv(fromHash = false) {
        if (!fromHash && window.location.hash.startsWith('#chat-')) {
            window.location.hash = '';
            return;
        }
        activeConvId = null;
        window.activeDmConvId = null;
        if (chatArea) chatArea.style.display = 'none';
        document.getElementById('dm-empty-state')?.classList.remove('hidden');
        closeCtxMenu();
        localStorage.removeItem(LS.conv);
        if (window.innerWidth < 768 || window.kothaCompact) {
            if (window.kothaSidebarOpen) window.kothaSidebarOpen();
        }
    }

    // ── Date divider ──────────────────────────────────────────
    function appendDateDivider(label) {
        const dark = dk();
        const el = document.createElement('div');
        el.style.cssText = 'text-align:center;margin:12px 0';
        el.innerHTML = `<span style="display:inline-block;font-size:11px;font-weight:600;padding:4px 14px;border-radius:99px;background:${dark?'rgba(134,150,160,.15)':'rgba(0,0,0,.06)'};color:${dark?'#8696a0':'#667781'}">${esc(label)}</span>`;
        chatMsgs?.appendChild(el);
    }

    

    // ── Smooth Jump to Replied Message with Pulse Highlight ──
    window.dmScrollToMsg = function(msgId) {
        if (!msgId) return;
        const target = document.getElementById('dm-msg-' + msgId);
        if (!target) {
            if (typeof showToast === 'function') {
                showToast('Original message not found in view');
            }
            return;
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const bubble = target.querySelector('.dm-bubble') || target;
        bubble.classList.remove('dm-highlight-pulse');
        void bubble.offsetWidth; // Force CSS reflow to re-trigger pulse
        bubble.classList.add('dm-highlight-pulse');
        setTimeout(() => {
            bubble.classList.remove('dm-highlight-pulse');
        }, 1300);
    };

    // ── Context menu (delete & reply) ─────────────────────────
    function showCtxMenu(e, msg, isMe) {
        const msgId = typeof msg === 'object' ? msg.id : msg;
        closeCtxMenu();
        const dark = dk();
        contextMenu = document.createElement('div');
        contextMenu.id = 'dm-ctx-menu';
        contextMenu.style.cssText = `position:fixed;z-index:9999;background:${dark?'#233138':'#fff'};border-radius:12px;
            box-shadow:0 8px 32px rgba(0,0,0,${dark?'.4':'.15'});padding:6px;min-width:160px;
            border:1px solid ${dark?'#3b4a54':'#e5e7eb'}`;
        const isMobile = window.innerWidth <= 768;
        if (isMobile) {
            contextMenu.style.left = '50%';
            contextMenu.style.transform = 'translateX(-50%)';
            contextMenu.style.bottom = '100px';
            contextMenu.style.top = 'auto';
            contextMenu.style.width = '250px';
            contextMenu.style.boxShadow = '0 10px 40px rgba(0,0,0,0.3)';
            contextMenu.style.padding = '10px';
        } else {
            contextMenu.style.left = Math.min(e.clientX, window.innerWidth - 180) + 'px';
            contextMenu.style.top  = Math.min(e.clientY, window.innerHeight - 100) + 'px';
        }
        const actions = [
            { icon:'↩️', label:'Reply', fn: () => {
                const msgData = typeof msg === 'object' ? msg : null;
                if (msgData) {
                    const senderName = msgData.sender_id === me?.id ? 'You' : (msgData.display_name || 'User');
                    const previewBody = msgData.type === 'image' ? '📷 Photo' : msgData.type === 'audio' ? '🎤 Voice note' : msgData.type === 'video' ? '🎥 Video' : msgData.type === 'document' ? '📄 Document' : (msgData.body || '').substring(0, 140);
                    setReply(msgData.id, previewBody, msgData.type, senderName, msgData.sender_id);
                }
            }},
            { icon:'📋', label:'Copy',   fn: () => { const el=document.getElementById(`dm-msg-${msgId}`); navigator.clipboard?.writeText(el?.querySelector('.dm-bubble')?.textContent?.trim()||''); } },
        ];
        if (isMe) actions.push({ icon:'🗑️', label:'Delete', color:'#ef4444', fn: () => deleteMsg(msgId) });

        contextMenu.innerHTML = actions.map(a => `
            <div class="dm-ctx-item" data-fn="${a.label}" style="display:flex;align-items:center;gap:12px;padding:${isMobile ? '14px' : '9px 14px'};border-radius:8px;cursor:pointer;font-size:${isMobile ? '15px' : '13px'};font-weight:500;color:${a.color||(dark?'#e9edef':'#111827')}">
                <span style="font-size:${isMobile?'18px':'14px'}">${a.icon}</span><span>${a.label}</span>
            </div>`).join('');

        document.body.appendChild(contextMenu);
        contextMenu.querySelectorAll('.dm-ctx-item').forEach((el,i) => {
            el.addEventListener('mouseenter', () => el.style.background = dark?'rgba(255,255,255,.07)':'rgba(0,0,0,.04)');
            el.addEventListener('mouseleave', () => el.style.background = '');
            el.addEventListener('click', () => { actions[i].fn(); closeCtxMenu(); });
        });
        setTimeout(() => document.addEventListener('click', closeCtxMenu, {once:true}), 10);
    }
    function closeCtxMenu() {
        contextMenu?.remove();
        contextMenu = null;
    }

    async function deleteMsg(msgId) {
        const el = document.getElementById(`dm-msg-${msgId}`);
        const r  = await fetch(`/api/dm/messages/${msgId}`, {method:'DELETE'});
        if (r.ok && el) {
            const bubble = el.querySelector('.dm-bubble');
            if (bubble) {
                bubble.style.fontStyle = 'italic';
                bubble.style.opacity   = '0.6';
                bubble.style.cursor    = 'default';
                bubble.innerHTML       = '🚫 This message was deleted';
            }
        }
    }

    function scrollBottom() { if(chatMsgs) chatMsgs.scrollTop = chatMsgs.scrollHeight; }

    if (chatMsgs && scrollBottomBtn) {
        chatMsgs.addEventListener('scroll', () => {
            const distanceToBottom = chatMsgs.scrollHeight - chatMsgs.scrollTop - chatMsgs.clientHeight;
            if (distanceToBottom > 150) {
                scrollBottomBtn.classList.remove('opacity-0', 'pointer-events-none', 'translate-y-10');
            } else {
                scrollBottomBtn.classList.add('opacity-0', 'pointer-events-none', 'translate-y-10');
                if (scrollUnreadBadge) {
                    scrollUnreadBadge.classList.add('hidden');
                    scrollUnreadBadge.textContent = '0';
                }
            }
        });
        scrollBottomBtn.addEventListener('click', scrollBottom);
    }

    // ── Attachments & Pasting ─────────────────────────────────
    const attachBtn = document.getElementById('dm-attach-btn');
    const fileInput = document.getElementById('dm-file-input');
    
    let pendingAttachmentFile = null;
    const attachmentPreview = document.getElementById('dm-attachment-preview');
    const attachmentImg = document.getElementById('dm-attachment-img');
    const attachmentName = document.getElementById('dm-attachment-name');
    const attachmentClose = document.getElementById('dm-attachment-close');

    const attachMenu = document.getElementById('dm-attach-menu');
    const cameraInput = document.getElementById('dm-camera-input');

    attachBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        attachMenu?.classList.toggle('hidden');
        attachMenu?.classList.toggle('flex');
    });

    document.addEventListener('click', (e) => {
        if (!attachBtn?.contains(e.target) && !attachMenu?.contains(e.target)) {
            attachMenu?.classList.add('hidden');
            attachMenu?.classList.remove('flex');
        }
    });

    document.getElementById('dm-attach-camera-btn')?.addEventListener('click', () => {
        attachMenu?.classList.add('hidden');
        attachMenu?.classList.remove('flex');
        
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        if (isMobile) {
            cameraInput?.click();
        } else {
            openWebcamModal();
        }
    });

    let webcamStream = null;
    let webcamMirrored = true;
    let webcamFacingMode = 'user';
    const webcamModal = document.getElementById('dm-webcam-modal');
    const webcamVideo = document.getElementById('dm-webcam-video');
    const webcamLoader = document.getElementById('dm-webcam-loader');
    
    async function startWebcamStream() {
        if (webcamStream) {
            webcamStream.getTracks().forEach(track => track.stop());
        }
        if (webcamVideo) webcamVideo.classList.add('hidden');
        if (webcamLoader) webcamLoader.classList.remove('hidden');
        
        try {
            webcamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: webcamFacingMode }, audio: false });
            if (webcamVideo) {
                webcamVideo.srcObject = webcamStream;
                webcamVideo.style.transform = webcamMirrored ? 'scaleX(-1)' : 'scaleX(1)';
                webcamVideo.onloadedmetadata = () => {
                    webcamLoader?.classList.add('hidden');
                    webcamVideo.classList.remove('hidden');
                };
            }
        } catch (err) {
            console.warn('[Webcam Error]', err);
            alert("Could not access camera. Please ensure you have given permission or a camera is connected.");
            closeWebcamModal();
        }
    }

    async function openWebcamModal() {
        webcamModal?.classList.remove('hidden');
        
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            alert("Camera access is not supported by your browser or requires a secure HTTPS connection.");
            closeWebcamModal();
            return;
        }
        
        startWebcamStream();
    }
    
    document.getElementById('dm-webcam-mirror')?.addEventListener('click', () => {
        webcamMirrored = !webcamMirrored;
        if (webcamVideo) {
            webcamVideo.style.transform = webcamMirrored ? 'scaleX(-1)' : 'scaleX(1)';
        }
    });

    document.getElementById('dm-webcam-switch')?.addEventListener('click', () => {
        webcamFacingMode = webcamFacingMode === 'user' ? 'environment' : 'user';
        webcamMirrored = webcamFacingMode === 'user';
        startWebcamStream();
    });
    
    function closeWebcamModal() {
        webcamModal?.classList.add('hidden');
        if (webcamStream) {
            webcamStream.getTracks().forEach(track => track.stop());
            webcamStream = null;
        }
    }
    
    document.getElementById('dm-webcam-close')?.addEventListener('click', closeWebcamModal);
    
    document.getElementById('dm-webcam-capture')?.addEventListener('click', () => {
        if (!webcamVideo || !webcamStream) return;
        
        const canvas = document.createElement('canvas');
        canvas.width = webcamVideo.videoWidth;
        canvas.height = webcamVideo.videoHeight;
        const ctx = canvas.getContext('2d');
        
        if (webcamMirrored) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
        }
        
        ctx.drawImage(webcamVideo, 0, 0, canvas.width, canvas.height);
        
        canvas.toBlob((blob) => {
            if (blob) {
                Object.defineProperty(blob, 'name', { writable: true, value: `photo_${Date.now()}.jpg` });
                setAttachment(blob);
                closeWebcamModal();
            }
        }, 'image/jpeg', 0.9);
    });

    document.getElementById('dm-attach-gallery-btn')?.addEventListener('click', () => {
        attachMenu?.classList.add('hidden');
        attachMenu?.classList.remove('flex');
        fileInput?.click();
    });

    function setAttachment(file) {
        if (!file || !activeConvId) return;
        pendingAttachmentFile = file;
        if (attachmentName) attachmentName.textContent = file.name || 'Pasted Image';
        
        if (file.type.startsWith('image/') && attachmentImg) {
            const reader = new FileReader();
            reader.onload = e => { 
                attachmentImg.src = e.target.result; 
                attachmentImg.classList.remove('hidden'); 
            };
            reader.readAsDataURL(file);
        } else if (attachmentImg) {
            attachmentImg.classList.add('hidden');
        }
        
        attachmentPreview?.classList.remove('hidden');
        chatInput?.dispatchEvent(new Event('input')); // toggle send button
        chatInput?.focus();
    }

    function clearAttachment() {
        pendingAttachmentFile = null;
        attachmentPreview?.classList.add('hidden');
        if (attachmentImg) attachmentImg.src = '';
        if (fileInput) fileInput.value = '';
        chatInput?.dispatchEvent(new Event('input')); // toggle send button
    }

    attachmentClose?.addEventListener('click', clearAttachment);

    chatInput?.addEventListener('paste', e => {
        if (!activeConvId) return;
        const items = (e.clipboardData || e.originalEvent.clipboardData).items;
        for (let index in items) {
            const item = items[index];
            if (item.kind === 'file') {
                const blob = item.getAsFile();
                if (blob) {
                    e.preventDefault();
                    if (!blob.name || blob.name === 'image.png') {
                        Object.defineProperty(blob, 'name', { writable: true, value: `pasted_image_${Date.now()}.png` });
                    }
                    setAttachment(blob);
                    return; // Support one file at a time
                }
            }
        }
    });

    fileInput?.addEventListener('change', (e) => {
        if (e.target.files[0]) setAttachment(e.target.files[0]);
    });
    cameraInput?.addEventListener('change', (e) => {
        if (e.target.files[0]) setAttachment(e.target.files[0]);
    });

    async function uploadFile(file) {
        let fileType = 'document';
        const nameUpper = file.name.toUpperCase();
        const isSvg = nameUpper.endsWith('.SVG') || file.type === 'image/svg+xml';
        const isImage = file.type.startsWith('image/') || isSvg || nameUpper.endsWith('.JPG') || nameUpper.endsWith('.PNG') || nameUpper.endsWith('.JPEG') || nameUpper.endsWith('.WEBP') || nameUpper.endsWith('.GIF');

        if (isImage) {
            fileType = 'image';
            if (file.type.startsWith('image/') && !isSvg) {
                try { file = await compressImage(file, 0.7, 1200); } 
                catch(err) { console.warn('[compressImage error]', err); }
            }
        }
        else if (file.type.startsWith('audio/') || nameUpper.endsWith('.MP3') || nameUpper.endsWith('.WAV') || nameUpper.endsWith('.OGG') || nameUpper.endsWith('.M4A')) fileType = 'audio';
        else if (file.type.startsWith('video/') || nameUpper.endsWith('.MP4') || nameUpper.endsWith('.MOV') || nameUpper.endsWith('.MKV') || nameUpper.endsWith('.WEBM')) fileType = 'video';

        const fd = new FormData();
        fd.append('file', file);
        
        try {
            const r = await fetch('/api/dm/upload', { method: 'POST', body: fd });
            const data = await r.json();
            if (data.url) return { url: data.url, type: fileType };
            alert('Upload failed: ' + (data.error || 'unknown'));
        } catch(err) {
            console.error('Upload error', err);
            alert('Upload error');
        }
        return null;
    }

    async function send(ev, forcedType = 'text', forcedMediaUrl = null, fallbackBody = '') {
        // Handle pending attachment
        if (pendingAttachmentFile && !forcedMediaUrl) {
            const originalPlaceholder = chatInput.placeholder;
            chatInput.placeholder = 'Uploading media...';
            chatInput.disabled = true;
            if (chatSend) chatSend.style.opacity = '0.5';
            
            const file = pendingAttachmentFile;
            const caption = chatInput.value.trim();
            
            const uploadRes = await uploadFile(file);
            
            chatInput.placeholder = originalPlaceholder;
            chatInput.disabled = false;
            if (chatSend) chatSend.style.opacity = '1';
            chatInput.focus();
            
            if (uploadRes) {
                clearAttachment();
                return send(null, uploadRes.type, uploadRes.url, caption);
            }
            return;
        }

        let body = '';
        if (forcedType === 'text') {
            body = chatInput?.value.trim();
            if (!body && !forcedMediaUrl) return;

            const words = body.split(/\s+/).filter(Boolean).length;
            if (words > 300) {
                alert('⚠️ Message too long! Maximum limit is 300 words per message to prevent server slowdown.');
                return;
            }

            if (chatInput) {
                chatInput.value = '';
                chatInput.dispatchEvent(new Event('input')); // Trigger toggle logic
            }
            chatInput?.focus();
            localStorage.removeItem(LS.draft(activeConvId));
        } else {
            body = fallbackBody || chatInput?.value.trim() || '';
            if (chatInput) {
                chatInput.value = '';
                chatInput.dispatchEvent(new Event('input')); // Trigger toggle logic
            }
        }

        const convAtSend = activeConvId;

        if (socket?.connected) {
            socket.emit('dm:send', {conv_id: activeConvId, body, type: forcedType, media_url: forcedMediaUrl, reply_to_id: replyingTo?.id || null});
        } else {
            try {
                const r = await fetch(`/api/dm/conversations/${activeConvId}/messages`, {
                    method: 'POST',
                    headers: {'Content-Type':'application/json'},
                    body: JSON.stringify({body, type: forcedType, media_url: forcedMediaUrl, reply_to_id: replyingTo?.id || null}),
                });
                if (r.ok) {
                    const msg = await r.json();
                    msg.sender_id = Number(msg.sender_id);
                    appendMsg(msg);
                    scrollBottom();
                    const idx = convs.findIndex(c => c.conv_id === activeConvId);
                    if (idx >= 0) { convs[idx].last_msg = (forcedType === 'text' ? body : `[${forcedType}]`); convs[idx].last_at = msg.created_at; }
                    renderConvs();
                }
            } catch(e) { console.error('[DM send]', e); }
        }
    }

    chatSend?.addEventListener('click', (ev) => { send(ev); clearReply(); });
    chatInput?.addEventListener('keydown', e => { if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send();clearReply();} });

    // ── Reply helpers ─────────────────────────────────────────
    function setReply(id, body, type, senderName, senderId) {
        replyingTo = { id, body, type, sender_name: senderName, sender_id: senderId };
        if (replyNameEl) replyNameEl.textContent = senderName;
        if (replyBodyEl) replyBodyEl.textContent = body;
        replyPreview?.classList.remove('hidden');
        chatInput?.focus();
    }
    function clearReply() {
        replyingTo = null;
        replyPreview?.classList.add('hidden');
    }
    replyCloseBtn?.addEventListener('click', clearReply);

    let typingTimer;
    chatInput?.addEventListener('input', () => {
        saveDraft(); // persist what's typed (survives refresh)
        
        // Toggle Mic / Send buttons
        if (chatInput.value.trim().length > 0 || pendingAttachmentFile) {
            chatSend?.classList.remove('hidden');
            dmMicBtn?.classList.add('hidden');
        } else {
            chatSend?.classList.add('hidden');
            dmMicBtn?.classList.remove('hidden');
        }

        if(!socket?.connected||!activeConvId) return;
        socket.emit('dm:typing',{conv_id:activeConvId,typing:true});
        clearTimeout(typingTimer);
        typingTimer = setTimeout(()=>socket.emit('dm:typing',{conv_id:activeConvId,typing:false}),1500);
    });

    // ── Voice Recording Logic ─────────────────────────────────
    let mediaRecorder = null;
    let audioChunks = [];
    let recInterval = null;
    let recStartTime = 0;

    async function startRecording() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaRecorder = new MediaRecorder(stream);
            audioChunks = [];

            mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
            mediaRecorder.onstop = () => {
                stream.getTracks().forEach(track => track.stop());
            };

            mediaRecorder.start();
            dmRecOverlay.classList.remove('hidden');
            dmRecOverlay.classList.add('flex');
            
            recStartTime = Date.now();
            dmRecTime.textContent = '00:00';
            recInterval = setInterval(() => {
                const elapsed = Math.floor((Date.now() - recStartTime) / 1000);
                const m = String(Math.floor(elapsed / 60)).padStart(2, '0');
                const s = String(elapsed % 60).padStart(2, '0');
                dmRecTime.textContent = `${m}:${s}`;
            }, 1000);

        } catch (err) {
            console.error('Mic access denied or error:', err);
            alert('Could not access microphone.');
        }
    }

    function stopRecording(cancel = false) {
        if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
        
        clearInterval(recInterval);
        dmRecOverlay.classList.add('hidden');
        dmRecOverlay.classList.remove('flex');

        mediaRecorder.onstop = async () => {
            mediaRecorder.stream.getTracks().forEach(track => track.stop());
            
            if (!cancel && audioChunks.length > 0) {
                const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
                const file = new File([audioBlob], 'voice-message.webm', { type: 'audio/webm' });
                
                const formData = new FormData();
                formData.append('file', file);
                
                try {
                    const res = await fetch('/api/dm/upload', { method: 'POST', body: formData });
                    const data = await res.json();
                    if (data.url) {
                        send(null, 'audio', data.url, 'Voice Note');
                    } else {
                        alert('Upload failed: ' + (data.error || 'Unknown error'));
                    }
                } catch (e) {
                    console.error('Audio upload error:', e);
                    alert('Audio upload failed.');
                }
            }
            audioChunks = [];
        };

        mediaRecorder.stop();
    }

    dmMicBtn?.addEventListener('click', startRecording);
    dmRecCancel?.addEventListener('click', () => stopRecording(true));
    dmRecSend?.addEventListener('click', () => stopRecording(false));

    backBtn?.addEventListener('click', () => {
        closeConv();
        // On mobile, reopen sidebar to show conversation list
        if (window.innerWidth < 768 || window.kothaCompact) {
            if (window.kothaSidebarOpen) window.kothaSidebarOpen();
        }
    });

    // Clear all messages in conversation
    clearBtn?.addEventListener('click', async () => {
        if (!activeConvId) return;
        const c = convs.find(x => x.conv_id === activeConvId);
        const name = c?.other.display_name || 'this conversation';
        if (!confirm(`Clear all messages with ${name}? This cannot be undone.`)) return;

        const r = await fetch(`/api/dm/conversations/${activeConvId}/messages`, { method: 'DELETE' });
        if (r.ok) {
            if (chatMsgs) chatMsgs.innerHTML = `
                <div style="text-align:center;padding:40px 16px">
                    <div style="font-size:28px;margin-bottom:8px">🗑️</div>
                    <div style="font-size:13px;color:#8696a0">Chat cleared</div>
                </div>`;
            // Update conv list
            const idx = convs.findIndex(x => x.conv_id === activeConvId);
            if (idx >= 0) { convs[idx].last_msg = ''; convs[idx].last_at = 0; }
            renderConvs();
        }
    });

    // ── Email search ──────────────────────────────────────────
    async function doSearch() {
        if (window.__IS_GUEST__) {
            if (window.openAuthModal) {
                window.openAuthModal('Sign in with Google to search and send direct messages to other users!');
            }
            return;
        }
        const email = searchInput?.value.trim();
        if (!email) return;
        if (searchResult) searchResult.innerHTML = '<span style="font-size:11px;color:#8696a0">Searching…</span>';
        const r    = await fetch(`/api/dm/search?email=${encodeURIComponent(email)}`);
        if (r.status === 401 || r.status === 403) {
            if (window.openAuthModal) {
                window.openAuthModal('Sign in with Google to search and send direct messages to other users!');
            }
            return;
        }
        const data = await r.json();

        if (!data.user) {
            if (searchResult) searchResult.innerHTML = `<div class="text-[12px] text-red-500 font-medium py-2 px-1 text-center bg-red-50 dark:bg-red-950/20 rounded-xl mt-2 border border-red-100 dark:border-red-900/30">No user found with that email.</div>`;
            return;
        }
        const u = data.user;
        const div = document.createElement('div');
        div.className = "flex items-center gap-3 bg-white dark:bg-[#202c33] border border-gray-100 dark:border-gray-700/50 rounded-[16px] p-3 mt-3 shadow-sm transition-all hover:shadow-md";
        div.innerHTML = `
            ${avatar(u, 42)}
            <div class="flex-1 min-w-0">
                <div class="text-[14px] font-bold text-gray-900 dark:text-gray-100 truncate">${esc(u.display_name)}</div>
                <div class="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">${esc(u.email)}</div>
            </div>
            <button id="dm-start-chat-btn" class="bg-emerald-700 hover:bg-emerald-600 active:bg-emerald-800 text-white text-[12px] font-semibold py-1.5 px-4 rounded-xl shrink-0 transition-colors shadow-xs">
                Chat
            </button>
        `;
        if (searchResult) { searchResult.innerHTML = ''; searchResult.appendChild(div); }

        div.querySelector('#dm-start-chat-btn')?.addEventListener('click', async () => {
            const res  = await fetch('/api/dm/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:u.id})});
            const d    = await res.json();
            if(d.conv_id){
                if(!convs.find(c=>c.conv_id===d.conv_id)) convs.unshift({conv_id:d.conv_id,other:d.other,last_msg:'',last_at:0,unread:0});
                if(searchResult) searchResult.innerHTML='';
                if(searchInput)  searchInput.value='';
                renderConvs();
                openConv(d.conv_id);
            }
        });
    }

    searchBtn?.addEventListener('click', doSearch);
    searchInput?.addEventListener('keydown', e=>{ if(e.key==='Enter') doSearch(); });

    // ── Presence & Contact Rename ──────────────────────────────
    async function promptRename(other) {
        const currentName = other.display_name || '';
        const email = other.email || '';
        const newName = prompt(`Set Custom Nickname for ${email}:\n(Leave empty to reset to original name)`, currentName);
        if (newName === null) return;

        try {
            const res = await fetch(`/api/dm/contacts/${other.id}/nickname`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ nickname: newName.trim() })
            });
            const data = await res.json();
            if (data.ok) {
                other.display_name = data.display_name;
                const conv = convs.find(x => Number(x.other.id) === Number(other.id));
                if (conv) conv.other.display_name = data.display_name;
                renderConvs();
                if (activeConvId) openConv(activeConvId);
            } else {
                alert(data.error || 'Failed to rename contact');
            }
        } catch(err) {
            console.error('[promptRename]', err);
            alert('Error renaming contact');
        }
    }

    function setDot(uid, online) {
        uid = Number(uid);
        if (online) onlineUserIds.add(uid);
        else onlineUserIds.delete(uid);

        document.querySelectorAll(`.dm-dot-${uid}`).forEach(el => {
            el.style.background = online ? '#22c55e' : '#d1d5db';
        });
        if(chatStatus && activeConvId) {
            const c = convs.find(x=>x.conv_id===activeConvId);
            if(c && Number(c.other.id)===uid) {
                const emailHtml = c.other.email ? `<span style="font-size:11px;opacity:0.75;margin-right:6px">${esc(c.other.email)}</span>` : '';
                const onlineHtml = online 
                    ? `<span style="color:#22c55e;font-weight:600;font-size:11px;display:inline-flex;align-items:center;gap:3px;"><span style="width:6px;height:6px;border-radius:50%;background:#22c55e;display:inline-block;"></span>online</span>` 
                    : '';
                chatStatus.innerHTML = `${emailHtml}${onlineHtml}`;
            }
        }
    }

    function updateBadge() {
        const n = convs.reduce((s,c)=>s+(c.unread||0),0);
        const badges = document.querySelectorAll('.dm-unread-badge');
        badges.forEach(b => {
            b.textContent = n > 9 ? '9+' : n;
            b.classList.toggle('hidden', n === 0);
        });
    }

    // ── Polling fallback (when socket not connected) ──────────
    let lastPollAt = 0;
    let pollTimer  = null;
    let convPollTimer = null;

    // Poll the OPEN conversation for new messages — always runs (socket is a bonus,
    // not a requirement). appendMsg dedups by id so socket + poll never double up.
    function startPolling() {
        if (pollTimer) return;
        pollTimer = setInterval(async () => {
            if (!activeConvId) return;
            if (socket && socket.connected) return; // Skip polling if real-time socket is active
            try {
                const r    = await fetch(`/api/dm/conversations/${activeConvId}/messages?after=${lastPollAt}`);
                if (!r.ok) return;
                const data = await r.json();
                const all  = data.messages || data;
                let added = false, last = null;
                all.forEach(m => {
                    m.sender_id = Number(m.sender_id);
                    if (m.created_at > lastPollAt) lastPollAt = m.created_at;
                    if (msgIsNew(m)) { appendMsg(m); added = true; last = m; }
                });
                if (added) {
                    scrollBottom();
                    const idx = convs.findIndex(c => c.conv_id === activeConvId);
                    if (idx >= 0 && last) { convs[idx].last_msg = last.body; convs[idx].last_at = last.created_at; renderConvs(); }
                }
            } catch {}
        }, 2000);
    }

    // Poll the conversation LIST so incoming messages in other chats show up
    // (unread badge, preview, ordering) without a refresh.
    function startConvPolling() {
        if (convPollTimer) return;
        convPollTimer = setInterval(() => {
            if (!dmTab || dmTab.classList.contains('hidden')) return; // only when Messages tab visible
            if (activeConvId) return; // don't disrupt while reading a chat
            if (socket && socket.connected) return; // Skip polling if real-time socket is active
            loadConvs();
        }, 4000);
    }

    function msgIsNew(m) {
        return m.id == null || !renderedIds.has(m.id);
    }

    // ── External triggers ─────────────────────────────────────
    window.kothaShowDmTab = showDmTab;
    window.kothaShowChatsTab = showChatsTab;

    document.getElementById('btn-dm')?.addEventListener('click', () => {
        if(window.kothaSidebarOpen) window.kothaSidebarOpen();
        showDmTab();
    });
    document.getElementById('empty-dm-btn')?.addEventListener('click', () => {
        if(window.kothaSidebarOpen) window.kothaSidebarOpen();
        showDmTab();
    });

    // ── Snapshot the EXACT on-screen state right before leaving/refresh ──
    // Reads real DOM state so we never reopen a chat when the user was on the list.
    function persistState() {
        const onMessages = dmTab && !dmTab.classList.contains('hidden');
        localStorage.setItem(LS.view, onMessages ? 'messages' : 'chats');

        // On mobile the sidebar (conversation list) slides OVER the chat — if it's
        // visible, the user is looking at the list, not the conversation.
        const sidebar = document.getElementById('sidebar');
        const isMobile = window.innerWidth < 768;
        const sidebarShown = sidebar && !sidebar.classList.contains('-translate-x-full');
        const chatVisible = chatArea && chatArea.style.display === 'flex' && activeConvId;
        const inConversation = chatVisible && !(isMobile && sidebarShown);

        if (inConversation) localStorage.setItem(LS.conv, String(activeConvId));
        else                localStorage.removeItem(LS.conv);
        saveDraft();
    }
    window.addEventListener('pagehide', persistState);
    window.addEventListener('beforeunload', persistState);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') persistState();
    });

    // ── Lightbox (Image Viewer) ───────────────────────────────
    window.kothaOpenLightbox = function(src) {
        if (window.location.hash !== '#lightbox') {
            history.pushState(null, '', '#lightbox');
        }
        let overlay = document.getElementById('kotha-lightbox');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'kotha-lightbox';
            overlay.className = 'fixed inset-0 z-[9999] bg-black/95 flex items-center justify-center opacity-0 transition-opacity duration-200 backdrop-blur-sm cursor-zoom-out';
            overlay.onclick = function(e) {
                if (e.target === overlay || e.target.tagName === 'BUTTON' || e.target.closest('button')) {
                    window.kothaCloseLightbox();
                }
            };
            
            overlay.innerHTML = `
                <div class="absolute top-4 right-4 z-50">
                    <button onclick="window.kothaCloseLightbox()" class="text-white hover:text-gray-300 bg-black/50 hover:bg-black/80 rounded-full p-2 transition">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                    </button>
                </div>
                <img id="kotha-lightbox-img" src="" class="max-w-[95vw] max-h-[90vh] object-contain rounded-md shadow-2xl scale-95 transition-transform duration-200" style="user-select: none; touch-action: none;">
            `;
            document.body.appendChild(overlay);

            // Add Swipe to close
            let startY = 0;
            let currentY = 0;
            let isDragging = false;
            const img = document.getElementById('kotha-lightbox-img');
            
            img.addEventListener('touchstart', (e) => {
                if (e.touches.length > 1) return; // ignore pinch
                startY = e.touches[0].clientY;
                isDragging = true;
                img.style.transition = 'none';
                overlay.style.transition = 'none';
            }, {passive: true});

            img.addEventListener('touchmove', (e) => {
                if (!isDragging) return;
                currentY = e.touches[0].clientY;
                const deltaY = currentY - startY;
                
                // Resistance when dragging
                img.style.transform = `translateY(${deltaY}px) scale(1)`;
                const opacity = Math.max(0.4, 1 - Math.abs(deltaY) / window.innerHeight);
                overlay.style.backgroundColor = `rgba(0,0,0,${opacity * 0.95})`;
            }, {passive: true});

            img.addEventListener('touchend', (e) => {
                if (!isDragging) return;
                isDragging = false;
                const deltaY = currentY - startY;
                
                img.style.transition = 'transform 0.2s ease-out';
                overlay.style.transition = 'background-color 0.2s ease-out, opacity 0.2s ease-out';
                
                if (Math.abs(deltaY) > 100) {
                    // Swipe was long enough, close it
                    img.style.transform = `translateY(${deltaY > 0 ? window.innerHeight : -window.innerHeight}px) scale(0.9)`;
                    overlay.style.opacity = '0';
                    setTimeout(window.kothaCloseLightbox, 200);
                } else {
                    // Snap back
                    img.style.transform = 'translateY(0) scale(1)';
                    overlay.style.backgroundColor = 'rgba(0,0,0,0.95)';
                }
            });
        }
        
        const img = document.getElementById('kotha-lightbox-img');
        img.src = src;
        img.style.transform = '';
        overlay.style.backgroundColor = '';
        
        // Show
        overlay.style.display = 'flex';
        // Trigger reflow for animation
        overlay.offsetHeight; 
        overlay.classList.remove('opacity-0');
        img.classList.remove('scale-95');
        img.classList.add('scale-100');
    };

    window.kothaCloseLightbox = function(fromHash = false) {
        if (!fromHash && window.location.hash === '#lightbox') {
            history.back();
            return;
        }
        const overlay = document.getElementById('kotha-lightbox');
        if (overlay) {
            const img = document.getElementById('kotha-lightbox-img');
            overlay.classList.add('opacity-0');
            if (img) {
                img.classList.remove('scale-100');
                img.classList.add('scale-95');
                setTimeout(() => {
                    img.style.transform = '';
                    overlay.style.backgroundColor = '';
                }, 200);
            }
            setTimeout(() => { overlay.style.display = 'none'; }, 200);
        }
    };

    // ── Start ─────────────────────────────────────────────────
    init();

    window.addEventListener('hashchange', () => {
        const hash = window.location.hash;

        // 1. Always ensure lightbox closes if hash is not #lightbox
        if (hash !== '#lightbox') {
            if (document.getElementById('kotha-lightbox') && document.getElementById('kotha-lightbox').style.display !== 'none') {
                window.kothaCloseLightbox(true);
            }
        }

        // 2. Handle Chat Hash
        if (hash.startsWith('#chat-')) {
            const id = Number(hash.replace('#chat-', ''));
            if (id && id !== activeConvId) openConv(id);
        } else if (hash === '#lightbox') {
            // User is looking at a photo, do not alter chat state
        } else {
            // No hash or unrecognized hash -> close active chat
            if (activeConvId) {
                closeConv(true);
            }
        }
    });

    window.dmShowTab       = showDmTab;
    window.dmOpenConv      = openConv;
    window.dmIsConvActive  = () => !!activeConvId;
    window.dmActiveConvId  = () => activeConvId;
})();

// ── Global Audio Player Handlers ─────────────────────────────────────────
window.kothaToggleAudio = function(btn) {
    const wrapper = btn.closest('.kotha-audio-player');
    const audio = wrapper.querySelector('audio');
    const playIcon = wrapper.querySelector('.play-icon');
    const pauseIcon = wrapper.querySelector('.pause-icon');
    
    if (audio.paused) {
        document.querySelectorAll('.kotha-audio-player audio').forEach(a => {
            if (a !== audio && !a.paused) {
                a.pause();
                const w = a.closest('.kotha-audio-player');
                if(w) {
                    w.querySelector('.play-icon')?.classList.remove('hidden');
                    w.querySelector('.pause-icon')?.classList.add('hidden');
                }
            }
        });
        
        audio.play().then(() => {
            playIcon.classList.add('hidden');
            pauseIcon.classList.remove('hidden');
        }).catch(err => {
            console.error('Playback failed:', err);
            // Fallback for iOS/Safari WebM issues: alert user
            if(err.name === 'NotSupportedError') {
                alert('This audio format may not be supported by your current browser (iOS Safari).');
            }
        });
    } else {
        audio.pause();
        playIcon.classList.remove('hidden');
        pauseIcon.classList.add('hidden');
    }
};

window.kothaAudioLoaded = function(audio) {
    const wrapper = audio.closest('.kotha-audio-player');
    if (!wrapper) return;
    const timeEl = wrapper.querySelector('.audio-time');
    
    if (audio.duration && audio.duration !== Infinity && !isNaN(audio.duration)) {
        const d = Math.floor(audio.duration);
        const formattedTotal = `${Math.floor(d/60)}:${String(d%60).padStart(2,'0')}`;
        
        if (timeEl.querySelector('.current-time')) {
            timeEl.querySelector('.current-time').textContent = formattedTotal;
            timeEl.querySelector('.total-time').textContent = '';
            timeEl.querySelector('.time-separator').classList.add('hidden');
            timeEl.dataset.total = formattedTotal;
        } else {
            timeEl.textContent = formattedTotal;
        }
    }
};

window.kothaUpdateAudioTime = function(audio) {
    const wrapper = audio.closest('.kotha-audio-player');
    if (!wrapper) return;
    const timeEl = wrapper.querySelector('.audio-time');
    const slider = wrapper.querySelector('.audio-slider');
    
    let duration = audio.duration;
    if (duration === Infinity || isNaN(duration)) {
        duration = audio.currentTime + 1; // fallback
    }

    if (duration) {
        const pct = (audio.currentTime / duration) * 100 || 0;
        if(slider && document.activeElement !== slider) slider.value = pct;
    }
    
    const elapsed = Math.floor(audio.currentTime);
    const m = Math.floor(elapsed / 60);
    const s = String(elapsed % 60).padStart(2, '0');
    const formattedCurrent = `${m}:${s}`;
    
    if (timeEl) {
        const currEl = timeEl.querySelector('.current-time');
        const sepEl = timeEl.querySelector('.time-separator');
        const totalEl = timeEl.querySelector('.total-time');
        
        if (currEl && sepEl && totalEl && timeEl.dataset.total) {
            currEl.textContent = formattedCurrent;
            sepEl.classList.remove('hidden');
            totalEl.textContent = timeEl.dataset.total;
        } else {
            timeEl.textContent = formattedCurrent;
        }
    }
};

window.kothaSeekAudioNative = function(slider) {
    const wrapper = slider.closest('.kotha-audio-player');
    if (!wrapper) return;
    const audio = wrapper.querySelector('audio');
    
    if (audio.duration && audio.duration !== Infinity) {
        audio.currentTime = (slider.value / 100) * audio.duration;
        window.kothaUpdateAudioTime(audio);
    }
};

window.kothaAudioError = function(audio) {
    console.error('Audio failed to load', audio.src);
};

window.kothaAudioEnded = function(audio) {
    const wrapper = audio.closest('.kotha-audio-player');
    if (!wrapper) return;
    const playIcon = wrapper.querySelector('.play-icon');
    const pauseIcon = wrapper.querySelector('.pause-icon');
    const slider = wrapper.querySelector('.audio-slider');
    const timeEl = wrapper.querySelector('.audio-time');
    
    if(playIcon) playIcon.classList.remove('hidden');
    if(pauseIcon) pauseIcon.classList.add('hidden');
    if(slider) slider.value = 0;
    
    if(timeEl) {
        const currEl = timeEl.querySelector('.current-time');
        const sepEl = timeEl.querySelector('.time-separator');
        const totalEl = timeEl.querySelector('.total-time');
        
        if (audio.duration && audio.duration !== Infinity && timeEl.dataset.total) {
             if (currEl) {
                 currEl.textContent = timeEl.dataset.total;
                 sepEl.classList.add('hidden');
                 totalEl.textContent = '';
             } else {
                 timeEl.textContent = timeEl.dataset.total;
             }
        } else {
             if (currEl) currEl.textContent = '0:00';
             else timeEl.textContent = '0:00';
        }
    }
};// Auto-focus on typing
document.addEventListener('keydown', function(e) {
    const dmChatArea = document.getElementById('dm-chat-area');
    if (dmChatArea && dmChatArea.style.display !== 'none') {
        const input = document.getElementById('dm-input');
        if (input && document.activeElement !== input && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
            if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
                input.focus();
            }
        }
    }
});
