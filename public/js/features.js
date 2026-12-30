// features.js — On This Day memories + PWA install + Chat Wrapped (Spotify-story)

(function () {
    // ===== "On This Day" Memories =====
    async function loadMemories() {
        const targetChat = window.currentChat;
        if (!targetChat || targetChat === 'Sample Chat (Sarah & Alex)' || targetChat === 'kotha_assistant') return;
        try {
            const resp = await fetch(`/api/ai/memories?chat=${encodeURIComponent(targetChat)}`);
            if (!resp.ok) return;
            const data = await resp.json();
            if (window.currentChat !== targetChat) return;
            showMemoriesBanner(data);
        } catch { }
    }

    function showMemoriesBanner(data) {
        const existing = document.getElementById('memories-banner');
        if (existing) existing.remove();
        if (!data.memories || data.memories.length === 0) return;
        const container = document.getElementById('chat-container');
        if (!container) return;

        const banner = document.createElement('div');
        banner.id = 'memories-banner';
        banner.className = 'mb-6 animate-message';
        banner.innerHTML = `
            <div class="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/60 rounded-2xl p-4 mx-auto max-w-md shadow-sm">
                <div class="flex items-center gap-2 mb-3">
                    <div class="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
                    </div>
                    <div>
                        <p class="text-xs font-bold text-amber-800">On This Day</p>
                        <p class="text-[10px] text-amber-600">${data.count} messages from today in past years</p>
                    </div>
                    <button id="memories-close" class="ml-auto text-amber-400 hover:text-amber-600 transition">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
                    </button>
                </div>
                <div class="flex flex-col gap-2 max-h-[120px] overflow-y-auto no-scrollbar" id="memories-list"></div>
            </div>
        `;
        container.insertBefore(banner, container.firstChild);

        const list = banner.querySelector('#memories-list');
        data.memories.slice(0, 5).forEach(m => {
            const item = document.createElement('div');
            item.className = 'bg-white/70 rounded-lg px-3 py-2 text-xs';
            item.innerHTML = `
                <span class="font-bold text-amber-700">${escH(m.sender)}</span>
                <span class="text-gray-600 ml-1">${escH((m.text || '').slice(0, 80))}${(m.text || '').length > 80 ? '...' : ''}</span>
                <span class="text-[10px] text-gray-400 ml-1">${m.date}</span>
            `;
            list.appendChild(item);
        });
        document.getElementById('memories-close')?.addEventListener('click', () => banner.remove());
    }

    const origLoadAiHistory = window.kothaLoadAiHistory;
    window.kothaLoadAiHistory = async (chatFolder) => {
        if (origLoadAiHistory) await origLoadAiHistory(chatFolder);
        setTimeout(() => loadMemories(), 300);
    };

    // ===== Shared Utilities =====
    function roundedRect(ctx, x, y, w, h, r) {
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    }

    function showToast(msg) {
        if (window.kothaToast) return window.kothaToast(msg);
        const t = document.createElement('div');
        t.textContent = msg;
        t.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:#1f2937;color:white;padding:10px 18px;border-radius:12px;font-size:13px;font-weight:600;z-index:200;box-shadow:0 8px 24px rgba(0,0,0,0.2);opacity:0;transition:opacity 200ms';
        document.body.appendChild(t);
        requestAnimationFrame(() => t.style.opacity = '1');
        setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 250); }, 2400);
    }

    function escH(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    // ===== PWA Install Prompt =====
    let deferredPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        setTimeout(showInstallBanner, 4000);
    });

    function showInstallBanner() {
        if (localStorage.getItem('kotha_pwa_dismissed')) return;
        if (document.getElementById('pwa-install-banner')) return;
        if (document.getElementById('onboarding-overlay')) {
            setTimeout(showInstallBanner, 6000);
            return;
        }
        const banner = document.createElement('div');
        banner.id = 'pwa-install-banner';
        banner.className = 'bg-gray-950/95 dark:bg-[#161f26]/95 backdrop-blur-xl text-white rounded-2xl p-2.5 sm:p-3 shadow-[0_16px_40px_rgba(0,0,0,0.5)] flex items-center gap-2.5 border border-white/15 animate-apple-spring';
        banner.innerHTML = `
            <div class="w-8 h-8 rounded-xl bg-zinc-900 border border-white/15 p-1 flex items-center justify-center shrink-0 shadow-sm">
                <img src="/img/logo.svg" alt="Logo" class="w-full h-full object-contain drop-shadow">
            </div>
            <div class="flex-1 min-w-0 pr-1">
                <p class="text-[12px] font-bold text-white tracking-tight leading-tight truncate">Install Kotha</p>
                <p class="text-[10px] text-gray-300 dark:text-gray-400 font-medium leading-tight truncate mt-0.5">Faster access & clean UI</p>
            </div>
            <button id="pwa-install-btn" class="bg-white text-gray-950 hover:bg-gray-100 active:scale-95 font-bold text-[11px] px-3 py-1 rounded-full shadow-sm transition shrink-0 cursor-pointer">Install</button>
            <button id="pwa-dismiss-btn" class="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 flex items-center justify-center text-gray-400 hover:text-white transition shrink-0 cursor-pointer" title="Dismiss">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
        `;
        document.body.appendChild(banner);

        const dismiss = () => {
            localStorage.setItem('kotha_pwa_dismissed', '1');
            banner.style.transition = 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)';
            banner.style.opacity = '0';
            banner.style.transform = 'translateY(12px) scale(0.96)';
            setTimeout(() => banner.remove(), 260);
        };

        document.getElementById('pwa-install-btn').addEventListener('click', async () => {
            if (deferredPrompt) {
                try {
                    deferredPrompt.prompt();
                    const choice = await deferredPrompt.userChoice;
                    if (choice && choice.outcome === 'accepted') {
                        localStorage.setItem('kotha_pwa_dismissed', '1');
                    }
                    deferredPrompt = null;
                } catch (e) {
                    window.open('https://play.google.com/store/apps/details?id=com.onlinekotha.app', '_blank');
                }
            } else {
                window.open('https://play.google.com/store/apps/details?id=com.onlinekotha.app', '_blank');
            }
            dismiss();
        });

        document.getElementById('pwa-dismiss-btn').addEventListener('click', dismiss);
        setTimeout(() => { if (banner.parentNode) dismiss(); }, 20000);
    }

    // Expose for testing/manual triggering
    window.showInstallBanner = showInstallBanner;

    // ===== iOS Install Prompt =====
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

    if (isIOS && !isStandalone) {
        setTimeout(showIOSInstallBanner, 4000);
    }

    function showIOSInstallBanner() {
        if (document.getElementById('ios-install-banner') || localStorage.getItem('kotha_ios_install_dismissed')) return;
        if (document.getElementById('onboarding-overlay')) {
            setTimeout(showIOSInstallBanner, 6000);
            return;
        }
        const banner = document.createElement('div');
        banner.id = 'ios-install-banner';
        banner.className = 'bg-zinc-950/95 dark:bg-[#161f26]/95 backdrop-blur-xl text-white rounded-2xl p-2.5 sm:p-3 shadow-[0_16px_40px_rgba(0,0,0,0.5)] flex flex-col gap-2 border border-white/15 animate-apple-spring';
        banner.innerHTML = `
            <div class="flex items-center gap-2.5 w-full">
                <div class="w-7 h-7 rounded-lg bg-zinc-900 border border-white/15 p-1 flex items-center justify-center shrink-0 shadow-sm">
                    <img src="/img/logo.svg" alt="Logo" class="w-full h-full object-contain drop-shadow">
                </div>
                <div class="flex-1 min-w-0 pr-1">
                    <p class="text-[12px] font-bold text-white tracking-tight leading-tight truncate">Install Kotha App</p>
                    <p class="text-[10px] text-zinc-300 dark:text-zinc-400 font-medium leading-tight truncate mt-0.5">Add to Home Screen for best experience</p>
                </div>
                <button id="ios-dismiss-btn" class="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 flex items-center justify-center text-zinc-400 hover:text-white transition shrink-0 cursor-pointer" title="Dismiss">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>
            </div>
            <div class="bg-white/10 dark:bg-white/5 rounded-xl px-2.5 py-1.5 text-[10.5px] text-zinc-200 flex items-center gap-2 border border-white/10">
                <svg class="w-4 h-4 text-blue-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/></svg>
                <span class="truncate">Tap <b>Share</b> then <b>Add to Home Screen</b></span>
            </div>
        `;
        document.body.appendChild(banner);

        const dismiss = () => {
            localStorage.setItem('kotha_ios_install_dismissed', '1');
            banner.style.transition = 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)';
            banner.style.opacity = '0';
            banner.style.transform = 'translateY(12px) scale(0.96)';
            setTimeout(() => banner.remove(), 260);
        };

        document.getElementById('ios-dismiss-btn').addEventListener('click', dismiss);
    }

    // Expose for testing/manual triggering
    window.showIOSInstallBanner = showIOSInstallBanner;

    // ===== Tactical Haptic Feedback =====
    document.addEventListener('click', (e) => {
        const target = e.target.closest('.cta-primary, button, a.nav-cta, .reaction-emoji-btn');
        if (target && navigator.vibrate) {
            try { navigator.vibrate(12); } catch { }
        }
    });

    // ═══════════════════════════════════════════════════════════════════
    //  CHAT WRAPPED — Spotify-style story with smart name extraction
    // ═══════════════════════════════════════════════════════════════════

    // ═══════════════════════════════════════════════════════════════
    //  SMART NAME DETECTION — multi-layer intelligence
    // ═══════════════════════════════════════════════════════════════
    //
    // Priority:
    //   1. Clean folder name (if it's a real name, not phone/junk)
    //   2. Other person's WhatsApp sender name (from messages)
    //   3. Nickname detection — scan USER's messages for what they
    //      call the other person most ("Mamu", "Bhai", "Baby" etc.)
    //   4. Fallback: "Friend"

    // Check if a string looks like a phone number or gibberish, not a real name
    function isGarbageName(s) {
        if (!s || s.length < 2) return true;
        const cleaned = s.replace(/[\s\-_+().]/g, '');
        // Mostly digits → phone number
        const digitRatio = (cleaned.replace(/\D/g, '').length) / cleaned.length;
        if (digitRatio > 0.5) return true;
        // Too short after cleaning
        if (cleaned.length < 2) return true;
        // Just "User", "Contact", "Unknown" etc.
        if (/^(user|contact|unknown|friend|you|me|myself)$/i.test(cleaned)) return true;
        return false;
    }

    // Clean a raw folder/chat name into something presentable
    function cleanRawName(raw) {
        if (!raw) return '';
        let name = raw;
        // Strip WhatsApp export prefixes
        name = name.replace(/^whatsapp[\s_-]*chat[\s_-]*(with[\s_-]*)?[-–—]?\s*/i, '');
        // Replace underscores
        name = name.replace(/_/g, ' ');
        // Remove trailing dates/timestamps/numbers
        name = name.replace(/[\s_-]*\(?\d{4,}\)?[\s_-]*$/g, '');
        name = name.replace(/[\s_-]*\d{1,2}[\s_/-]\d{1,2}[\s_/-]\d{2,4}\s*$/g, '');
        name = name.replace(/[\s_-]+\d+\s*$/g, '');
        // Remove file extensions
        name = name.replace(/\.(txt|zip|csv|json)\s*$/i, '');
        // Collapse spaces
        name = name.replace(/\s{2,}/g, ' ').trim();
        return name;
    }

    // Title-case a name nicely
    function titleCase(s) {
        if (!s) return '';
        return s.replace(/\b\w+/g, w => {
            if (w.length <= 3 && w === w.toUpperCase()) return w; // keep "DJ","AB"
            return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
        });
    }

    // ── Nickname detection from actual message content ──
    // Scans the user's own messages for how they address the other person.
    // Returns the most used nickname/address term, or null if nothing found.
    function detectNicknameFromMessages(messages, myName) {
        if (!messages || !myName) return null;

        // Only scan user's own messages (what THEY write TO the other person)
        const myMsgs = messages.filter(m => m.sender === myName && m.text && m.text.length > 1);
        if (myMsgs.length < 5) return null; // Need enough data

        // Common addressing words that could be nicknames (Hindi + English)
        // These are words people use to CALL someone — not just random words
        const addressPatterns = new Set([
            // Hindi family/relationship
            'mamu', 'mama', 'maamu', 'chachu', 'chacha', 'tau', 'tauji',
            'papa', 'mumma', 'mummy', 'mom', 'dad', 'daddy', 'maa',
            'didi', 'di', 'bhaiya', 'bhabhi', 'nanu', 'nani', 'dada', 'dadi',
            'anna', 'akka', 'amma',
            // Hindi casual
            'bhai', 'bro', 'yaar', 'yar', 'yrr', 'dude', 'bhai',
            'pagal', 'pagle', 'pagali', 'buddhu', 'chutki',
            // Romantic / close
            'baby', 'babe', 'babu', 'jaanu', 'jaan', 'jannu', 'janu',
            'shona', 'sonu', 'meri', 'mera', 'love', 'darling', 'dear',
            'sweetheart', 'honey', 'hubby', 'wifey', 'cutie', 'cutey',
            'gudiya', 'golu', 'chintu', 'pintu', 'chiku', 'chhotu',
            'raju', 'munna', 'munni', 'ladoo', 'laddu',
            // Respectful
            'sir', 'maam', 'madam', 'boss', 'bro', 'bruh',
        ]);

        // Words to IGNORE — too common, not names
        const stopWords = new Set([
            'hi', 'hello', 'hey', 'hii', 'hiii', 'yo', 'oi',
            'ok', 'okay', 'okk', 'okkk', 'hmm', 'hmmm', 'hmmmm',
            'ha', 'haa', 'haan', 'nhi', 'nahi', 'na', 'ni',
            'kya', 'kyu', 'kyun', 'kab', 'kaha', 'kaise', 'kaisa',
            'ye', 'yeh', 'wo', 'woh', 'tu', 'tum', 'aap', 'me', 'mai', 'mein',
            'acha', 'accha', 'achha', 'theek', 'thik', 'sahi',
            'are', 'arre', 'arey', 'arre',
            'chal', 'chalo', 'chlo', 'sun', 'suno', 'sunno', 'sunn',
            'ab', 'abhi', 'aaj', 'kal', 'kl',
            'the', 'a', 'an', 'is', 'was', 'i', 'my', 'your', 'we',
            'what', 'why', 'how', 'when', 'where', 'who',
            'lol', 'lmao', 'haha', 'hehe', 'omg', 'wtf', 'bruh',
            'good', 'morning', 'night', 'gm', 'gn',
            'yes', 'no', 'ya', 'yeah', 'nope',
            'so', 'but', 'and', 'or', 'if', 'then', 'to', 'se', 'ka', 'ki', 'ke',
            'bht', 'bohot', 'bahut', 'bhot',
            'image', 'omitted', 'video', 'audio', 'sticker', 'gif', 'document',
            'deleted', 'message', 'this',
        ]);

        // Count how often each word appears as the FIRST word of a message
        // (that's where people usually address someone: "Mamu sun", "Baby good morning")
        const firstWordCounts = {};
        // Also count words that appear RIGHT AT the start, followed by common separators
        const addressCounts = {};

        for (const msg of myMsgs) {
            const text = msg.text.trim();
            if (text.length < 2) continue;

            // Get first word (or first 2 words for compound names like "Sunil Mamu")
            const words = text.split(/[\s,!?.]+/).filter(w => w.length > 0);
            if (words.length === 0) continue;

            const w1 = words[0].toLowerCase().replace(/[^a-zऀ-ॿ]/gi, '');
            if (!w1 || w1.length < 2 || stopWords.has(w1)) continue;

            // Skip if first word is a number
            if (/^\d+$/.test(w1)) continue;

            // Count first-word occurrences
            firstWordCounts[w1] = (firstWordCounts[w1] || 0) + 1;

            // If first word is a known address pattern, boost it
            if (addressPatterns.has(w1)) {
                addressCounts[w1] = (addressCounts[w1] || 0) + 2; // double weight
            }

            // Check 2-word combo: "Sunil Mamu", "Baby girl" etc.
            if (words.length >= 2) {
                const w2 = words[1].toLowerCase().replace(/[^a-zऀ-ॿ]/gi, '');
                if (w2 && w2.length >= 2 && !stopWords.has(w2)) {
                    const combo = `${w1} ${w2}`;
                    firstWordCounts[combo] = (firstWordCounts[combo] || 0) + 1;
                    if (addressPatterns.has(w1) || addressPatterns.has(w2)) {
                        addressCounts[combo] = (addressCounts[combo] || 0) + 2;
                    }
                }
            }
        }

        // Merge scores: address patterns get boosted
        const scores = {};
        for (const [word, count] of Object.entries(firstWordCounts)) {
            // Need at least 3 occurrences to be a real pattern
            if (count < 3) continue;
            scores[word] = count + (addressCounts[word] || 0);
        }

        // Find the word with highest score
        const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
        if (sorted.length === 0) return null;

        const [bestWord, bestScore] = sorted[0];

        // Must appear in at least 2% of user's messages to be meaningful
        const minThreshold = Math.max(3, myMsgs.length * 0.02);
        if (bestScore < minThreshold) return null;

        // Title-case the detected nickname
        return titleCase(bestWord);
    }

    // ── Master name resolver ──
    // Combines all strategies to find the best display name
    function resolveBestName(rawFolder, rawOtherName, senderNames, messages, myName) {
        // Strategy 1: Clean folder name
        const cleanedFolder = cleanRawName(rawFolder);

        // Strategy 2: Other person's sender name from messages
        const otherSender = senderNames?.find(n => n !== myName) || '';

        // Strategy 3: Detect nickname from message content
        const nickname = detectNicknameFromMessages(messages, myName);

        // Decision logic:
        let finalName = '';

        // If folder name is a real name (not phone/junk) → use it
        if (cleanedFolder && !isGarbageName(cleanedFolder)) {
            finalName = cleanedFolder;
        }
        // Else if sender name is real → use it
        else if (otherSender && !isGarbageName(otherSender)) {
            finalName = otherSender;
        }
        // Else if we detected a nickname → use it (this is the magic)
        else if (nickname) {
            finalName = nickname;
        }
        // Else use whatever sender name we have
        else if (otherSender) {
            finalName = otherSender;
        }
        // Last resort
        else {
            finalName = senderNames?.[0] || 'Friend';
        }

        // BUT — if nickname was detected AND folder/sender name exists,
        // check if nickname is MORE personal (people prefer nicknames on Wrapped)
        // If nickname frequency is high enough, prefer it over formal name
        if (nickname && finalName !== nickname) {
            // If nickname is a known relationship term, prefer it as subtitle
            // We'll return both: name + nickname
        }

        // Title case + truncate
        finalName = titleCase(finalName);
        if (finalName.length > 24) {
            finalName = finalName.slice(0, 22).trim() + '…';
        }

        return { name: finalName || 'Friend', nickname: nickname || null };
    }

    // ── Story controller ──
    class WrappedStory {
        constructor(slides, onEnd) {
            this.slides = slides;
            this.currentIndex = 0;
            this.duration = 6000; // 6s per slide (more time to read)
            this.startTime = null;
            this.animationFrameId = null;
            this.isPaused = false;
            this.onEnd = onEnd;
        }

        start() {
            this.currentIndex = 0;
            this.showSlide(0);
        }

        showSlide(index) {
            this.slides.forEach((el, i) => {
                el.classList.toggle('active', i === index);
            });

            const fills = document.querySelectorAll('#wrapped-overlay .wrapped-progress-fill');
            fills.forEach((fill, i) => {
                fill.style.transition = 'none';
                fill.style.width = i < index ? '100%' : '0%';
            });

            this.startTime = performance.now();
            this.isPaused = false;
            this.animateProgress();
        }

        animateProgress() {
            if (this.isPaused) return;
            const elapsed = performance.now() - this.startTime;
            const progress = Math.min((elapsed / this.duration) * 100, 100);

            const fills = document.querySelectorAll('#wrapped-overlay .wrapped-progress-fill');
            const fill = fills[this.currentIndex];
            if (fill) {
                fill.style.transition = 'none';
                fill.style.width = `${progress}%`;
            }

            if (progress < 100) {
                this.animationFrameId = requestAnimationFrame(() => this.animateProgress());
            } else {
                this.next();
            }
        }

        next() {
            cancelAnimationFrame(this.animationFrameId);
            if (this.currentIndex < this.slides.length - 1) {
                this.currentIndex++;
                this.showSlide(this.currentIndex);
            } else {
                this.pause();
                if (this.onEnd) this.onEnd();
            }
        }

        prev() {
            cancelAnimationFrame(this.animationFrameId);
            if (this.currentIndex > 0) {
                this.currentIndex--;
                this.showSlide(this.currentIndex);
            } else {
                this.showSlide(0);
            }
        }

        pause() {
            this.isPaused = true;
            cancelAnimationFrame(this.animationFrameId);
        }

        resume() {
            if (!this.isPaused) return;
            if (this.currentIndex === this.slides.length - 1) return;
            this.isPaused = false;
            const fills = document.querySelectorAll('#wrapped-overlay .wrapped-progress-fill');
            const fill = fills[this.currentIndex];
            const pct = parseFloat(fill?.style.width || '0');
            const elapsed = (pct / 100) * this.duration;
            this.startTime = performance.now() - elapsed;
            this.animateProgress();
        }

        destroy() {
            cancelAnimationFrame(this.animationFrameId);
        }
    }

    let activeStory = null;

    // ── Helpers ──
    function getHour(timeStr) {
        if (!timeStr) return 12;
        const isPM = /pm/i.test(timeStr);
        const isAM = /am/i.test(timeStr);
        const clean = timeStr.replace(/(?:am|pm)/i, '').trim();
        const parts = clean.split(':');
        if (parts.length < 2) return 12;
        let h = parseInt(parts[0], 10);
        if (isNaN(h)) return 12;
        if (isPM && h < 12) h += 12;
        if (isAM && h === 12) h = 0;
        return h;
    }

    function extractEmojis(text) {
        if (!text) return [];
        return text.match(/[\u{1F300}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{1F191}-\u{1F251}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{2318}-\u{27B0}]/gu) || [];
    }

    // ── Compute stats from messages ──
    function computeWrappedStats(messages) {
        const totalMessages = messages.length;

        // Sender breakdown
        const senderCounts = Object.create(null);
        messages.forEach(m => {
            if (m.sender) senderCounts[m.sender] = (senderCounts[m.sender] || 0) + 1;
        });
        const sorted = Object.entries(senderCounts).sort((a, b) => b[1] - a[1]);
        const s1 = sorted[0] || ['You', 0];
        const s2 = sorted[1] || ['Friend', 0];
        const s1Pct = totalMessages > 0 ? Math.round((s1[1] / totalMessages) * 100) : 50;
        const s2Pct = totalMessages > 0 ? Math.round((s2[1] / totalMessages) * 100) : 0;

        // All sender names for name fallback
        const allSenderNames = sorted.map(s => s[0]);
        const myName = window.kothaGetMyName ? window.kothaGetMyName() : s1[0];

        // Smart name resolution: folder → sender → nickname from messages
        const rawFolder = window.kothaGetCurrentChat ? window.kothaGetCurrentChat() : '';
        const rawOther = window.kothaGetOtherPersonName ? window.kothaGetOtherPersonName() : '';
        const { name: otherName, nickname: detectedNickname } = resolveBestName(
            rawOther || rawFolder, rawOther, allSenderNames, messages, myName
        );

        // Peak time
        const hours = Array(24).fill(0);
        const tc = { morning: 0, afternoon: 0, evening: 0, night: 0 };
        messages.forEach(m => {
            const h = getHour(m.time);
            if (h >= 0 && h < 24) hours[h]++;
            if (h >= 6 && h < 12) tc.morning++;
            else if (h >= 12 && h < 17) tc.afternoon++;
            else if (h >= 17 && h < 22) tc.evening++;
            else tc.night++;
        });
        let peak = 'night', pMax = tc.night;
        if (tc.morning > pMax) { peak = 'morning'; pMax = tc.morning; }
        if (tc.afternoon > pMax) { peak = 'afternoon'; pMax = tc.afternoon; }
        if (tc.evening > pMax) { peak = 'evening'; pMax = tc.evening; }

        const peakLabels = {
            morning: 'Early Birds 🌅',
            afternoon: 'Daytime Connectors ☀️',
            evening: 'Twilight Chatters 🌆',
            night: 'Midnight Owls 🦉',
        };

        // Top emojis
        const emojiCounts = {};
        messages.forEach(m => {
            if (m.text) extractEmojis(m.text).forEach(e => {
                emojiCounts[e] = (emojiCounts[e] || 0) + 1;
            });
        });
        const topEmojis = Object.entries(emojiCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(e => e[0]);

        // Vibe
        const romanceList = ['❤️', '💖', '💕', '💓', '😘', '😍', '🥰', '💜', '💙', '💚', '💛', '🧡', '🤍', '❣️', '😻'];
        const comedyList = ['😂', '🤣', '😭', '💀', '👽', '💩', '🤡', '🤷', '🤦'];
        const chillList = ['😎', '😴', '✌️', '🍵', '🍕', '🍻', '🍷', '🌿', '🌊', '🏡'];
        const supportList = ['👍', '🙌', '💯', '🔥', '👏', '👌', '⭐', '💪', '👑'];

        let rc = 0, cc = 0, ch = 0, sc = 0;
        Object.entries(emojiCounts).forEach(([e, c]) => {
            if (romanceList.includes(e)) rc += c;
            else if (comedyList.includes(e)) cc += c;
            else if (chillList.includes(e)) ch += c;
            else if (supportList.includes(e)) sc += c;
        });

        let vibe = 'Chill & Cozy ☕';
        let vibeDesc = 'Relaxed, warm chats with no rush — just cozy vibes.';
        const mv = Math.max(rc, cc, ch, sc);
        if (mv > 0) {
            if (mv === rc) { vibe = 'Romantic & Wholesome ✨'; vibeDesc = 'Hearts everywhere! Your bond is sweet and affectionate.'; }
            else if (mv === cc) { vibe = 'Chaotic Comedy 🤪'; vibeDesc = 'Non-stop laughter and inside jokes — you two are hilarious together.'; }
            else if (mv === sc) { vibe = 'Supportive Hype 🤝'; vibeDesc = "Fire, thumbs up, and crowns — you're each other's biggest cheerleader."; }
        }

        // Average words per message
        let totalWords = 0;
        let longestMsg = '', longestMsgLen = 0;
        messages.forEach(m => {
            if (m.text) {
                const wc = m.text.split(/\s+/).length;
                totalWords += wc;
                if (wc > longestMsgLen) { longestMsgLen = wc; longestMsg = m.text; }
            }
        });
        const avgWords = totalMessages > 0 ? Math.round(totalWords / totalMessages) : 0;

        // Date range
        let firstDate = '', lastDate = '';
        for (const m of messages) { if (m.date) { firstDate = m.date; break; } }
        for (let i = messages.length - 1; i >= 0; i--) { if (messages[i].date) { lastDate = messages[i].date; break; } }

        // ── Advanced analytics ──

        // Messages per day of week
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const dayFullNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const dayCounts = [0, 0, 0, 0, 0, 0, 0];
        const dateSet = new Set();
        const dateMsgCounts = {};

        function parseWrappedDate(str) {
            if (!str) return null;
            const s = String(str).trim();
            if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
                const [y, m, d] = s.split('-').map(Number);
                return new Date(y, m - 1, d);
            }
            const p = s.split(/[\/\-\.]/);
            if (p.length >= 3) {
                if (p[0].length === 4) return new Date(parseInt(p[0]), parseInt(p[1]) - 1, parseInt(p[2]));
                const yr = p[2].length === 2 ? Number('20' + p[2]) : Number(p[2]);
                return new Date(yr, parseInt(p[1]) - 1, parseInt(p[0]));
            }
            const fb = new Date(s);
            return isNaN(fb.getTime()) ? null : fb;
        }

        messages.forEach(m => {
            if (!m.date) return;
            dateSet.add(m.date);
            dateMsgCounts[m.date] = (dateMsgCounts[m.date] || 0) + 1;
            const d = parseWrappedDate(m.date);
            if (d && !isNaN(d.getTime())) dayCounts[d.getDay()]++;
        });

        const totalDays = dateSet.size || 1;
        const msgsPerDay = Math.round(totalMessages / totalDays);

        // Busiest day of week
        let busiestDayIdx = 0;
        dayCounts.forEach((c, i) => { if (c > dayCounts[busiestDayIdx]) busiestDayIdx = i; });
        const busiestDay = dayFullNames[busiestDayIdx];

        // Busiest single date
        let busiestDate = '', busiestDateCount = 0;
        Object.entries(dateMsgCounts).forEach(([dt, c]) => {
            if (c > busiestDateCount) { busiestDateCount = c; busiestDate = dt; }
        });

        // Chat streak (consecutive days)
        const sortedDates = [...dateSet].sort((a, b) => (parseWrappedDate(a)?.getTime() || 0) - (parseWrappedDate(b)?.getTime() || 0));
        let maxStreak = 1, curStreak = 1;
        for (let i = 1; i < sortedDates.length; i++) {
            const da = parseWrappedDate(sortedDates[i - 1]);
            const db = parseWrappedDate(sortedDates[i]);
            if (!da || !db) { curStreak = 1; continue; }
            const diff = Math.round((db - da) / 86400000);
            if (diff === 1) { curStreak++; if (curStreak > maxStreak) maxStreak = curStreak; }
            else curStreak = 1;
        }

        // Question marks count (who asks more)
        let s1Questions = 0, s2Questions = 0;
        messages.forEach(m => {
            if (m.text && m.text.includes('?')) {
                if (m.sender === s1[0]) s1Questions++;
                else s2Questions++;
            }
        });
        const totalQuestions = s1Questions + s2Questions;

        // Media count (messages with <Media omitted> or attachment)
        let mediaCount = 0;
        messages.forEach(m => {
            if (m.text && (/media omitted|image omitted|video omitted|audio omitted|sticker omitted|gif omitted|document omitted/i.test(m.text) || /\.(jpg|png|mp4|opus|webp)/i.test(m.text))) mediaCount++;
        });

        // Laughter count
        let laughCount = 0;
        messages.forEach(m => {
            if (m.text && (/ha{2,}|lol|lmao|rofl|😂|🤣|😭/i.test(m.text))) laughCount++;
        });

        // Late night ratio
        const lateNightPct = totalMessages > 0 ? Math.round((tc.night / totalMessages) * 100) : 0;

        // Who texts first (by date — first message of each day)
        let s1First = 0, s2First = 0;
        const openers = new Map();
        const seenDates = new Set();
        messages.forEach(m => {
            if (m.date && !seenDates.has(m.date)) {
                seenDates.add(m.date);
                openers.set(m.sender,(openers.get(m.sender)||0)+1);
                if (m.sender === s1[0]) s1First++;
                else s2First++;
            }
        });

        // Longest message preview (truncated)
        const longestMsgPreview = longestMsg.length > 80 ? longestMsg.slice(0, 77) + '...' : longestMsg;

        return {
            cardStats:{total:totalMessages,daysCount:totalDays,streak:maxStreak,topSenders:sorted,
                topStarter:[...openers].sort((a,b)=>b[1]-a[1])[0]||[s1[0],0],
                hours,weekdays:dayCounts,topEmojis,nightCount:hours[23]+hours.slice(0,5).reduce((a,b)=>a+b,0)},
            totalMessages, otherName,
            sender1Name: s1[0], sender1Percent: s1Pct,
            sender2Name: s2[0], sender2Percent: s2Pct,
            peakLabel: peakLabels[peak], peakPeriod: peak,
            timeCounts: tc,
            topEmojis, vibe, vibeDesc,
            avgWords, firstDate, lastDate, detectedNickname,
            // Advanced
            totalDays, msgsPerDay, totalWords,
            busiestDay, busiestDayIdx, dayCounts, dayNames,
            busiestDate, busiestDateCount,
            maxStreak, longestMsgLen, longestMsgPreview,
            totalQuestions, s1Questions, s2Questions,
            mediaCount, laughCount, lateNightPct,
            s1First, s2First,
        };
    }

    // ── Canvas export card — Instagram/Facebook story optimized (1080×1920) ──
    function exportWrappedCanvas(stats, action) {
        const lastIdx = document.querySelectorAll('.wrapped-slide').length - 1;
        exportSingleStoryCard(stats, lastIdx);
    }
    function fallbackDownload(blob, fname) {
        const dataUrl = URL.createObjectURL(blob);
        performDirectDownload(dataUrl, fname);
        setTimeout(() => URL.revokeObjectURL(dataUrl), 10000);
    }

    function syncDownload(canvas, fname) {
        try {
            canvas.toBlob((blob) => {
                if (!blob) { showToast('Canvas generation failed'); return; }
                const dataUrl = URL.createObjectURL(blob);
                showShareModal(dataUrl, blob, fname);
            }, 'image/png', 1.0);
        } catch (err) {
            console.error('Download error:', err);
            showToast('Error preparing image');
        }
    }

    function showShareModal(dataUrl, blob, fname) {
        // Remove existing modal if any
        const existing = document.getElementById('kotha-share-modal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.id = 'kotha-share-modal';
        modal.className = 'fixed inset-0 z-[10010] bg-black/80 backdrop-blur-md flex flex-col items-center justify-center p-4 transition-all duration-300 animate-in fade-in';

        // WhatsApp SVG
        const waIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="white"><path d="M12.031 21.082c-1.637 0-3.21-.424-4.63-1.229l-5.182 1.36 1.385-5.051a9.982 9.982 0 0 1-1.34-4.992c0-5.512 4.49-10 10.016-10 5.51 0 9.998 4.488 9.998 10s-4.488 10-9.998 10l-.249-.088zm-4.485-3.08l.31.184c1.28.762 2.768 1.164 4.296 1.164 4.595 0 8.337-3.74 8.337-8.335s-3.742-8.336-8.337-8.336-8.338 3.741-8.338 8.336c0 1.577.42 3.1 1.223 4.42l.202.333-1.1 4 4.107-1.077zm4.61-9.967c-.201-.448-.415-.456-.6-.464-.154-.008-.33-.008-.507-.008a.965.965 0 0 0-.693.32c-.24.256-.91.888-.91 2.16 0 1.272.932 2.504 1.063 2.68.13.176 1.828 2.792 4.43 3.856 2.6 1.064 2.6.704 3.064.64.464-.064 1.498-.608 1.708-1.2.21-.592.21-1.104.148-1.2-.063-.104-.24-.168-.508-.304-.268-.136-1.583-.784-1.83-8.872-.246-.088-.426-.088-.61-.312L15 15.655c-.177.216-.364.24-.62.104-.256-.128-1.132-.416-2.158-1.328-.797-.712-1.336-1.592-1.494-1.85-.157-.256-.017-.392.112-.52.115-.112.268-.304.4-.464.131-.152.176-.256.264-.424.088-.168.044-.32-.02-.456-.064-.136-.61-1.472-.835-2.016z"/></svg>`;

        // Insta SVG
        const igIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="white"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/></svg>`;

        // Download SVG
        const dlIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>`;

        modal.innerHTML = `
            <div class="bg-[#12141c] border border-gray-700/50 shadow-2xl rounded-[32px] p-6 w-full max-w-sm flex flex-col items-center relative" style="box-shadow: 0 25px 50px -12px rgba(99, 102, 241, 0.25);">
                <button class="absolute -top-4 -right-4 w-10 h-10 bg-gray-800 hover:bg-gray-700 border border-gray-600 rounded-full flex items-center justify-center text-white transition-transform active:scale-95" id="close-img-modal">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>
                
                <h3 class="text-white font-black text-xl mb-1 mt-2 tracking-tight">Share Your Stats</h3>
                <p class="text-gray-400 text-xs font-medium mb-5 text-center">Exported in high quality</p>
                
                <div class="relative w-full aspect-[9/16] max-h-[50vh] bg-gray-900 rounded-2xl overflow-hidden shadow-inner mb-6 border border-gray-800 flex items-center justify-center group">
                    <img src="${dataUrl}" class="w-full h-full object-contain pointer-events-none" />
                </div>
                
                <div class="flex flex-col gap-3 w-full">
                    <!-- WhatsApp Share -->
                    <button id="share-wa" class="w-full bg-[#25D366] hover:bg-[#20b858] text-white font-extrabold py-3.5 px-4 rounded-xl flex items-center justify-center gap-3 transition-transform active:scale-95">
                        ${waIcon} Share to WhatsApp
                    </button>
                    
                    <!-- Instagram Share -->
                    <button id="share-ig" class="w-full bg-gradient-to-r from-[#f09433] via-[#e6683c] via-[#dc2743] via-[#cc2366] to-[#bc1888] text-white font-extrabold py-3.5 px-4 rounded-xl flex items-center justify-center gap-3 transition-transform active:scale-95">
                        ${igIcon} Share to Instagram
                    </button>
                    
                    <!-- Download -->
                    <button id="share-dl" class="w-full bg-gray-800 hover:bg-gray-700 text-white font-extrabold py-3.5 px-4 rounded-xl flex items-center justify-center gap-3 transition-transform active:scale-95 border border-gray-700">
                        ${dlIcon} Download Image
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Close handling
        const closeMod = () => {
            modal.style.opacity = '0';
            setTimeout(() => { modal.remove(); URL.revokeObjectURL(dataUrl); }, 300);
        };
        modal.querySelector('#close-img-modal').addEventListener('click', closeMod);
        modal.addEventListener('click', (e) => { if (e.target === modal) closeMod(); });

        const isMobile = /iPad|iPhone|iPod|Android/i.test(navigator.userAgent);

        // Perform share if supported natively, otherwise fallback to download
        const executeShare = async (platform) => {
            const file = new File([blob], fname, { type: 'image/png' });

            // Native share is supported (Mobile Safari/Chrome)
            if (isMobile && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({
                        title: 'My Kotha Stats',
                        text: 'Check out my Kotha Wrapped from onlinekotha.com! ✨',
                        files: [file]
                    });
                    showToast(`Shared to ${platform}!`);
                } catch (err) {
                    if (err.name !== 'AbortError') {
                        console.warn('Share failed, downloading instead:', err);
                        performDirectDownload(dataUrl, fname);
                    }
                }
            } else {
                // Desktop fallback - web share API for files on desktop is buggy (creates local tmp paths)
                // Better to just download and tell them to share it
                performDirectDownload(dataUrl, fname);
                showToast(`Image downloaded! Open ${platform} to share it.`);
            }
        };

        modal.querySelector('#share-wa').addEventListener('click', () => {
            executeShare('WhatsApp');
        });

        modal.querySelector('#share-ig').addEventListener('click', () => {
            executeShare('Instagram');
        });

        modal.querySelector('#share-dl').addEventListener('click', () => {
            performDirectDownload(dataUrl, fname);
        });
    }

    function performDirectDownload(dataUrl, fname) {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = fname;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast('Image downloaded!');
    }

    // ═══════════════════════════════════════════════════════════════
    //  SINGLE STORY CARD EXPORT — 1080×1920 Instagram/WhatsApp story PNG
    // ═══════════════════════════════════════════════════════════════
    function exportSingleStoryCard(stats, idx) {
        if (typeof htmlToImage === 'undefined') {
            showToast('Export library not loaded. Please refresh.');
            return;
        }

        const overlay = document.getElementById('wrapped-overlay');
        const container = overlay ? overlay.querySelector('.wrapped-container') : null;
        if (!container) return;

        // Hide UI elements we don't want in the screenshot
        const actionBtns = overlay.querySelectorAll('.wrapped-action-btns');
        const ogDisplays = [];
        actionBtns.forEach(btn => {
            ogDisplays.push(btn.style.display);
            btn.style.display = 'none';
        });
        
        const closeBtn = document.getElementById('wrapped-close-btn');
        const progContainer = document.getElementById('wrapped-progress-container');
        const navTaps = overlay.querySelectorAll('.wrapped-nav-tap');
        
        if (closeBtn) closeBtn.style.opacity = '0';
        if (progContainer) progContainer.style.opacity = '0';
        navTaps.forEach(tap => tap.style.display = 'none');

        // Render the whole container (which includes active slide and background blobs)
        setTimeout(() => {
            htmlToImage.toCanvas(container, {
                backgroundColor: '#0a0a0f',
                pixelRatio: window.devicePixelRatio || 2
            }).then(canvas => {
                // Restore UI
                actionBtns.forEach((btn, i) => btn.style.display = ogDisplays[i]);
                if (closeBtn) closeBtn.style.opacity = '1';
                if (progContainer) progContainer.style.opacity = '1';
                navTaps.forEach(tap => tap.style.display = 'block');
                
                const fname = `${stats.otherName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_wrapped_${idx + 1}.png`;
                syncDownload(canvas, fname);
            }).catch(err => {
                // Restore UI on error
                actionBtns.forEach((btn, i) => btn.style.display = ogDisplays[i]);
                if (closeBtn) closeBtn.style.opacity = '1';
                if (progContainer) progContainer.style.opacity = '1';
                navTaps.forEach(tap => tap.style.display = 'block');
                console.error('html2canvas error:', err);
                showToast('Failed to export card.');
            });
        }, 150);
    }
    // ── Wrapped loading overlay (shown until THIS chat's messages are ready) ──
    function showWrappedLoader() {
        if (document.getElementById('wrapped-loader')) return;
        const el = document.createElement('div');
        el.id = 'wrapped-loader';
        el.className = 'wrapped-overlay';
        el.style.cssText = 'display:flex;align-items:center;justify-content:center;';
        el.innerHTML = `
            <div style="display:flex;flex-direction:column;align-items:center;gap:16px;color:#fff;">
                <div class="wrapped-spinner" style="width:54px;height:54px;border:4px solid rgba(255,255,255,0.15);border-top-color:#a78bfa;border-radius:50%;animation:wrappedSpin 0.8s linear infinite;"></div>
                <div style="font-weight:800;letter-spacing:0.5px;font-size:13px;">Building your Wrapped…</div>
                <button type="button" onclick="document.getElementById('wrapped-loader')?.remove()" style="padding:6px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.08);color:#e2e8f0;font-size:12px;font-weight:600;cursor:pointer;">Cancel</button>
            </div>`;
        document.body.appendChild(el);
    }
    function hideWrappedLoader() {
        const el = document.getElementById('wrapped-loader');
        if (el) el.remove();
    }

    
    // Keep results only while this particular message array is in use.
    const wrappedResults = new WeakMap();
    let storyLoad;
    function loadStoryEngine() {
        if (window.StoryEngine) return Promise.resolve(true);
        if (!storyLoad) {
            storyLoad = new Promise(resolve => {
                const script = document.createElement('script');
                script.src = '/js/story.js?v=60';
                script.onload = () => resolve(Boolean(window.StoryEngine));
                script.onerror = () => resolve(false);
                document.head.appendChild(script);
            }).finally(() => { storyLoad = null; });
        }
        return storyLoad;
    }

    async function openRecap(stats,msgs,chat) {
        const more=async()=>{
            await loadStoryEngine();
            if(window.kothaGetCurrentChat()!==chat)return;
            if(window.StoryEngine)window.StoryEngine.launch(stats,msgs,chat);
            else showToast('Could not load additional stories.');
        };
        if(!window.KothaCards || !window.HTMLDialogElement)return more();
        if(document.querySelector('.wk-modal'))return;
        const modal=document.createElement('dialog');
        modal.className='wk-modal notranslate';
        modal.setAttribute('aria-label','Chat Wrapped');
        modal.innerHTML=`<div class="wk-player"></div>
            <div class="wk-actions"><button>Save PNG</button><button>Share</button><button>Close</button></div>
            <div style="display:flex;align-items:center;justify-content:space-evenly;font-size:14px">
            <label><input type="checkbox" checked> Hide names</label>
            <button style="min-height:44px;color:inherit;text-decoration:underline">More stories →</button></div>`;
        const player=window.KothaCards.mount(modal.querySelector('.wk-player'),stats.cardStats,stats.monthLabel);
        const [save,share,close]=modal.querySelectorAll('.wk-actions button');
        const send=share=>window.KothaCards.save(player,share).catch(()=>showToast('Could not save this card.'));
        save.onclick=()=>send(false);
        share.onclick=()=>send(true);
        close.onclick=()=>modal.close();
        modal.querySelector('input').onchange=e=>player.mask(e.target.checked);
        modal.querySelector('label + button').onclick=()=>{modal.close();more();};
        modal.onclose=()=>modal.remove();
        document.body.append(modal);
        modal.showModal();
    }

    // ── Launch Wrapped ──
    window.kothaMonthlyWrapped = month => launchWrapped(month);
    async function launchWrapped(period) {
        const month = typeof period === 'string' && /^\d{4}-\d{2}$/.test(period) ? period : null;
        const targetChat = window.kothaGetCurrentChat ? window.kothaGetCurrentChat() : null;
        if (!targetChat) { showToast('Open a chat first!'); return; }

        // Wait until the messages currently loaded belong to the chat the user
        // clicked on — prevents showing a previous chat's Wrapped (no mismatch).
        if (document.getElementById('wrapped-loader')) return;
        showWrappedLoader();
        const loader = document.getElementById('wrapped-loader');
        try {
            const t0 = Date.now();
            while (window.kothaChatLoading || window.kothaLoadedChat !== targetChat) {
                if (!loader?.isConnected) return;
                if (window.kothaGetCurrentChat && window.kothaGetCurrentChat() !== targetChat) {
                    // User switched to a different chat mid-load — abort silently.
                    hideWrappedLoader();
                    return;
                }
                if (Date.now() - t0 > 15000) {
                    hideWrappedLoader();
                    showToast('Chat is taking too long to load. Try again.');
                    return;
                }
                await new Promise(r => setTimeout(r, 80));
            }
            if (!loader?.isConnected) return;
            if(!window.KothaCards || !window.HTMLDialogElement) await loadStoryEngine();
            if (!loader.isConnected) return;
        } finally {
            loader?.remove();
        }
        if (window.kothaLoadedChat !== targetChat || window.kothaGetCurrentChat() !== targetChat) return;
        if (!window.KothaCards && !window.StoryEngine) { showToast('Could not load Wrapped. Please try again.'); return; }

        const raw = window.kothaGetAllMessages();
        if (!raw?.length) { showToast('Open a chat first!'); return; }
        if (month) {
            const selected = raw.filter(m => m.sender && m.type !== 'system' && m.date?.slice(0,7) === month);
            if (selected.length < 5) return showToast('Choose a month with at least five messages.');
            const stats = computeWrappedStats(selected);
            stats.monthLabel = new Date(month+'-01T12:00:00').toLocaleDateString('en',{month:'short',year:'numeric'});
            return openRecap(stats,selected,targetChat);
        }
        let result = wrappedResults.get(raw);
        if (!result || result.length !== raw.length || result.chat !== targetChat) {
            const msgs = raw.filter(m => m.sender && m.type !== 'system');
            if (msgs.length < 5) { showToast('Need at least 5 messages for Wrapped!'); return; }
            const stats = computeWrappedStats(msgs);
            result = { chat: targetChat, length: raw.length, msgs, stats };
            wrappedResults.set(raw, result);
        }
        openRecap(result.stats, result.msgs, targetChat);
    }

    function exportStatsCanvas(stats, action) {
        try {
            const C = document.createElement('canvas');
            const W = 1080, H = 1920;
            C.width = W; C.height = H;
            const ctx = C.getContext('2d');
            if (!ctx) { showToast('Canvas not supported'); return; }

            // ── Background ──
            const bg = ctx.createLinearGradient(0, 0, W, H);
            bg.addColorStop(0, '#0f0720');
            bg.addColorStop(0.35, '#1a0d3a');
            bg.addColorStop(0.65, '#120a2e');
            bg.addColorStop(1, '#080510');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, W, H);

            // Glow orbs (Quiet Graphite + Pine Emerald)
            const orbs = [
                [180, 240, '#0d6e52', 420, 0.22],
                [900, 400, '#34d399', 350, 0.14],
                [540, 960, '#94a3b8', 500, 0.10],
                [200, 1500, '#0d6e52', 380, 0.14],
                [850, 1650, '#34d399', 300, 0.16],
            ];
            orbs.forEach(([x, y, hex, r, alpha]) => {
                const hr = parseInt(hex.slice(1, 3), 16), hg = parseInt(hex.slice(3, 5), 16), hb = parseInt(hex.slice(5, 7), 16);
                const g = ctx.createRadialGradient(x, y, 0, x, y, r);
                g.addColorStop(0, `rgba(${hr},${hg},${hb},${alpha})`);
                g.addColorStop(0.6, `rgba(${hr},${hg},${hb},${alpha * 0.3})`);
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, W, H);
            });

            // Noise texture
            for (let i = 0; i < 3000; i++) {
                const nx = Math.random() * W, ny = Math.random() * H;
                ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.015})`;
                ctx.fillRect(nx, ny, 1, 1);
            }

            ctx.textBaseline = 'top';

            // ── Top branding bar ──
            ctx.textAlign = 'left';
            ctx.font = '800 28px -apple-system, "Segoe UI", sans-serif';
            ctx.fillStyle = '#34d399';
            ctx.fillText('✦ KOTHA STATS', 80, 100);
            ctx.textAlign = 'right';
            ctx.font = '800 24px -apple-system, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.7)';
            ctx.fillText('onlinekotha.com', W - 80, 104);

            // Thin accent line
            const lineGrad = ctx.createLinearGradient(80, 0, W - 80, 0);
            lineGrad.addColorStop(0, '#34d399');
            lineGrad.addColorStop(0.5, '#94a3b8');
            lineGrad.addColorStop(1, '#34d399');
            ctx.fillStyle = lineGrad;
            ctx.fillRect(80, 148, W - 160, 3);

            // ── Title section ──
            ctx.textAlign = 'left';
            ctx.font = '900 72px -apple-system, "Segoe UI", sans-serif';
            ctx.fillStyle = '#fff';
            ctx.fillText('Chat Analytics', 80, 200);

            let nameFont = 80;
            ctx.font = `900 ${nameFont}px -apple-system, "Segoe UI", sans-serif`;
            const nameVal = `with ${stats.contactName}`;
            while (ctx.measureText(nameVal).width > W - 180 && nameFont > 40) {
                nameFont -= 2;
                ctx.font = `900 ${nameFont}px -apple-system, sans-serif`;
            }
            const nameGrad = ctx.createLinearGradient(80, 290, 600, 290);
            nameGrad.addColorStop(0, '#f3f4f6');
            nameGrad.addColorStop(0.6, '#34d399');
            nameGrad.addColorStop(1, '#6ee7b7');
            ctx.fillStyle = nameGrad;
            ctx.fillText(nameVal, 80, 290);

            // ── Big Total Messages Box ──
            const cardY = 410;
            ctx.beginPath();
            roundedRect(ctx, 80, cardY, W - 160, 240, 32);
            ctx.fillStyle = 'rgba(255,255,255,0.04)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.08)';
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.font = '800 22px -apple-system, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.4)';
            ctx.letterSpacing = '3px';
            ctx.fillText('TOTAL MESSAGES EXCHANGED', 120, cardY + 40);
            ctx.letterSpacing = '0px';

            ctx.font = '900 110px -apple-system, sans-serif';
            const numGrad = ctx.createLinearGradient(120, cardY + 70, 120, cardY + 200);
            numGrad.addColorStop(0, '#ffffff');
            numGrad.addColorStop(1, '#34d399');
            ctx.fillStyle = numGrad;
            ctx.fillText(stats.totalMsgs.toLocaleString(), 120, cardY + 80);

            // ── Grid row: Media & Links ──
            const gridY = cardY + 280;
            const gridItemW = (W - 200) / 2;

            // Media
            ctx.beginPath(); roundedRect(ctx, 80, gridY, gridItemW, 180, 24);
            ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.stroke();
            ctx.font = '800 18px -apple-system, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            ctx.fillText('MEDIA SHARED', 110, gridY + 30);
            ctx.font = '900 48px -apple-system, sans-serif';
            ctx.fillStyle = '#c084fc';
            ctx.fillText(stats.totalMedia.toLocaleString(), 110, gridY + 75);

            // Links
            ctx.beginPath(); roundedRect(ctx, 80 + gridItemW + 40, gridY, gridItemW, 180, 24);
            ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.stroke();
            ctx.font = '800 18px -apple-system, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            ctx.fillText('LINKS SHARED', 80 + gridItemW + 70, gridY + 30);
            ctx.font = '900 48px -apple-system, sans-serif';
            ctx.fillStyle = '#34d399';
            ctx.fillText(stats.totalLinks.toLocaleString(), 80 + gridItemW + 70, gridY + 75);

            // ── First Message row ──
            const fRowY = gridY + 220;
            ctx.beginPath(); roundedRect(ctx, 80, fRowY, W - 160, 110, 20);
            ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.stroke();
            ctx.font = '800 18px -apple-system, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            ctx.fillText('FIRST MESSAGE SENT', 110, fRowY + 25);
            ctx.font = 'bold 32px -apple-system, sans-serif';
            ctx.fillStyle = '#f59e0b';
            ctx.fillText(stats.firstDate, 110, fRowY + 55);

            // ── Contributors section ──
            const contY = fRowY + 160;
            ctx.font = '800 22px -apple-system, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.4)';
            ctx.fillText('TOP CONTRIBUTORS', 80, contY);

            let currentItemY = contY + 45;
            stats.contributors.forEach((c, idx) => {
                const [sName, count, pct] = c;
                ctx.font = 'bold 28px -apple-system, sans-serif';
                const color = idx === 0 ? '#34d399' : idx === 1 ? '#e2e8f0' : '#94a3b8';
                ctx.fillStyle = color;
                ctx.fillText(sName, 80, currentItemY);
                ctx.textAlign = 'right';
                ctx.fillText(`${count.toLocaleString()} (${pct}%)`, W - 80, currentItemY);
                ctx.textAlign = 'left';

                // Bar
                ctx.beginPath(); roundedRect(ctx, 80, currentItemY + 42, W - 160, 14, 7);
                ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fill();
                const fillW = Math.max(4, (W - 160) * pct / 100);
                ctx.beginPath(); roundedRect(ctx, 80, currentItemY + 42, fillW, 14, 7);
                ctx.fillStyle = color; ctx.fill();

                currentItemY += 85;
            });

            // ── Highlights Row: Peak Day, Night Owls, Laughs ──
            if (stats && (stats.peakDay || stats.nightMsgs !== undefined)) {
                const hlY = currentItemY + 30;
                const hlW = (W - 200) / 3;

                // Card 1: Peak Day
                ctx.beginPath(); roundedRect(ctx, 80, hlY, hlW, 130, 20);
                ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
                ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.stroke();
                ctx.font = '800 16px -apple-system, sans-serif';
                ctx.fillStyle = '#94a3b8';
                ctx.fillText('PEAK DAY', 105, hlY + 25);
                ctx.font = '900 30px -apple-system, sans-serif';
                ctx.fillStyle = '#ffffff';
                ctx.fillText(stats.peakDay || '-', 105, hlY + 65);

                // Card 2: Night Owls
                ctx.beginPath(); roundedRect(ctx, 80 + hlW + 20, hlY, hlW, 130, 20);
                ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
                ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.stroke();
                ctx.font = '800 16px -apple-system, sans-serif';
                ctx.fillStyle = '#f472b6';
                ctx.fillText('NIGHT OWLS 🌙', 80 + hlW + 45, hlY + 25);
                ctx.font = '900 30px -apple-system, sans-serif';
                ctx.fillStyle = '#f472b6';
                ctx.fillText((stats.nightMsgs || 0).toLocaleString(), 80 + hlW + 45, hlY + 65);

                // Card 3: Laughs
                ctx.beginPath(); roundedRect(ctx, 80 + (hlW + 20) * 2, hlY, hlW, 130, 20);
                ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
                ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.stroke();
                ctx.font = '800 16px -apple-system, sans-serif';
                ctx.fillStyle = '#fbbf24';
                ctx.fillText('LAUGHS 😂', 80 + (hlW + 20) * 2 + 25, hlY + 25);
                ctx.font = '900 30px -apple-system, sans-serif';
                ctx.fillStyle = '#fbbf24';
                ctx.fillText((stats.laughCount || 0).toLocaleString(), 80 + (hlW + 20) * 2 + 25, hlY + 65);
            }

            // ── Footer ──
            ctx.fillStyle = lineGrad;
            ctx.fillRect(80, H - 220, W - 160, 2);

            ctx.textAlign = 'center';
            ctx.font = '800 28px -apple-system, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.5)';
            ctx.fillText('Generate your own stats at', W / 2, H - 180);

            // Beautiful Pill Badge for onlinekotha.com
            ctx.beginPath();
            roundedRect(ctx, W / 2 - 220, H - 135, 440, 70, 35);
            const badgeGrad = ctx.createLinearGradient(W / 2 - 220, 0, W / 2 + 220, 0);
            badgeGrad.addColorStop(0, '#0d6e52');
            badgeGrad.addColorStop(1, '#047857');
            ctx.fillStyle = badgeGrad;
            ctx.fill();

            // Shadow / glow for badge
            ctx.shadowColor = 'rgba(52, 211, 153, 0.35)';
            ctx.shadowBlur = 20;
            ctx.fill();
            ctx.shadowBlur = 0; // reset

            ctx.font = '900 32px -apple-system, sans-serif';
            ctx.fillStyle = '#ffffff';
            ctx.fillText('onlinekotha.com', W / 2, H - 117);

            // ── Export ──
            const fname = `${stats.contactName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_kotha_stats.png`;
            if (action === 'copy') {
                if (navigator.clipboard && window.ClipboardItem) {
                    try {
                        const copyPromise = new Promise((resolve, reject) => {
                            C.toBlob((blob) => {
                                if (blob) resolve(blob);
                                else reject(new Error('Canvas to blob failed'));
                            }, 'image/png', 1.0);
                        });
                        navigator.clipboard.write([
                            new ClipboardItem({ 'image/png': copyPromise })
                        ]).then(() => {
                            showToast('✅ Copied to clipboard!');
                        }).catch((err) => {
                            console.error('Clipboard write error, falling back to download:', err);
                            C.toBlob((blob) => {
                                if (blob) fallbackDownload(blob, fname);
                            }, 'image/png', 1.0);
                        });
                    } catch (e) {
                        console.error('ClipboardItem promise error, falling back:', e);
                        C.toBlob((blob) => {
                            if (blob) fallbackDownload(blob, fname);
                        }, 'image/png', 1.0);
                    }
                } else {
                    C.toBlob((blob) => {
                        if (blob) fallbackDownload(blob, fname);
                    }, 'image/png', 1.0);
                }
            } else {
                syncDownload(C, fname);
            }

        } catch (err) {
            console.error('Stats export error:', err);
            showToast('Export failed — ' + (err.message || 'unknown error'));
        }
    }

    window.kothaExportStatsCard = exportStatsCanvas;

    // ── Init ──
    function initWrapped() {
        const btn = document.getElementById('btn-wrapped');
        if (btn) btn.addEventListener('click', launchWrapped);
        const btn2 = document.getElementById('btn-wrapped-2');
        if (btn2) btn2.addEventListener('click', launchWrapped);
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initWrapped);
    } else {
        initWrapped();
    }
})();
