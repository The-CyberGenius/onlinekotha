(function () {
    const chatContainer = document.getElementById('ai-chat-container');
    const scrollArea = document.getElementById('chat-scroll-area');
    const bottomInput = document.getElementById('bottom-ai-input');
    const bottomSend = document.getElementById('bottom-ai-send');

    if (!bottomInput || !bottomSend || !chatContainer || !scrollArea) return;

    // Per-chat conversation tracking
    let conversationMap = {};   // { chatFolder: conversationId }
    let contactNameMap = {};   // { chatFolder: contactName }
    let activeChat = null;
    let _historyLoadSeq = 0;
    const activeStreams = new Map(); // chatFolder -> stream state while SSE is in-flight

    function isViewingChat(folder) {
        return Boolean(folder) && (window.currentChat ? window.currentChat === folder : activeChat === folder);
    }

    // Expose active conv ID for auth-init.js
    window.kothaGetActiveConvId = () => {
        const cur = window.currentChat || activeChat;
        return cur ? (conversationMap[cur] || null) : null;
    };

    // A socket echo can arrive after the next queued request starts.
    const localRequests = new Set();
    function rememberRequest(nonce) {
        localRequests.add(nonce);
        if (localRequests.size > 64) localRequests.delete(localRequests.values().next().value);
    }

    function stripHtmlTags(str) {
        if (!str) return '';
        if (typeof window.stripHtmlTags === 'function') return window.stripHtmlTags(str);
        return String(str)
            .replace(/<thought[\s\S]*?<\/thought>/gi, '')
            .replace(/<think[\s\S]*?<\/think>/gi, '')
            .replace(/<\/?(?:thought|think)[^>]*>/gi, '')
            .replace(/<(?!\/?(?:image|video|audio|sticker|document|file):)\/?[a-zA-Z][^>]*>/gi, '')
            .replace(/<\/?(?:[a-zA-Z]{1,10})?\s*$/g, '');
    }

    function _scrollToBottom() {
        if (!scrollArea) return;
        requestAnimationFrame(() => {
            scrollArea.scrollTop = scrollArea.scrollHeight;
        });
    }

    // Replies from this tab already render via SSE.
    document.addEventListener('ai:manual_message', (e) => {
        const data = e.detail;
        if (data.nonce && localRequests.has(data.nonce)) return;
        const message = data.message ?? data.content;
        if (typeof message !== 'string' || !message.trim()) return;
        if (data.chatFolder && isViewingChat(data.chatFolder)) {
            if (data.role === 'user') {
                appendUserBubble(message);
            } else {
                const cleanMsg = stripHtmlTags(message);
                if (!cleanMsg.trim()) return;
                const wrap = appendContactBubble(data.contactName || 'AI', Date.now());
                wrap.querySelector('.ai-response-text').innerHTML = (typeof window.kothaFormatAiText === 'function')
                    ? window.kothaFormatAiText(cleanMsg)
                    : ((typeof window.kothaLinkify === 'function') ? window.kothaLinkify(cleanMsg) : escapeHTML(cleanMsg));
                if (window.renderMathInElement) {
                    renderMathInElement(wrap, { delimiters: [{left: '$$', right: '$$', display: true}, {left: '$', right: '$', display: false}] });
                }
                if (window.hljs) {
                    wrap.querySelectorAll('pre code').forEach(b => hljs.highlightElement(b));
                }
            }
            _scrollToBottom();
        }
    });

    // Message queue — lets user send multiple messages while AI is still responding
    let msgQueue = [];     // { text, chat }[]
    let processing = false;  // true while one AI request is in-flight

    // Typewriter state (scoped strictly to the active visible chat)
    let typeQueue = '';
    let typeTimer = null;
    let typeTarget = null;
    let typeChatFolder = null;
    let typeCursor = null;
    let typeScrollArea = null;
    let streamFinished = false;
    let onTypewriterComplete = null;

    // ─────────────────────────────────────────────
    //  Dot FX Canvas — lightweight, stops when idle
    // ─────────────────────────────────────────────
    let _dc = null, _dx = null, _dd = [], _dId = null;
    let _dA = 0, _dOn = false;
    let _dcW = 0, _dcH = 0;
    let _dDPR = 1;
    let _focused = true;
    let _dSpeed = 1.0;

    function _dotInit() {
        if (_dc) return;
        _dc = document.createElement('canvas');
        _dc.id = 'dot-fx-canvas';
        _dc.style.cssText = 'position:sticky;top:0;left:0;width:100%;max-width:100%;pointer-events:none;z-index:-1;display:block;overflow:hidden;';
        _dx = _dc.getContext('2d');
        scrollArea.insertBefore(_dc, scrollArea.firstChild);
        _dotResize();
        new ResizeObserver(_dotResize).observe(scrollArea);
        // Redraw idle dots after dark mode toggle
        window.addEventListener('kotha-theme-change', () => {
            requestAnimationFrame(() => { if (!_dId) _dotDrawOnce(); });
        });

        // Smart visibility change and blur/focus management (Zero idle CPU)
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                if (_dId) { cancelAnimationFrame(_dId); _dId = null; }
            } else {
                if (_focused && (_dOn || _dA > 0.01)) {
                    if (!_dId) _dId = requestAnimationFrame(_dotLoop);
                }
            }
        });

        window.addEventListener('blur', () => {
            _focused = false;
            if (_dId) { cancelAnimationFrame(_dId); _dId = null; }
        });

        window.addEventListener('focus', () => {
            _focused = true;
            if (document.visibilityState !== 'hidden' && (_dOn || _dA > 0.01)) {
                if (!_dId) _dId = requestAnimationFrame(_dotLoop);
            }
        });
    }

    function _dotResize() {
        if (!_dc) return;
        const isMobile = window.innerWidth < 768;
        _dDPR = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);

        _dcW = scrollArea.clientWidth || window.innerWidth;
        _dcH = scrollArea.clientHeight || window.innerHeight;

        _dc.width = Math.ceil(_dcW * _dDPR);
        _dc.height = Math.ceil(_dcH * _dDPR);
        _dc.style.width = _dcW + 'px';
        _dc.style.height = _dcH + 'px';
        _dc.style.marginBottom = '-' + _dcH + 'px';
        _dx.setTransform(_dDPR, 0, 0, _dDPR, 0, 0);

        const numParticles = isMobile ? 35 : 65;
        _dd = [];
        for (let i = 0; i < numParticles; i++) {
            _dd.push({
                x: Math.random() * _dcW,
                y: Math.random() * _dcH,
                vx: (Math.random() - 0.5) * 0.45,
                vy: (Math.random() - 0.5) * 0.45,
                radius: 1.1 + Math.random() * 1.5,
                phase: Math.random() * Math.PI * 2,
                pulseSpeed: 1.2 + Math.random() * 1.8,
                hue: Math.random() * 360,
                bx: 0,
                by: 0
            });
        }
        _dotDrawOnce();
        if (!_dId && _focused && (_dOn || _dA > 0.01)) _dId = requestAnimationFrame(_dotLoop);
    }

    function _dotDrawOnce() {
        _dotDraw(_dA, performance.now() / 1000);
    }

    function _dotStart() {
        if (!_dc) _dotInit();
        _dOn = true;
        if (!_dId && _focused && document.visibilityState !== 'hidden') {
            _dId = requestAnimationFrame(_dotLoop);
        }
    }
    function _dotStop() { _dOn = false; }

    function _dotLoop(ts) {
        _dId = null;
        if (!_dx) return;

        const t = ts / 1000;

        // Smoothly interpolate speed multiplier
        _dSpeed += ((_dOn ? 2.0 : 1.0) - _dSpeed) * 0.065;

        const hasBlast = _dd.some(d => (d.bx && Math.abs(d.bx) > 0.05) || (d.by && Math.abs(d.by) > 0.05));

        _dA += ((_dOn ? 1 : 0) - _dA) * 0.045;
        _dotDraw(_dA, t);

        if (_focused && document.visibilityState !== 'hidden' && (_dOn || _dA > 0.01 || hasBlast || Math.abs(_dSpeed - 1.0) > 0.02)) {
            _dId = requestAnimationFrame(_dotLoop);
        }
    }

    function _dotDraw(alpha, t) {
        if (!_dx || !_dc || _dd.length === 0) return;
        const dk = document.documentElement.classList.contains('dark');
        const isMobile = window.innerWidth < 768;
        _dx.clearRect(0, 0, _dcW, _dcH);

        // 1. Update positions & Wrap bounds
        for (const d of _dd) {
            if (d.bx) {
                d.bx *= 0.92;
                if (Math.abs(d.bx) < 0.05) d.bx = 0;
            }
            if (d.by) {
                d.by *= 0.92;
                if (Math.abs(d.by) < 0.05) d.by = 0;
            }

            // Apply minor organic Brownian drift to velocities
            d.vx += (Math.random() - 0.5) * 0.018;
            d.vy += (Math.random() - 0.5) * 0.018;

            // Clamp velocity to keep drift smooth and readable
            const maxDrift = 0.55;
            const speed = Math.hypot(d.vx, d.vy);
            if (speed > maxDrift) {
                d.vx = (d.vx / speed) * maxDrift;
                d.vy = (d.vy / speed) * maxDrift;
            }

            d.x += d.vx * _dSpeed + (d.bx || 0);
            d.y += d.vy * _dSpeed + (d.by || 0);

            if (d.x < -15) d.x = _dcW + 15;
            if (d.x > _dcW + 15) d.x = -15;
            if (d.y < -15) d.y = _dcH + 15;
            if (d.y > _dcH + 15) d.y = -15;
        }

        // 2. Draw Constellation Connecting Lines
        const maxDist = isMobile ? 75 : 95;
        _dx.lineWidth = 0.55;
        for (let i = 0; i < _dd.length; i++) {
            const p1 = _dd[i];
            for (let j = i + 1; j < _dd.length; j++) {
                const p2 = _dd[j];
                const dx = p1.x - p2.x;
                const dy = p1.y - p2.y;
                const dist = Math.hypot(dx, dy);
                if (dist < maxDist) {
                    const lineAlpha = (1 - dist / maxDist) * (dk ? 0.09 : 0.16);
                    if (lineAlpha > 0.01) {
                        _dx.beginPath();
                        _dx.moveTo(p1.x, p1.y);
                        _dx.lineTo(p2.x, p2.y);
                        if (dk) {
                            _dx.strokeStyle = `rgba(148, 163, 184, ${lineAlpha})`;
                        } else {
                            _dx.strokeStyle = `rgba(17, 18, 20, ${lineAlpha * 0.7})`;
                        }
                        _dx.stroke();
                    }
                }
            }
        }

        // 3. Draw Particles with pulse & glow (Studio Graphite + faint Pine Emerald)
        for (const d of _dd) {
            const pulse = 0.5 + 0.5 * Math.sin(t * d.pulseSpeed + d.phase);
            const r = d.radius + pulse * 0.5 + (_dOn ? 0.35 : 0);

            _dx.beginPath();
            _dx.arc(d.x, d.y, r, 0, Math.PI * 2);

            const isEmerald = Math.round(d.hue) % 4 === 0;
            if (dk) {
                const hsla = isEmerald
                    ? `hsla(158, 65%, 62%, ${0.28 + 0.2 * pulse})`
                    : `hsla(215, 14%, 76%, ${0.20 + 0.16 * pulse})`;
                _dx.fillStyle = hsla;
                _dx.fill();

                if (_dOn) {
                    _dx.beginPath();
                    _dx.arc(d.x, d.y, r * 2.5, 0, Math.PI * 2);
                    _dx.fillStyle = isEmerald
                        ? `hsla(158, 65%, 62%, ${0.07 + 0.04 * pulse})`
                        : `hsla(215, 14%, 76%, ${0.04 + 0.03 * pulse})`;
                    _dx.fill();
                }
            } else {
                const hsla = isEmerald
                    ? `hsla(162, 74%, 26%, ${0.34 + 0.16 * pulse})`
                    : `hsla(218, 14%, 28%, ${0.26 + 0.14 * pulse})`;
                _dx.fillStyle = hsla;
                _dx.fill();

                if (_dOn) {
                    _dx.beginPath();
                    _dx.arc(d.x, d.y, r * 2.5, 0, Math.PI * 2);
                    _dx.fillStyle = isEmerald
                        ? `hsla(162, 74%, 26%, ${0.08 + 0.04 * pulse})`
                        : `hsla(218, 14%, 28%, ${0.05 + 0.03 * pulse})`;
                    _dx.fill();
                }
            }
        }
    }

    function _triggerTextBlast() {
        if (!_dc || !_dx || _dd.length === 0) return;

        // Gentle, smooth speed wave on message send instead of physical push
        _dSpeed = 3.6;

        if (!_dId) {
            _dId = requestAnimationFrame(_dotLoop);
        }
    }

    // ─────────────────────────────────────────────
    //  Typewriter engine
    // ─────────────────────────────────────────────
    function resetTypewriterForSwitch(nextChatFolder) {
        if (typeChatFolder && typeChatFolder === nextChatFolder) return;
        if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
        if (typeCursor) { typeCursor.remove(); typeCursor = null; }
        const stream = typeChatFolder ? activeStreams.get(typeChatFolder) : null;
        if (stream) {
            stream.typingEl = null;
            stream.responseBubble = null;
            stream.backgroundDetached = true;
        }
        typeQueue = '';
        typeTarget = null;
        typeChatFolder = null;
        typeScrollArea = null;
        streamFinished = false;
        onTypewriterComplete = null;
    }

    window.kothaOnChatSwitch = function (nextChatFolder) {
        activeChat = nextChatFolder || null;
        resetTypewriterForSwitch(nextChatFolder || null);
        chatContainer.querySelectorAll('[data-ai-chat]').forEach((el) => {
            if (el.dataset.aiChat !== nextChatFolder) el.remove();
        });
    };

    function startTypewriter(targetEl, scrollEl, chatFolder) {
        typeQueue = '';
        typeTarget = targetEl;
        typeChatFolder = chatFolder || getActiveChat();
        typeScrollArea = scrollEl;
        streamFinished = false;
        typeCursor = document.createElement('span');
        typeCursor.className = 'ai-cursor-blink';
        typeCursor.textContent = '▎';
        targetEl.after(typeCursor);
    }

    function feedTypewriter(text, chatFolder) {
        if (chatFolder && typeChatFolder !== chatFolder) return;
        typeQueue += text;
        if (!typeTimer) drainQueue();
    }

    function drainQueue() {
        if (!typeTarget || !typeTarget.isConnected || (typeChatFolder && !isViewingChat(typeChatFolder))) {
            if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
            resetTypewriterForSwitch('__detached__');
            return;
        }
        if (typeQueue.length === 0) {
            typeTimer = null;
            if (streamFinished) cleanupTypewriter();
            return;
        }
        const chunk = typeQueue.slice(0, Math.random() > 0.7 ? 3 : 1);
        typeQueue = typeQueue.slice(chunk.length);
        typeTarget.textContent += chunk;
        if (typeScrollArea && isViewingChat(typeChatFolder)) {
            const isNearBottom = typeScrollArea.scrollHeight - typeScrollArea.scrollTop - typeScrollArea.clientHeight < 150;
            if (isNearBottom) {
                typeScrollArea.scrollTop = typeScrollArea.scrollHeight;
            }
        }
        typeTimer = setTimeout(drainQueue, 15 + Math.random() * 15);
    }

    function finishStream(chatFolder) {
        if (chatFolder && typeChatFolder !== chatFolder) return;
        streamFinished = true;
        if (!typeTimer && typeQueue.length === 0) cleanupTypewriter();
    }

    function cleanupTypewriter() {
        if (typeCursor) { typeCursor.remove(); typeCursor = null; }
        if (typeScrollArea && typeChatFolder && isViewingChat(typeChatFolder)) {
            const isNearBottom = typeScrollArea.scrollHeight - typeScrollArea.scrollTop - typeScrollArea.clientHeight < 150;
            if (isNearBottom) typeScrollArea.scrollTop = typeScrollArea.scrollHeight;
        }
        typeTarget = null;
        typeChatFolder = null;
        typeScrollArea = null;
        updateSendBtn();
        if (onTypewriterComplete) {
            const cb = onTypewriterComplete;
            onTypewriterComplete = null;
            cb();
        }
    }

    function stopTypewriterInstantly() {
        if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
        if (typeTarget && typeTarget.isConnected && typeChatFolder && isViewingChat(typeChatFolder) && typeQueue.length > 0) {
            typeTarget.textContent += typeQueue;
        }
        typeQueue = '';
        cleanupTypewriter();
    }

    // ─────────────────────────────────────────────
    //  Helpers
    // ─────────────────────────────────────────────
    function getActiveChat() { return window.currentChat || null; }
    function getCurrentConvId() { return activeChat ? (conversationMap[activeChat] || null) : null; }
    function getContactName() { return activeChat ? (contactNameMap[activeChat] || '') : ''; }

    let _sendBtnRaf = null;
    function updateSendBtn() {
        document.getElementById('bottom-ai-bar')?.classList.toggle('has-ai-draft', Boolean(bottomInput.value.trim()));
        if (_sendBtnRaf) return; // debounce via rAF — max once per frame
        _sendBtnRaf = requestAnimationFrame(() => {
            _sendBtnRaf = null;
            const hasText = bottomInput.value.trim().length > 0;
            bottomSend.disabled = !hasText;
            bottomSend.style.opacity = !hasText ? '0.4' : '1';
        });
    }
    // Single 'input' event covers typing, paste, autocomplete — no need for keyup/change/etc.
    bottomInput.addEventListener('input', updateSendBtn);
    bottomInput.addEventListener('focus', updateSendBtn);

    // Pause dot canvas during active typing to eliminate lag
    let _typingPauseTimer = null;
    bottomInput.addEventListener('input', () => {
        if (_dId && !_dOn) { cancelAnimationFrame(_dId); _dId = null; } // pause idle animation while typing
        clearTimeout(_typingPauseTimer);
        _typingPauseTimer = setTimeout(() => {
            // Resume idle dots after user stops typing for 500ms
            if (!_dId && _focused && _dA > 0.01) _dId = requestAnimationFrame(_dotLoop);
        }, 500);
    });

    bottomInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) { e.preventDefault(); handleSend(); }
    });
    bottomSend.addEventListener('click', () => {
        if (bottomInput.value.trim()) handleSend();
    });
    bottomSend.addEventListener('touchend', (e) => {
        e.preventDefault();
        if (bottomInput.value.trim()) handleSend();
    });

    // ─────────────────────────────────────────────
    //  Identity — sole source of truth
    //  Called every time a chat is opened.
    //  Shows the "Which person are you?" modal whenever
    //  user_participant is not yet saved (or is stale).
    // ─────────────────────────────────────────────
    let _starterSeq = 0;
    const _starterCache = {};
    const starterPref = document.getElementById('starter-pref');
    const prefKey = 'kotha_show_starters_v1';
    let showStarters = true;
    try { showStarters = localStorage.getItem(prefKey) !== '0'; } catch (_) {}
    const options = document.getElementById('sidebar-options');
    const optionsBtn = document.getElementById('sidebar-options-btn');
    function setOptions(open) {
        options.hidden = !open;
        optionsBtn.setAttribute('aria-expanded', String(open));
    }
    if (options && optionsBtn) {
        optionsBtn.addEventListener('click', () => setOptions(options.hidden));
        // An inline panel, not a popover. Only the disclosure and Escape close it.
        document.addEventListener('keydown', event => {
            if (!options.hidden && event.key === 'Escape' && !event.defaultPrevented &&
                (options.contains(event.target) || event.target === optionsBtn)) {
                setOptions(false);
                optionsBtn.focus();
            }
        });
    }
    function setStarters(enabled, persist = true) {
        showStarters = enabled;
        if (starterPref) starterPref.checked = enabled;
        if (persist) {
            try { localStorage.setItem(prefKey, enabled ? '1' : '0'); } catch (_) {}
        }
        window.kothaRenderStarterChips(enabled ? window.currentChat : null);
    }
    if (starterPref) {
        starterPref.checked = showStarters;
        starterPref.addEventListener('change', () => setStarters(starterPref.checked));
    }
    window.addEventListener('storage', event => {
        if (event.key === prefKey || event.key === null) setStarters(event.newValue !== '0', false);
    });

    function renderStarterButtons(container, prompts, labelText) {
        const bottomInput = document.getElementById('bottom-ai-input');
        if (!container || !Array.isArray(prompts) || prompts.length === 0) {
            if (container) {
                container.innerHTML = '';
                container.classList.add('hidden');
            }
            return;
        }
        container.innerHTML = '';

        if (labelText) {
            const tag = document.createElement('span');
            tag.className = 'shrink-0 text-[10.5px] font-bold uppercase tracking-wider px-1.5 select-none whitespace-nowrap kotha-starter-label';
            tag.textContent = labelText;
            container.appendChild(tag);
        }

        prompts.forEach(pText => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'shrink-0 px-3 py-1 rounded-full text-[11.5px] font-semibold border shadow-2xs transition cursor-pointer whitespace-nowrap active:scale-95 kotha-starter-chip';
            chip.textContent = pText;
            chip.onclick = () => {
                if (bottomInput) {
                    bottomInput.value = pText;
                    bottomInput.dispatchEvent(new Event('input', { bubbles: true }));
                    bottomInput.focus({ preventScroll: true });
                }
            };
            container.appendChild(chip);
        });

        const dismiss = document.createElement('button');
        dismiss.type = 'button';
        dismiss.title = 'Hide suggestions';
        dismiss.setAttribute('aria-label', 'Hide suggestions');
        dismiss.className = 'shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer text-xs';
        dismiss.innerHTML = '&times;';
        dismiss.onclick = () => { setStarters(false); bottomInput?.focus({ preventScroll: true }); };
        container.appendChild(dismiss);
        container.hidden = false;

        container.classList.remove('hidden');
    }

    window.kothaRenderStarterChips = function (chatFolder) {
        if (chatFolder && window.currentChat && window.currentChat !== chatFolder) return;
        const container = document.getElementById('ai-starter-chips');
        const seq = ++_starterSeq;
        if (container) container.hidden = true;
        if (!showStarters || !container || !chatFolder || chatFolder === '__global__') {
            if (container) {
                container.innerHTML = '';
                container.classList.add('hidden');
            }
            return;
        }
        const isSample = chatFolder === 'sample_demo' || (window.__SAMPLE_CHAT_DATA__ && chatFolder === window.__SAMPLE_CHAT_DATA__.name);

        if (chatFolder === 'kotha_assistant') {
            renderStarterButtons(container, [
                'How do I export a WhatsApp chat?',
                'What does Chat Wrapped show?',
                'Is my uploaded chat private?'
            ], 'Help:');
            return;
        }

        if (isSample) {
            renderStarterButtons(container, [
                'Remember our coffee run?',
                'What was my worst habit according to you?',
                'What were our Friday night plans?'
            ], 'Highlights:');
            return;
        }

        // Hide immediately while analyzing this specific conversation's real highlights
        container.innerHTML = '';
        container.classList.add('hidden');

        const contactKey = `${chatFolder}:${contactNameMap[chatFolder] || ''}`;
        if (Array.isArray(_starterCache[contactKey])) {
            renderStarterButtons(container, _starterCache[contactKey], 'From chat:');
            return;
        }

        fetch(`/api/ai/suggestions?chat=${encodeURIComponent(chatFolder)}`, { credentials: 'same-origin' })
            .then(r => (r.ok ? r.json() : null))
            .then(data => {
                if (seq !== _starterSeq) return;
                if (window.currentChat && window.currentChat !== chatFolder) return;
                const list = (data && Array.isArray(data.suggestions)) ? data.suggestions.filter(Boolean).slice(0, 3) : [];
                _starterCache[contactKey] = list;
                renderStarterButtons(container, list, 'From chat:');
            })
            .catch(() => {
                if (seq === _starterSeq) container.classList.add('hidden');
            });
    };

    window.ensureIdentity = async function (chatFolder, forceShow = false) {
        if (chatFolder === '__global__') {
            window.kothaRenderStarterChips(null);
            return true;
        }
        if (chatFolder === 'sample_demo' || (window.__SAMPLE_CHAT_DATA__ && chatFolder === window.__SAMPLE_CHAT_DATA__.name)) {
            const sample = window.__SAMPLE_CHAT_DATA__ || { myName: 'Alex', contactName: 'Sarah', messages: [] };
            if (!forceShow) {
                const chosenMe = sample.myName || 'Alex';
                const chosenOther = sample.contactName || (chosenMe === 'Sarah' ? 'Alex' : 'Sarah');
                contactNameMap[chatFolder] = chosenOther;
                if (typeof window.kothaSetMyName === 'function') {
                    window.kothaSetMyName(chosenMe, chosenOther, { chatFolder, participants: ['Alex', 'Sarah'], isGroup: false });
                }
                window.kothaRenderStarterChips(chatFolder);
                return true;
            }
        }
        if (chatFolder === 'kotha_assistant') {
            contactNameMap['kotha_assistant'] = 'Kotha Assistant';
            if (typeof window.kothaSetMyName === 'function') {
                const uName = (window.__USER__ && (window.__USER__.display_name || window.__USER__.email?.split('@')[0])) || 'You';
                window.kothaSetMyName(uName, 'Kotha Assistant');
            }
            if (typeof window.kothaRenderStarterChips === 'function') window.kothaRenderStarterChips(chatFolder);
            return true;
        }
        try {
            const isSampleLocal = chatFolder === 'sample_demo' || (window.__SAMPLE_CHAT_DATA__ && chatFolder === window.__SAMPLE_CHAT_DATA__.name);
            let data;
            if (isSampleLocal) {
                const sample = window.__SAMPLE_CHAT_DATA__ || { myName: 'Alex', contactName: 'Sarah', messages: [] };
                const counts = { Alex: 0, Sarah: 0 };
                (sample.messages || []).forEach(m => { if (m && m.sender) counts[m.sender] = (counts[m.sender] || 0) + 1; });
                data = {
                    participants: ['Alex', 'Sarah'],
                    isGroup: false,
                    userParticipant: sample.myName || 'Alex',
                    requiresSelection: false,
                    participantStats: counts
                };
            } else {
                const resp = await fetch(`/api/ai/chat/${encodeURIComponent(chatFolder)}/identity`);
                if (!resp.ok) {
                    console.error('[IDENTITY] Identity API failed:', resp.status);
                    return false;
                }
                data = await resp.json();
            }
            if (window.currentChat && window.currentChat !== chatFolder) return false;

            if (!data.requiresSelection && !forceShow && data.userParticipant) {
                // Identity already stored and valid — sync it to the rendering engine
                const savedUser = data.userParticipant;
                const otherPerson = data.isGroup ? 'Group' : ((data.participants || []).find(p => p !== savedUser) || null);
                if (savedUser && typeof window.kothaSetMyName === 'function') {
                    window.kothaSetMyName(savedUser, otherPerson, { chatFolder, participants: data.participants, isGroup: data.isGroup });
                }
                if (otherPerson) contactNameMap[chatFolder] = otherPerson;
                window.kothaRenderStarterChips(chatFolder);
                return true;
            }

            // Need to ask the user — show the identity modal
            const participants = data.participants || [];
            if (participants.length === 0) return true; // nothing to choose from

            const stats = data.participantStats || {};

            return new Promise((resolve) => {
                const modal = document.getElementById('identity-modal');
                const container = document.getElementById('identity-cards-container');
                const contBtn = document.getElementById('identity-continue-btn');
                const cancelBtn = document.getElementById('identity-cancel-btn');
                const closeIcon = document.getElementById('identity-close-icon');
                if (!modal || !container || !contBtn) { resolve(false); return; }

                // Always allow cancel/close button
                if (cancelBtn) cancelBtn.style.display = 'block';
                if (closeIcon) closeIcon.style.display = 'flex'; // ALWAYS show close icon per user request

                let selectedId = null;

                // ── Build participant cards ──
                const searchWrap = document.getElementById('identity-search-wrap');
                const searchInput = document.getElementById('identity-search-input');
                container.innerHTML = '';
                container.scrollTop = 0;
                if (searchWrap && searchInput) {
                    searchInput.value = '';
                    if (participants.length > 5) {
                        searchWrap.classList.remove('hidden');
                        searchInput.oninput = () => {
                            const q = searchInput.value.trim().toLowerCase();
                            container.querySelectorAll('.identity-card').forEach(c => {
                                const n = (c.getAttribute('data-name') || '').toLowerCase();
                                c.style.display = (!q || n.includes(q)) ? 'flex' : 'none';
                            });
                        };
                    } else {
                        searchWrap.classList.add('hidden');
                        searchInput.oninput = null;
                    }
                }
                participants.forEach((name) => {
                    const msgCount = stats[name] || 0;
                    const initial = name.charAt(0).toUpperCase();

                    const card = document.createElement('div');
                    card.className = 'identity-card kotha-identity-card p-3 rounded-[24px] transition-all cursor-pointer flex items-center justify-between gap-3 active:scale-[0.98] border-2 border-transparent';
                    card.setAttribute('data-name', name);

                    card.innerHTML = `
                        <div class="flex items-center gap-3 min-w-0">
                            <div class="w-12 h-12 rounded-full kotha-identity-avatar flex items-center justify-center font-bold text-[18px] shrink-0 shadow-sm">
                                ${escapeHTML(initial)}
                            </div>
                            <div class="min-w-0 flex flex-col justify-center">
                                <p class="text-[15px] font-extrabold truncate leading-tight kotha-identity-name">${escapeHTML(name)}</p>
                                <p class="text-[12px] font-semibold mt-0.5 leading-tight kotha-identity-meta">${msgCount > 0 ? msgCount.toLocaleString() + ' msgs' : 'Participant'}</p>
                            </div>
                        </div>
                        <div class="radio-icon kotha-identity-radio transition-colors mr-1">
                            <svg class="unselected-svg w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><circle cx="12" cy="12" r="10"></circle></svg>
                            <svg class="selected-svg w-6 h-6 hidden kotha-identity-check" fill="currentColor" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15l-5-5 1.41-1.41L11 14.17l7.59-7.59L20 8l-9 9z" clip-rule="evenodd"></path></svg>
                        </div>
                    `;

                    card.addEventListener('click', () => {
                        // Deselect all
                        container.querySelectorAll('.identity-card').forEach(c => {
                            c.classList.remove('is-selected', 'shadow-sm');
                            c.classList.add('border-transparent');
                            c.querySelector('.unselected-svg').classList.remove('hidden');
                            c.querySelector('.selected-svg').classList.add('hidden');
                        });
                        // Select this one
                        card.classList.remove('border-transparent');
                        card.classList.add('is-selected', 'shadow-sm');
                        card.querySelector('.unselected-svg').classList.add('hidden');
                        card.querySelector('.selected-svg').classList.remove('hidden');

                        selectedId = name;
                        contBtn.disabled = false;
                    });

                    container.appendChild(card);
                });

                // ── Show modal ──
                contBtn.disabled = true;
                contBtn.innerText = 'Continue';
                modal.classList.remove('hidden');
                requestAnimationFrame(() => {
                    modal.querySelector('.transform')?.classList.remove('scale-95', 'opacity-0');
                    modal.querySelector('.transform')?.classList.add('scale-100', 'opacity-100');
                });

                const closeModal = (result) => {
                    const inner = modal.querySelector('.transform');
                    if (inner) {
                        inner.classList.remove('scale-100', 'opacity-100');
                        inner.classList.add('scale-95', 'opacity-0');
                    }
                    setTimeout(() => {
                        modal.classList.add('hidden');
                        resolve(result);
                    }, 300);
                };

                contBtn.onclick = async () => {
                    if (!selectedId) return;
                    contBtn.disabled = true;
                    contBtn.innerText = 'Saving…';

                    try {
                        // For 1-on-1: The other person = the first participant that is NOT the selected user
                        // For Group: Do not assume a single participant; use "Group" context
                        const aiParticipant = data.isGroup 
                            ? "Group" 
                            : (participants.find(p => p !== selectedId) || selectedId);

                        const isSampleLocal = chatFolder === 'sample_demo' || (window.__SAMPLE_CHAT_DATA__ && chatFolder === window.__SAMPLE_CHAT_DATA__.name);
                        if (isSampleLocal) {
                            if (window.__SAMPLE_CHAT_DATA__) {
                                window.__SAMPLE_CHAT_DATA__.myName = selectedId;
                                window.__SAMPLE_CHAT_DATA__.contactName = aiParticipant;
                            }
                            try { localStorage.setItem('kotha_identity_' + chatFolder, selectedId); } catch (_) {}
                        } else {
                            const saveIdentity = await fetch(`/api/ai/chat/${encodeURIComponent(chatFolder)}/identity`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ userParticipant: selectedId, aiParticipant })
                            });
                            if (!saveIdentity.ok) throw new Error('Could not save identity');
                        }

                        // ── Update contactNameMap & script.js rendering engine ──
                        contactNameMap[chatFolder] = aiParticipant;
                        if (typeof window.kothaSetMyName === 'function') {
                            window.kothaSetMyName(selectedId, aiParticipant, { chatFolder, participants, isGroup: data.isGroup });
                        }

                        // ── Confirmation toast ──
                        const confirmMsg = data.isGroup
                            ? `You're chatting as ${selectedId}`
                            : `You're chatting as ${selectedId} · AI will respond as ${aiParticipant}`;
                        toast(confirmMsg, 4000);

                        if (typeof window.kothaRenderStarterChips === 'function') {
                            window.kothaRenderStarterChips(chatFolder);
                        }
                        closeModal(true);
                    } catch (e) {
                        toast('Failed to save — please try again.');
                        contBtn.disabled = false;
                        contBtn.innerText = 'Continue';
                    }
                };

                cancelBtn.onclick = () => closeModal(false);
                if (closeIcon) closeIcon.onclick = () => closeModal(false);
            });
        } catch (e) {
            console.error('ensureIdentity error', e);
            return false;
        }
    };


    // ─────────────────────────────────────────────
    //  Media Upload
    // ─────────────────────────────────────────────
    const attachBtn = document.getElementById('ai-attach-btn');
    const fileInput = document.getElementById('ai-file-input');
    
    if (attachBtn && fileInput) {
        attachBtn.addEventListener('click', () => {
            fileInput.click();
        });

        fileInput.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            // Optional: check file size (e.g., 5MB)
            if (file.size > 5 * 1024 * 1024) {
                toast('Image too large. Max 5MB.');
                return;
            }

            attachBtn.disabled = true;
            attachBtn.style.opacity = '0.5';
            toast('Uploading image...');

            const formData = new FormData();
            formData.append('file', file);

            try {
                const resp = await fetch('/media/chat-upload', {
                    method: 'POST',
                    body: formData
                });
                
                const data = await resp.json();
                if (data.url) {
                    // Append markdown to input
                    const currentText = bottomInput.value;
                    const imgMd = `![image](${data.url})`;
                    bottomInput.value = currentText ? `${currentText}\n${imgMd}` : imgMd;
                    updateSendBtn();
                    toast('Image attached! Type a message or hit send.');
                } else {
                    toast(data.error || 'Upload failed');
                }
            } catch (err) {
                console.error('Upload error', err);
                toast('Upload error');
            } finally {
                attachBtn.disabled = false;
                attachBtn.style.opacity = '1';
                fileInput.value = ''; // Reset
            }
        });
    }

    // ─────────────────────────────────────────────
    //  Send handler
    // ─────────────────────────────────────────────
    async function handleSend() {
        const text = bottomInput.value.trim();
        if (!text) return;
        const targetChat = window.currentChat;
        if (!targetChat) { toast('Open a chat first'); return; }
        
        const hasIdentity = await window.ensureIdentity(targetChat);
        if (!hasIdentity) return;
        if (window.currentChat !== targetChat) return;

        if (targetChat === '__global__') {
            const payload = { text };
            if (window.replyingTo) {
                payload.replyTo = {
                    sender: window.replyingTo.sender,
                    text: window.replyingTo.text
                };
                if (typeof window.clearReplyPreview === 'function') {
                    window.clearReplyPreview();
                }
            }
            bottomInput.value = '';
            updateSendBtn();
            _triggerTextBlast(text);

            fetch('/api/global-chat/send', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(payload),
            }).then(resp => {
                if (resp.status === 401 && typeof window.openAuthModal === 'function') {
                    window.openAuthModal('Sign in with Google to join the Global Community Chat room!');
                    return;
                }
                if (!resp.ok) {
                    toast('Failed to send global message');
                }
            }).catch(() => {
                toast('Network error sending message');
            });
            return;
        }

        removeAiActionBar();
        const sendChat = window.currentChat || getActiveChat();
        if (!sendChat) return;
        activeChat = sendChat;

        let sendAsAI = false;
        if (window.__USER__ && window.__USER__.is_impersonating) {
            const toggle = document.getElementById('admin-send-as-ai') || document.getElementById('tb-admin-send-as-ai');
            if (toggle && toggle.checked) sendAsAI = true;
        }

        if (!sendAsAI) {
            appendUserBubble(text, undefined, sendChat);
        }
        
        bottomInput.value = '';
        updateSendBtn();

        if (!sendAsAI) {
            _triggerTextBlast(text);
        }

        msgQueue.push({ text, chat: sendChat, sendAsAI });
        if (!processing) processQueue();
    }

    // ─────────────────────────────────────────────
    //  Queue processor
    // ─────────────────────────────────────────────
    async function processQueue() {
        if (processing || msgQueue.length === 0) return;
        processing = true;
        const item = msgQueue.shift();
        try {
            await sendToAI(item.text, item.chat, item.sendAsAI);
        } catch (e) {
            console.error('processQueue error:', e);
        }
        processing = false;
        if (msgQueue.length > 0) setTimeout(processQueue, 250);
    }

    function createTypingIndicator(cName, chatFolder) {
        const typingEl = document.createElement('div');
        typingEl.id = 'ai-typing-inline';
        typingEl.dataset.aiChat = chatFolder || '';
        typingEl.className = 'flex justify-start mb-1.5 animate-message';
        typingEl.innerHTML = `
            <div class="glass-chat-them rounded-2xl rounded-bl-md px-3.5 py-2 max-w-[60%]">
                <div class="flex items-center gap-2 mb-1">
                    <p class="text-[11px] font-bold tracking-wide" style="color:var(--brand-accent)">${escapeHTML(cName)}</p>
                    <span class="text-[10px] font-semibold" style="color:var(--soft-ink)">typing...</span>
                </div>
                <div class="ai-typing"><span></span><span></span><span></span></div>
            </div>`;
        return typingEl;
    }

    // ─────────────────────────────────────────────
    //  Core AI request (streaming SSE)
    // ─────────────────────────────────────────────
    async function sendToAI(text, chatFolder, sendAsAI = false) {
        const convId = conversationMap[chatFolder] || null;
        const isSampleDemo = chatFolder === 'sample_demo' || (window.__SAMPLE_CHAT_DATA__ && chatFolder === window.__SAMPLE_CHAT_DATA__.name);
        let cName = chatFolder === 'kotha_assistant'
            ? 'Kotha Assistant'
            : (isSampleDemo ? (window.__SAMPLE_CHAT_DATA__?.contactName || 'Sarah') : (contactNameMap[chatFolder] || ''));
        if (!cName || (chatFolder !== 'kotha_assistant' && cName === 'Kotha Assistant')) {
            const hText = isViewingChat(chatFolder) ? document.getElementById('chat-header-name')?.innerText?.trim() : '';
            cName = (hText && !hText.includes('Kotha Assistant')) ? hText : (chatFolder.replace(/^WhatsApp Chat - /i, '') || 'AI');
        }
        const uName = isSampleDemo ? (window.__SAMPLE_CHAT_DATA__?.myName || 'Alex') : ((typeof window.kothaGetMyName === 'function') ? window.kothaGetMyName() : 'User');

        if (isViewingChat(chatFolder)) _dotStart();

        const typingEl = createTypingIndicator(cName, chatFolder);
        const streamEntry = {
            chatFolder,
            contactName: cName,
            fullText: '',
            typingEl,
            responseBubble: null,
            backgroundDetached: !isViewingChat(chatFolder),
            status: 'streaming',
        };
        activeStreams.set(chatFolder, streamEntry);

        if (isViewingChat(chatFolder)) {
            chatContainer.appendChild(typingEl);
            scrollArea.scrollTop = scrollArea.scrollHeight;
        }

        let fullText = '';
        let responseBubble = null;
        let doneHandled = false;

        return new Promise(async (resolve) => {
            try {
                const nonce = Math.random().toString(36).substring(2, 15);
                rememberRequest(nonce);
                
                let endpoint = '/api/ai/chat';
                let payload = { chat: chatFolder, message: text, conversationId: convId, contactName: cName, userName: uName, nonce: nonce };
                if (sendAsAI) {
                    payload.sendAsAI = true;
                }
                
                if (chatFolder === 'kotha_assistant') {
                    endpoint = '/api/demo-chat';
                    payload = { message: text, sessionId: 'app_onboarding_session', role: 'support', nonce: nonce };
                    if (sendAsAI) {
                        payload.sendAsAI = true;
                    }
                    
                    // Save user message to cache and user-scoped storage without mutating active archive array in place
                    const baseHistory = (window._chatMsgCache && Array.isArray(window._chatMsgCache['kotha_assistant'])) ? window._chatMsgCache['kotha_assistant'] : [];
                    const todayIso = new Date().toLocaleDateString('en-CA');
                    const history = baseHistory.concat([{ text: text, sender: sendAsAI ? 'Kotha Assistant' : 'You', time: formatNow(), date: todayIso }]);
                    
                    const uKey = window.__USER__ ? `kotha_assistant_history_${window.__USER__.id}` : 'kotha_assistant_history';
                    try { localStorage.setItem(uKey, JSON.stringify(history)); } catch(e){}

                    if (window._chatMsgCache) {
                        window._chatMsgCache['kotha_assistant'] = history;
                    }
                    if (!window._chatMetaCache) window._chatMetaCache = {};
                    window._chatMetaCache['kotha_assistant'] = {
                        ...(window._chatMetaCache['kotha_assistant'] || {}),
                        contactName: 'Kotha Assistant',
                        lastMessage: text.length > 40 ? text.slice(0, 40) + '…' : text,
                        lastTime: formatNow(),
                    };
                    if (typeof window.renderChatList === 'function' && window.loadedChats) {
                        window.renderChatList(window.loadedChats, window.currentChat);
                    }
                } else if (isSampleDemo) {
                    endpoint = '/api/demo-chat';
                    payload = { message: text, sessionId: 'sample_demo_session', role: 'sarah_demo', contactName: cName, userName: uName, nonce: nonce };
                    if (sendAsAI) {
                        payload.sendAsAI = true;
                    }
                }

                const resp = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(payload),
                });

                if (!resp.ok) {
                    let errMsg = `Error ${resp.status}`;
                    let isLimit = false;
                    let requireAuth = false;
                    let needsUpgrade = false;
                    let isDemoLimit = false;
                    try { 
                        const data = await resp.json();
                        errMsg = data.error || errMsg; 
                        if (data.requireAuth) requireAuth = true;
                        if (data.upgrade) {
                            needsUpgrade = true;
                            if (data.lifetime_limit_reached) window.kothaUpdateAiQuota?.(0, data.limit);
                        }
                        if (data.isDemoLimit) isDemoLimit = true;
                        if (data.upgrade || resp.status === 429 || errMsg.toLowerCase().includes('limit')) isLimit = true;
                    } catch { }
                    typingEl.remove();

                    if (isSampleDemo && isLimit) {
                        msgQueue = msgQueue.filter(q => q.chat !== chatFolder);
                        if (isViewingChat(chatFolder)) {
                            const demoWrap = document.createElement('div');
                            demoWrap.className = 'flex justify-center my-3 animate-message';
                            demoWrap.innerHTML = `
                                <div class="glass-chat-them rounded-2xl p-4 max-w-[85%] border border-emerald-600/30 bg-emerald-600/10 text-center shadow-lg">
                                    <div class="text-sm font-bold text-emerald-700 dark:text-emerald-400 mb-1">Sarah &amp; Alex Demo Limit Reached (5/5)</div>
                                    <p class="text-xs text-gray-700 dark:text-gray-300 mb-3 leading-relaxed">Loved the preview? Upload your own WhatsApp chat or sign up free to save your archive &amp; unlock 12 AI replies.</p>
                                    <div class="flex flex-wrap gap-2 justify-center">
                                        <button type="button" data-action="open-upload" onclick="if(typeof window.openUploadModal === 'function'){ window.openUploadModal(); } else { document.getElementById('open-upload-btn')?.click(); }" class="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer">
                                            Upload Your Chat
                                        </button>
                                        <button type="button" onclick="window.openAuthModal && window.openAuthModal('Create a free account to unlock 12 AI replies & save chats permanently.')" class="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-emerald-600/30 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs font-semibold transition cursor-pointer">
                                            Sign Up Free
                                        </button>
                                    </div>
                                </div>`;
                            chatContainer.appendChild(demoWrap);
                            _scrollToBottom();
                        }
                        return resolve();
                    }

                    const isGuestCap = window.__IS_GUEST__ && (requireAuth || isDemoLimit || errMsg.toLowerCase().includes('guest') || errMsg.toLowerCase().includes('sign up'));
                    if (isGuestCap) {
                        msgQueue = msgQueue.filter(q => q.chat !== chatFolder);
                        if (isViewingChat(chatFolder)) {
                            if (typeof window.openAuthModal === 'function') {
                                window.openAuthModal(errMsg);
                            } else {
                                appendErrorBubble(errMsg, chatFolder);
                            }
                        }
                    } else if (errMsg.includes('Google 503') || errMsg.includes('high demand') || errMsg.includes('503')) {
                        if (isViewingChat(chatFolder)) appendErrorBubble('AI model is momentarily busy. Please resend your message.', chatFolder);
                    } else if (chatFolder === 'kotha_assistant' && isLimit) {
                        msgQueue = msgQueue.filter(q => q.chat !== chatFolder);
                        if (isViewingChat(chatFolder)) appendErrorBubble(errMsg || 'Daily Kotha Assistant limit reached. Upload any WhatsApp chat or check back shortly!', chatFolder);
                    } else if (needsUpgrade) {
                        msgQueue = msgQueue.filter(q => q.chat !== chatFolder);
                        if (isViewingChat(chatFolder)) {
                            const upgradeCard = document.createElement('div');
                            upgradeCard.className = 'flex justify-center my-3 animate-message';
                            upgradeCard.innerHTML = `
                                <div class="rounded-2xl p-4 max-w-[85%] border border-amber-500/30 bg-amber-500/10 text-center shadow-sm">
                                    <div class="text-sm font-bold text-amber-700 dark:text-amber-400 mb-1">Continue This Conversation</div>
                                    <p class="text-xs text-gray-700 dark:text-gray-300 mb-3 leading-relaxed">${escapeHTML(errMsg)} Your imported messages stay saved.</p>
                                    <button type="button" onclick="window.openUpgradeModal()" class="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer">
                                        See Pro · $6/month or $49 once
                                    </button>
                                </div>`;
                            chatContainer.appendChild(upgradeCard);
                            _scrollToBottom();
                            if (typeof window.openUpgradeModal === 'function') {
                                window.openUpgradeModal(errMsg, cName || '');
                            }
                        }
                    } else if (isViewingChat(chatFolder)) {
                        appendErrorBubble(errMsg, chatFolder);
                    }
                    return resolve();
                }

                const contentType = resp.headers.get('content-type');
                if (contentType && contentType.includes('application/json')) {
                    // AI is paused, we just received { paused: true }
                    await resp.json();
                    typingEl.remove();
                    return resolve();
                }

                const reader = resp.body.getReader();
                const decoder = new TextDecoder();
                let buf = '';

                const finalizeDone = (doneData) => {
                    if (doneHandled) return;
                    doneHandled = true;
                    streamEntry.status = 'done';
                    activeStreams.delete(chatFolder);
                    const cleanedText = stripHtmlTags(fullText)
                        .replace(/\[#\d+[^\]\n]*\]/g, '')
                        .replace(/[ \t]{2,}/g, ' ')
                        .replace(/\n{3,}/g, '\n\n')
                        .trim();
                    const activeBubble = streamEntry.responseBubble || responseBubble;
                    if (isViewingChat(chatFolder) && activeBubble && activeBubble.isConnected) {
                        const timeEl = activeBubble.querySelector('.ai-bubble-time');
                        if (timeEl) timeEl.textContent = formatNow();
                        const textEl = activeBubble.querySelector('.ai-response-text');
                        if (textEl) {
                            const html = (typeof window.kothaFormatAiText === 'function')
                                ? window.kothaFormatAiText(cleanedText)
                                : ((typeof window.kothaLinkify === 'function') ? window.kothaLinkify(cleanedText) : escapeHTML(cleanedText));
                            textEl.innerHTML = html;
                        }
                    }
                    _dotStop();

                    if (chatFolder === 'kotha_assistant' && cleanedText) {
                        const baseHistory = (window._chatMsgCache && Array.isArray(window._chatMsgCache['kotha_assistant'])) ? window._chatMsgCache['kotha_assistant'] : [];
                        const todayIso = new Date().toLocaleDateString('en-CA');
                        const history = baseHistory.concat([{ text: cleanedText, sender: 'Kotha Assistant', time: formatNow(), date: todayIso }]);

                        const uKey = window.__USER__ ? `kotha_assistant_history_${window.__USER__.id}` : 'kotha_assistant_history';
                        try { localStorage.setItem(uKey, JSON.stringify(history)); } catch (e) {}

                        if (window._chatMsgCache) {
                            window._chatMsgCache['kotha_assistant'] = history;
                        }
                        if (!window._chatMetaCache) window._chatMetaCache = {};
                        window._chatMetaCache['kotha_assistant'] = {
                            ...(window._chatMetaCache['kotha_assistant'] || {}),
                            contactName: 'Kotha Assistant',
                            lastMessage: cleanedText.length > 40 ? cleanedText.slice(0, 40) + '…' : cleanedText,
                            lastTime: formatNow(),
                        };
                        if (typeof window.renderChatList === 'function' && window.loadedChats) {
                            window.renderChatList(window.loadedChats, window.currentChat);
                        }
                    }

                    if (!isViewingChat(chatFolder) && cleanedText) {
                        toast(`Reply saved in ${cName}`);
                    }
                    resolve();
                    if (isViewingChat(chatFolder) && cleanedText && doneData && doneData.remaining === 0 && !window.__IS_GUEST__ && window.__USER__ && typeof window.openUpgradeModal === 'function') {
                        window.openUpgradeModal('You’ve used your included AI replies. Keep chatting with Pro, or continue browsing your saved chats for free.');
                    }
                };

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buf += decoder.decode(value, { stream: true });

                    let idx;
                    while ((idx = buf.indexOf('\n\n')) !== -1) {
                        const block = buf.slice(0, idx);
                        buf = buf.slice(idx + 2);

                        let event = 'message';
                        let dataLines = [];
                        for (const line of block.split('\n')) {
                            if (line.startsWith('event:')) event = line.slice(6).trim();
                            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
                        }
                        if (!dataLines.length) continue;
                        let data;
                        try { data = JSON.parse(dataLines.join('\n')); } catch { continue; }

                        if (event === 'start') {
                            if (chatFolder) {
                                conversationMap[chatFolder] = data.conversationId;
                                if (data.contactName) {
                                    contactNameMap[chatFolder] = data.contactName;
                                    streamEntry.contactName = data.contactName;
                                }
                            }
                        } else if (event === 'token') {
                            if (typeof data.text !== 'string' || (!fullText && !data.text.trim())) continue;
                            fullText += data.text;
                            streamEntry.fullText = fullText;

                            if (isViewingChat(chatFolder)) {
                                if (!streamEntry.responseBubble || !streamEntry.responseBubble.isConnected) {
                                    typingEl.remove();
                                    const bubbleName = chatFolder === 'kotha_assistant'
                                        ? 'Kotha Assistant'
                                        : ((chatFolder && contactNameMap[chatFolder]) || data.contactName || 'AI');
                                    responseBubble = appendContactBubble(bubbleName, undefined, chatFolder);
                                    streamEntry.responseBubble = responseBubble;
                                    streamEntry.backgroundDetached = false;
                                    startTypewriter(
                                        responseBubble.querySelector('.ai-response-text'),
                                        scrollArea,
                                        chatFolder
                                    );
                                    // If user left earlier and came back mid-stream, catch up accumulated text smoothly
                                    feedTypewriter(fullText, chatFolder);
                                } else {
                                    feedTypewriter(data.text, chatFolder);
                                }
                            } else if (typeChatFolder === chatFolder) {
                                // User switched away mid-stream: detach typewriter immediately without flushing into another chat
                                resetTypewriterForSwitch('__detached__');
                            }

                        } else if (event === 'done') {
                            if (chatFolder !== 'kotha_assistant' && typeof data.remaining === 'number' && typeof window.kothaUpdateAiQuota === 'function' && isViewingChat(chatFolder)) {
                                window.kothaUpdateAiQuota(data.remaining, data.limit);
                            }
                            if (data.finishReason === 'STOP_PAUSED') {
                                typingEl.remove();
                                activeStreams.delete(chatFolder);
                                finishStream(chatFolder);
                                return resolve();
                            }
                            const curBubble = streamEntry.responseBubble || responseBubble;
                            if (isViewingChat(chatFolder) && curBubble && curBubble.isConnected && !streamEntry.backgroundDetached) {
                                const timeEl = curBubble.querySelector('.ai-bubble-time');
                                if (timeEl) timeEl.textContent = formatNow();
                                onTypewriterComplete = () => finalizeDone(data);
                                finishStream(chatFolder);
                            } else {
                                if (typeChatFolder === chatFolder) resetTypewriterForSwitch('__detached__');
                                finalizeDone(data);
                            }

                        } else if (event === 'error') {
                            typingEl.remove();
                            activeStreams.delete(chatFolder);
                            const errMsg = data.message || 'Something went wrong';
                            const errCode = data.code || '';

                            if (typeChatFolder === chatFolder) {
                                onTypewriterComplete = null;
                                stopTypewriterInstantly();
                            }
                            _dotStop();

                            if (errCode === 'IDENTITY_REQUIRED' || errMsg === 'identity_required') {
                                resolve();
                                if (isViewingChat(chatFolder)) {
                                    setTimeout(async () => {
                                        if (typeof window.ensureIdentity === 'function' && isViewingChat(chatFolder)) {
                                            await window.ensureIdentity(chatFolder);
                                        }
                                    }, 100);
                                }
                            } else if (isViewingChat(chatFolder)) {
                                if (errMsg.includes('Google 503') || errMsg.includes('high demand') || errMsg.includes('503')) {
                                    appendErrorBubble('AI model is momentarily busy due to high traffic. Please resend your message.', chatFolder);
                                } else {
                                    appendErrorBubble(errMsg, chatFolder);
                                }
                                resolve();
                            } else {
                                resolve();
                            }
                        }
                    }
                }
            } catch (err) {
                typingEl.remove();
                activeStreams.delete(chatFolder);
                if (typeChatFolder === chatFolder) {
                    onTypewriterComplete = null;
                    stopTypewriterInstantly();
                }
                _dotStop();
                if (isViewingChat(chatFolder)) {
                    if (err.message && (err.message.includes('503') || err.message.includes('Google'))) {
                        appendErrorBubble('AI model is momentarily busy. Please try sending again in a few seconds.', chatFolder);
                    } else {
                        appendErrorBubble('Network error. Try again?', chatFolder);
                    }
                }
                resolve();
            } finally {
                activeStreams.delete(chatFolder);
                if (typeChatFolder === chatFolder) {
                    if (streamFinished) {
                        stopTypewriterInstantly();
                    } else {
                        onTypewriterComplete = null;
                        stopTypewriterInstantly();
                    }
                }
                typingEl.remove();
                const curBubble = streamEntry.responseBubble || responseBubble;
                if (curBubble && curBubble.isConnected && !curBubble.querySelector('.ai-response-text')?.textContent.trim()) {
                    curBubble.remove();
                }
                _dotStop();
                const modalOpen = document.querySelector('#auth-modal[style*="flex"], #upgrade-modal:not(.hidden), #upload-modal:not(.hidden)');
                if (isViewingChat(chatFolder) && !modalOpen && window.innerWidth >= 768) {
                    bottomInput.focus();
                }
                resolve();
            }
        });
    }

    // (splitIntoBubbles removed — single clean response bubble is better UX)

    // ─────────────────────────────────────────────
    //  Continue / Reset bar
    // ─────────────────────────────────────────────
    function showAiActionBar(convId, msgCount) {
        removeAiActionBar();
        const bar = document.createElement('div');
        bar.id = 'ai-action-bar';
        bar.className = 'flex items-center justify-center gap-3 py-3 animate-message';
        bar.innerHTML = `
            <div class="flex items-center gap-2 bg-white rounded-full px-2 py-1.5 shadow-sm border border-gray-200">
                <button id="ai-continue-btn" class="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full transition" style="background:var(--tint);color:var(--brand-accent)">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 12h14M13 5l7 7-7 7"/></svg>
                    Continue (${msgCount} msgs)
                </button>
                <button id="ai-reset-btn" class="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-gray-600 hover:text-red-600 hover:bg-red-50 rounded-full transition">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5"/></svg>
                    New chat
                </button>
            </div>`;
        chatContainer.appendChild(bar);

        document.getElementById('ai-continue-btn').addEventListener('click', () => {
            removeAiActionBar();
            bottomInput.focus();
            toast('Continuing previous conversation');
        });
        document.getElementById('ai-reset-btn').addEventListener('click', () => {
            if (activeChat) delete conversationMap[activeChat];
            const msgs = chatContainer.querySelectorAll('.flex.justify-start,.flex.justify-end,.flex.justify-center');
            msgs.forEach(m => m.remove());
            toast('New conversation — previous saved in history');
            bottomInput.focus();
        });

        scrollArea.scrollTop = scrollArea.scrollHeight;
    }

    function removeAiActionBar() {
        const el = document.getElementById('ai-action-bar');
        if (el) el.remove();
    }

    // ─────────────────────────────────────────────
    //  Time helpers
    // ─────────────────────────────────────────────
    function formatTime(ts) {
        if (!ts) return formatNow();
        const d = new Date(typeof ts === 'number' ? ts : parseInt(ts));
        if (isNaN(d.getTime())) return formatNow();
        return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    }
    function formatNow() {
        return new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    }

    let lastRenderedDate = null;

    function appendDateSeparator(timestamp, targetChatFolder) {
        if (targetChatFolder && !isViewingChat(targetChatFolder)) return;
        const ts = timestamp || Date.now();
        const d = new Date(typeof ts === 'number' ? ts : parseInt(ts));
        if (isNaN(d.getTime())) return;
        const monthName = d.toLocaleString('en-IN', { month: 'long' });
        const dateStr = `${d.getDate()} ${monthName} ${d.getFullYear()}`;
        if (dateStr !== lastRenderedDate) {
            const wrap = document.createElement('div');
            wrap.className = 'flex justify-center mb-6 w-full date-separator ai-date-separator';
            wrap.setAttribute('data-date', dateStr);
            if (targetChatFolder) wrap.dataset.aiChat = targetChatFolder;
            wrap.innerHTML = `<span class="bg-[#E1F2FB] dark:bg-[#182229] text-[#54656f] dark:text-[#8696a0] text-[12.5px] px-3 py-1 rounded-lg shadow-sm font-medium">${dateStr}</span>`;
            chatContainer.appendChild(wrap);
            lastRenderedDate = dateStr;
        }
    }

    // ─────────────────────────────────────────────
    //  Bubble helpers
    // ─────────────────────────────────────────────
    function appendUserBubble(text, timestamp, targetChatFolder) {
        const ownerChat = targetChatFolder || getActiveChat();
        if (ownerChat && !isViewingChat(ownerChat)) return null;
        appendDateSeparator(timestamp, ownerChat);
        const time = formatTime(timestamp);
        const wrap = document.createElement('div');
        wrap.className = 'flex justify-end mb-1.5 animate-message select-text';
        if (ownerChat) wrap.dataset.aiChat = ownerChat;
        const formattedText = (typeof window.kothaLinkify === 'function') ? window.kothaLinkify(text) : escapeHTML(text);
        wrap.innerHTML = `
            <div class="glass-chat-me rounded-2xl rounded-br-md px-3.5 py-2 max-w-[60%] select-text">
                <p style="color:var(--msg-text)" class="text-[14px] leading-normal select-text">${formattedText}</p>
                <p style="color:var(--msg-time-me)" class="text-[9px] text-right mt-0.5 select-none">${time}</p>
            </div>`;
        chatContainer.appendChild(wrap);
        scrollArea.scrollTop = scrollArea.scrollHeight;
        return wrap;
    }

    function appendContactBubble(name, timestamp, targetChatFolder) {
        const ownerChat = targetChatFolder || getActiveChat();
        if (ownerChat && !isViewingChat(ownerChat)) return null;
        appendDateSeparator(timestamp, ownerChat);
        const time = formatTime(timestamp);
        const wrap = document.createElement('div');
        wrap.className = 'flex justify-start mb-1.5 animate-message-ai select-text';
        if (ownerChat) wrap.dataset.aiChat = ownerChat;
        wrap.innerHTML = `
            <div class="glass-chat-them rounded-2xl rounded-bl-md px-3.5 py-2 max-w-[60%] select-text">
                <p class="text-[10px] font-bold mb-0.5 tracking-wide select-none" style="color:var(--brand-accent)">${escapeHTML(name || 'AI')}</p>
                <p style="color:var(--msg-text)" class="ai-response-text text-[14px] leading-normal select-text"></p>
                <p style="color:var(--msg-time-them)" class="ai-bubble-time text-[9px] text-right mt-0.5 select-none">${time}</p>
            </div>`;
        chatContainer.appendChild(wrap);
        scrollArea.scrollTop = scrollArea.scrollHeight;
        return wrap;
    }

    function appendErrorBubble(msg, targetChatFolder) {
        const ownerChat = targetChatFolder || getActiveChat();
        if (ownerChat && !isViewingChat(ownerChat)) return;
        const wrap = document.createElement('div');
        wrap.className = 'flex justify-center mb-1.5 animate-message';
        if (ownerChat) wrap.dataset.aiChat = ownerChat;
        wrap.innerHTML = `
            <div class="bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/40 rounded-xl px-4 py-2 text-sm font-semibold text-red-800 dark:text-red-300 max-w-[85%] text-center">
                ${escapeHTML(msg)}
            </div>`;
        chatContainer.appendChild(wrap);
        scrollArea.scrollTop = scrollArea.scrollHeight;
    }

    function escapeHTML(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[c]));
    }

    function toast(msg, duration = 2400) {
        const t = document.createElement('div');
        t.textContent = msg;
        t.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:#1f2937;color:white;padding:10px 18px;border-radius:12px;font-size:13px;font-weight:600;z-index:10020;box-shadow:0 8px 24px rgba(0,0,0,0.25);opacity:0;transition:opacity 200ms;max-width:90vw;text-align:center;white-space:nowrap;';
        document.body.appendChild(t);
        requestAnimationFrame(() => t.style.opacity = '1');
        setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 250); }, duration);
    }


    // ─────────────────────────────────────────────
    //  Sparkle button
    // ─────────────────────────────────────────────
    const sparkleBtn = document.getElementById('ask-ai-btn');
    if (sparkleBtn) {
        sparkleBtn.addEventListener('click', async () => {
            if (!window.currentChat) return;
            const hasIdentity = await window.ensureIdentity(window.currentChat);
            if (!hasIdentity) return;
            bottomInput.focus();
            bottomInput.scrollIntoView({ behavior: 'smooth', block: 'end' });
        });
    }

    // ─────────────────────────────────────────────
    //  Conversation Picker + History Loader
    // ─────────────────────────────────────────────
    function _fmtConvDate(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        const now = new Date();
        const diff = now - d;
        if (diff < 86400000) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
        if (diff < 7 * 86400000) return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
        return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });
    }

    async function _renderConvPicker(convs, chatFolder, seq) {
        if (!isViewingChat(chatFolder)) return;
        if (typeof seq === 'number' && seq !== _historyLoadSeq) return;
        const existing = document.getElementById('ai-conv-picker');
        if (existing) existing.remove();
        if (!convs || convs.length === 0) return;

        const top3 = convs.slice(0, 3);
        const picker = document.createElement('div');
        picker.id = 'ai-conv-picker';
        picker.className = 'mb-4';

        picker.innerHTML = `
            <div class="flex items-center justify-between mb-2 px-1">
                <span class="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-gray-500">Saved conversations</span>
                <button id="ai-new-conv-btn" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:opacity-80 flex items-center gap-1 transition">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
                    New chat
                </button>
            </div>
            <div id="ai-conv-list" class="flex flex-col gap-1.5"></div>`;

        chatContainer.insertBefore(picker, chatContainer.firstChild);
        const list = picker.querySelector('#ai-conv-list');

        top3.forEach((conv, idx) => {
            const isActive = conversationMap[chatFolder] === conv.id;
            const item = document.createElement('div');
            item.className = `ai-conv-item flex items-center gap-2 rounded-xl px-3 py-2 cursor-pointer transition border ${isActive ? 'kotha-conv-active' : 'kotha-conv-idle'}`;
            item.dataset.convId = conv.id;
            item.innerHTML = `
                <div class="flex-1 min-w-0">
                    <p class="text-[11px] font-bold truncate ${isActive ? 'kotha-accent-text' : 'kotha-ink-text'}">${escapeHTML(conv.title || 'Conversation ' + (idx + 1))}</p>
                    <p class="text-[10px] opacity-55 kotha-soft-text">${_fmtConvDate(conv.updated_at)} · ${conv.msg_count} msgs</p>
                </div>
                ${isActive ? '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 kotha-dm-pill">active</span>' : `<button class="conv-load-btn text-[11px] font-bold shrink-0 px-2 py-1 rounded-lg transition cursor-pointer kotha-accent-text" data-cid="${conv.id}">Load</button>`}
                <button class="conv-del-btn text-[11px] text-gray-400 hover:text-red-500 shrink-0 px-1 transition" data-cid="${conv.id}" title="Delete">✕</button>`;
            list.appendChild(item);
        });

        list.querySelectorAll('.conv-load-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const cid = Number(btn.dataset.cid);
                conversationMap[chatFolder] = cid;
                const msgs = chatContainer.querySelectorAll('.flex.justify-start,.flex.justify-end,.flex.justify-center');
                msgs.forEach(m => m.remove());
                lastRenderedDate = null;
                list.querySelectorAll('.conv-load-btn').forEach(b => b.classList.toggle('bg-zinc-100', Number(b.dataset.cid) === cid));
                await _loadConvMessages(cid, chatFolder);
            });
        });

        list.querySelectorAll('.conv-del-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const cid = Number(btn.dataset.cid);
                try {
                    await fetch(`/api/ai/conversations/${cid}`, { method: 'DELETE' });
                    if (conversationMap[chatFolder] === cid) {
                        delete conversationMap[chatFolder];
                        const msgs = chatContainer.querySelectorAll('.flex.justify-start,.flex.justify-end,.flex.justify-center');
                        msgs.forEach(m => m.remove());
                        lastRenderedDate = null;
                    }
                    await window.kothaLoadAiHistory(chatFolder);
                    toast('Conversation deleted');
                } catch { }
            });
        });

        picker.querySelector('#ai-new-conv-btn').addEventListener('click', () => {
            if (!isViewingChat(chatFolder)) return;
            conversationMap[chatFolder] = '__new__';
            const msgs = chatContainer.querySelectorAll('.flex.justify-start,.flex.justify-end,.flex.justify-center');
            msgs.forEach(m => m.remove());
            lastRenderedDate = null;
            bottomInput.focus();
            toast('New conversation started — send a message below');
        });
    }

    async function _loadConvMessages(convId, chatFolder, seq) {
        try {
            const resp = await fetch(`/api/ai/conversations/${convId}`);
            if (!resp.ok) return;
            const data = await resp.json();
            if (!isViewingChat(chatFolder)) return;
            if (typeof seq === 'number' && seq !== _historyLoadSeq) return;
            if (!data.messages || data.messages.length === 0) return;

            const headerEl = document.getElementById('chat-header-name');
            let name = contactNameMap[chatFolder];
            if (!name || (chatFolder !== 'kotha_assistant' && name === 'Kotha Assistant')) {
                const headerText = headerEl ? headerEl.innerText.trim() : '';
                name = (headerText && !headerText.includes('Kotha Assistant')) ? headerText : (chatFolder.replace(/^WhatsApp Chat - /i, '') || 'AI');
            }

            data.messages.forEach(msg => {
                if (!isViewingChat(chatFolder)) return;
                const cleanContent = stripHtmlTags(msg.content);
                if (!cleanContent.trim()) return;
                if (msg.role === 'user') {
                    appendUserBubble(cleanContent, msg.created_at, chatFolder);
                } else if (msg.role === 'assistant') {
                    const wrap = appendContactBubble(name, msg.created_at, chatFolder);
                    const textEl = wrap?.querySelector('.ai-response-text');
                    if (textEl) {
                        textEl.innerHTML = (typeof window.kothaFormatAiText === 'function')
                            ? window.kothaFormatAiText(cleanContent)
                            : ((typeof window.kothaLinkify === 'function') ? window.kothaLinkify(cleanContent) : escapeHTML(cleanContent));
                    }
                }
            });
            setTimeout(() => { if (isViewingChat(chatFolder)) scrollArea.scrollTop = scrollArea.scrollHeight; }, 50);
        } catch (e) {
            console.error('Load conv messages failed', e);
        }
    }

    window.kothaLoadAiHistory = async (chatFolder) => {
        if (!chatFolder) return;
        const seq = ++_historyLoadSeq;
        activeChat = chatFolder;
        resetTypewriterForSwitch(chatFolder);
        chatContainer.innerHTML = '';
        lastRenderedDate = null;
        if (chatFolder === 'kotha_assistant') {
            return;
        }
        try {
            const resp = await fetch(`/api/ai/conversations?chat=${encodeURIComponent(chatFolder)}`);
            if (!resp.ok) return;
            const convs = await resp.json();
            if (seq !== _historyLoadSeq || !isViewingChat(chatFolder)) return;
            await _renderConvPicker(convs, chatFolder, seq);
            if (convs && convs.length > 0 && conversationMap[chatFolder] !== '__new__') {
                if (!conversationMap[chatFolder]) {
                    conversationMap[chatFolder] = convs[0].id;
                }
                await _loadConvMessages(conversationMap[chatFolder], chatFolder, seq);
            }
            if (seq !== _historyLoadSeq || !isViewingChat(chatFolder)) return;
            const pendingStream = activeStreams.get(chatFolder);
            if (pendingStream && pendingStream.status === 'streaming') {
                if (pendingStream.fullText) {
                    const bubble = appendContactBubble(pendingStream.contactName || 'AI', undefined, chatFolder);
                    if (bubble) {
                        pendingStream.responseBubble = bubble;
                        pendingStream.backgroundDetached = false;
                        const textEl = bubble.querySelector('.ai-response-text');
                        if (textEl) {
                            startTypewriter(textEl, scrollArea, chatFolder);
                            feedTypewriter(pendingStream.fullText, chatFolder);
                        }
                    }
                } else {
                    const tEl = createTypingIndicator(pendingStream.contactName || 'AI', chatFolder);
                    pendingStream.typingEl = tEl;
                    pendingStream.backgroundDetached = false;
                    chatContainer.appendChild(tEl);
                    scrollArea.scrollTop = scrollArea.scrollHeight;
                }
            }
        } catch (e) {
            console.error('Failed to load AI history', e);
        }
    };

    window.kothaToast = toast;

    // Init dot canvas on load (draws once, then loop stops — zero idle CPU)
    _dotInit();
})();
