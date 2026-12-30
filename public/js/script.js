// Show both choices without blocking a first import or the last free reply.
function hasKothaPro(user = window.__USER__) {
    return Boolean(user && (user.is_admin || user.is_impersonating ||
        ['paid', 'pro', 'lifetime'].includes(user.effective_plan || user.plan)));
}

window.openUpgradeModal = function(reason) {
    const modal = document.getElementById('upgrade-modal');
    if (hasKothaPro() || !modal || modal.open) return;
    window.trackKothaEvent?.('plans_viewed');
    const guest = window.__IS_GUEST__;
    const exhausted = window.__AI_REMAINING__ === 0;
    const importLimit = typeof reason === 'string' && /import|allows up to/i.test(reason);
    document.getElementById('upgrade-modal-title').textContent = importLimit
        ? 'Make room for more chats' : exhausted ? 'Keep chatting with AI' : 'Unlock Kotha Pro';
    document.getElementById('upgrade-modal-subtitle').textContent = reason || (exhausted
        ? 'Your free AI replies are used up. You can still read and search your chats.'
        : 'Both options include the same features. Choose how you want to pay.');
    document.getElementById('pro-billing').textContent = guest
        ? 'Sign in first, then review your payment at checkout.'
        : 'Prices in USD. Review the total at checkout.';
    document.getElementById('pro-error').textContent = '';
    modal.classList.remove('hidden');
    modal.showModal();
};

window.closeUpgradeModal = function() {
    document.getElementById('upgrade-modal')?.close();
};

document.addEventListener('DOMContentLoaded', () => {
    const chatContainer = document.getElementById('chat-container');
    const scrollArea = document.getElementById('chat-scroll-area');
    const headerName = document.getElementById('chat-header-name');
    const headerAvatar = document.getElementById('header-avatar');
    const sidebarAvatar = document.getElementById('sidebar-avatar');
    const sidebarTitle = document.getElementById('chats-header-label') || document.getElementById('sidebar-title');
    const statsInfo = document.getElementById('stats-info');
    const searchBox = document.getElementById('search-box');
    const payBtn = document.getElementById('modal-pay-btn');
    const payMonthlyBtn = document.getElementById('modal-pay-monthly-btn');

    const plans = document.getElementById('upgrade-modal');
    const strip = document.getElementById('pro-strip');
    const summary = document.getElementById('pro-summary');
    const proButtons = [payBtn, payMonthlyBtn];
    const compactKey = () => 'kotha:plans:compact:' + (window.__USER__?.id || 'guest');
    let minimized = false;
    let lastRemaining;
    let busy = false;

    plans.addEventListener('close', () => {
        if (!plans.open) plans.classList.add('hidden');
    });
    plans.querySelectorAll('.pro-close,.pro-stay').forEach(button =>
        button.addEventListener('click', window.closeUpgradeModal));
    document.querySelectorAll('#pro-open,.pro-inline').forEach(button =>
        button.addEventListener('click', () => window.openUpgradeModal()));
    document.getElementById('pro-less').addEventListener('click', () => {
        minimized = true;
        try { localStorage.setItem(compactKey(), '1'); } catch {}
        window.renderKothaPlans();
        document.getElementById('pro-open').focus();
    });

    window.renderKothaPlans = function() {
        const guest = Boolean(window.__IS_GUEST__);
        const isPaidOrUnknown = typeof window.__IS_GUEST__ === 'undefined' || hasKothaPro();
        const hidePlans = isPaidOrUnknown || guest;
        strip.hidden = hidePlans;
        document.querySelectorAll('.pro-inline').forEach(b => { b.hidden = hidePlans; });
        document.getElementById('profile-upgrade-btn')?.classList.toggle('hidden', isPaidOrUnknown);
        const pill = document.getElementById('ai-quota-pill');
        const remaining = window.__AI_REMAINING__;
        if (isPaidOrUnknown) {
            pill.classList.add('hidden');
            if (plans.open) plans.close();
            return;
        }
        const empty = remaining === 0;
        const low = Number.isFinite(remaining) && remaining <= (guest ? 3 : 5);
        if (!hidePlans) {
            strip.classList.toggle('compact', minimized);
            summary.textContent = empty ? 'Free replies used · $6/mo or $49 once'
                : 'Pro · $6/month or $49 lifetime';
            strip.querySelector('span').textContent = empty ? 'Continue with unlimited AI replies' : 'Unlimited AI replies and chat imports';
        }
        pill.classList.toggle('hidden', !low);
        if (!low) return;
        document.getElementById('ai-quota-pill-text').textContent = empty
            ? (guest ? 'Preview finished · Sign in free for 12 AI replies' : 'Free replies used. Your archive is still available.')
            : remaining + ' free AI ' + (remaining === 1 ? 'reply' : 'replies') + ' left';
        const cta = document.getElementById('ai-quota-pill-cta');
        cta.textContent = guest ? 'Sign in free' : 'View Pro';
        cta.onclick = () => guest ? window.openAuthModal('Sign in free to save your chat and get 12 more AI replies.') : window.openUpgradeModal();
    };
    window.kothaUpdateAiQuota = function(remaining, limit) {
        if (remaining === 0 && lastRemaining > 0) minimized = false;
        lastRemaining = remaining;
        window.__AI_REMAINING__ = remaining;
        const label = document.getElementById('my-email-display');
        if (label && window.__IS_GUEST__ && Number.isFinite(remaining)) {
            const totalLimit = (typeof limit === 'number' && limit > 0) ? limit : 5;
            const leftCount = Math.max(0, Math.min(remaining, totalLimit));
            label.textContent = leftCount + '/' + totalLimit + ' preview left';
            label.title = leftCount + ' of ' + totalLimit + ' free preview replies left';
        }
        window.renderKothaPlans();
    };
    Promise.resolve(window.__AUTH_READY__).then(() => {
        try { minimized = localStorage.getItem(compactKey()) === '1'; } catch {}
        const user = window.__USER__;
        const guest = window.__GUEST_STATUS__;
        window.kothaUpdateAiQuota(user?.ai_messages_remaining ?? guest?.aiMsgsRemaining ?? null,
            user?.ai_messages_limit ?? guest?.maxAiMsgs);
    });

    function resetCheckout() {
        busy = false;
        for (const b of proButtons) {
            if (b.dataset.original) b.innerHTML = b.dataset.original;
            b.disabled = false;
        }
    }
    window.addEventListener('pageshow', event => { if (event.persisted) resetCheckout(); });
    async function handlePayment(planType) {
        if (busy) return;
        busy = true;
        await window.__AUTH_READY__;
        if (hasKothaPro()) {
            window.closeUpgradeModal();
            resetCheckout();
            return;
        }
        const signIn = '/login?next=' + encodeURIComponent('/app?checkout=' + planType);
        if (window.__IS_GUEST__ || !window.__USER__?.id) {
            if (!window.openAuthModal) return location.assign(signIn);
            window.closeUpgradeModal();
            resetCheckout();
            window.openAuthModal('Sign in to continue to checkout.', '/app?checkout=' + planType);
            return;
        }
        const btn = planType === 'pro_lifetime' ? payBtn : payMonthlyBtn;
        for (const b of proButtons) b.disabled = true;
        btn.dataset.original = btn.innerHTML;
        btn.textContent = 'Opening checkout…';
        document.getElementById('pro-error').textContent = '';
        try {
            window.trackKothaEvent?.('plan_selected', {plan:planType});
            const resp = await fetch('/api/dodo/create-checkout', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ plan: planType })
            });
            if (resp.status === 401) return location.assign(signIn);
            const data = await resp.json();
            const url = data.url || data.checkout_url;
            if (!resp.ok || !url) throw new Error(data.error || 'Checkout unavailable. Please try again.');
            location.assign(url);
        } catch (err) {
            resetCheckout();
            if (!plans.open) window.openUpgradeModal();
            document.getElementById('pro-error').textContent = err.message || 'Please try again.';
        }
    }

    const headerRenameBtn = document.getElementById('header-rename-btn');
    if (headerRenameBtn) {
        headerRenameBtn.addEventListener('click', async () => {
            if (!currentChat) return;
            let currentName = headerName.innerText;
            const subTitle = headerName.querySelector('span');
            if (subTitle) currentName = currentName.replace(subTitle.innerText, '').trim();
            
            const newName = prompt(`Rename "${currentName}" to:`, currentName);
            if (!newName || !newName.trim() || newName.trim() === currentName) return;
            const cleanNewName = newName.trim();
            try {
                const r = await fetch(`/api/chats/${encodeURIComponent(currentChat)}/rename`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ newName: cleanNewName })
                });
                if (!r.ok) throw new Error('Rename failed');
                
                if (!window._chatMetaCache) window._chatMetaCache = {};
                if (!window._chatMetaCache[currentChat]) window._chatMetaCache[currentChat] = {};
                window._chatMetaCache[currentChat].contactName = cleanNewName;
                window._chatMetaCache[currentChat].customName = cleanNewName;
                
                headerName.innerText = cleanNewName;
                if (subTitle) headerName.appendChild(subTitle);
                
                if (typeof renderChatList === 'function' && loadedChats) {
                    renderChatList(loadedChats, currentChat);
                }
            } catch (err) {
                alert('Rename failed: ' + err.message);
            }
        });
    }

    if (payBtn) {
        payBtn.addEventListener('click', () => handlePayment('pro_lifetime'));
    }
    if (payMonthlyBtn) {
        payMonthlyBtn.addEventListener('click', () => handlePayment('pro_monthly'));
    }

    // Auto-trigger checkout or payment verification if URL param is present
    const urlParams = new URLSearchParams(window.location.search);
    const paymentStatus = urlParams.get('payment');
    if (paymentStatus === 'success') {
        setTimeout(async () => {
            try {
                const r = await fetch('/api/auth/me');
                const d = await r.json();
                if (d.user) { window.__USER__ = d.user; window.renderKothaPlans(); }
            } catch {}
            if (window.kothaToast) {
                window.kothaToast(window.__USER__?.effective_plan === 'paid'
                    ? 'Welcome to Kotha Pro! All unlimited features are active.'
                    : 'Checking your payment. Refresh to see your plan status.');
            }
            const cleanUrl = window.location.pathname;
            window.history.replaceState({}, '', cleanUrl);
        }, 500);
    }
    const checkoutPlan = urlParams.get('checkout');
    if (checkoutPlan === 'pro_lifetime' || checkoutPlan === 'pro_monthly' || checkoutPlan === '1') {
        const plan = checkoutPlan === '1' ? 'pro_lifetime' : checkoutPlan;
        urlParams.delete('checkout');
        history.replaceState({}, '', location.pathname + (urlParams.size ? '?' + urlParams : '') + location.hash);
        Promise.resolve(window.__AUTH_READY__).then(() => {
            if (window.__IS_GUEST__) window.openUpgradeModal();
            else handlePayment(plan);
        });
    }
    
    // Auto-trigger demo or import modal from URL
    const actionParam = urlParams.get('action');
    const chatParam = urlParams.get('chat');
    const authParam = urlParams.get('auth');
    const demoParam = urlParams.get('demo') || (actionParam === 'demo') || (chatParam === 'sample_demo');

    let queuedMoment = null;
    window.kothaQueueMoment = (chat, key) => {
        if (chat && ['first','busy','wrapped'].includes(key)) queuedMoment = {chat,key};
    };
    if (demoParam) {
        setTimeout(() => {
            if (actionParam === 'demo') window.kothaQueueMoment(window.__SAMPLE_CHAT_DATA__?.name || 'Sample Chat (Sarah & Alex)', urlParams.get('moment'));
            if (typeof window.openSampleChat === 'function') window.openSampleChat();
        }, 350);
    }

    // Chat Interface Logic
    const searchActionBtn = document.getElementById('search-action-btn');
    const searchClearBtn = document.getElementById('search-clear-btn');
    const resultsList = document.getElementById('results-list');

    // Search Modal Elements
    const searchModal = document.getElementById('search-modal');
    const closeSearchModalBtn = document.getElementById('close-search-modal');
    const searchModalResults = document.getElementById('search-modal-results');
    const searchModalStats = document.getElementById('search-modal-stats');

    const closeSearchModal = () => {
        if (!searchModal) return;
        searchModal.classList.remove('opacity-100');
        searchModal.classList.add('opacity-0');
        setTimeout(() => {
            searchModal.classList.add('hidden');
        }, 300);
    };

    if (closeSearchModalBtn) {
        closeSearchModalBtn.addEventListener('click', closeSearchModal);
    }
    if (searchModal) {
        searchModal.addEventListener('click', (e) => {
            if (e.target === searchModal) closeSearchModal();
        });
    }

    // Quick buttons
    const btnTop = document.getElementById('btn-top');
    const btnBottom = document.getElementById('btn-bottom');
    const btnMedia = document.getElementById('btn-media');
    
    const btnTop2 = document.getElementById('btn-top-2');
    const btnBottom2 = document.getElementById('btn-bottom-2');
    const btnMedia2 = document.getElementById('btn-media-2');

    // Mobile Sidebar Elements
    const sidebar = document.getElementById('sidebar');
    const openSidebarBtn = document.getElementById('open-sidebar-btn');
    const closeSidebarBtn = document.getElementById('close-sidebar-btn');

    // Modal Elements
    const mediaModal = document.getElementById('media-modal');
    const closeModal = document.getElementById('close-modal');
    const modalContent = document.getElementById('modal-content');

    const btnAnalytics = document.getElementById('btn-analytics');
    const btnAnalytics2 = document.getElementById('btn-analytics-2');
    const analyticsModal = document.getElementById('analytics-modal');
    const closeAnalytics = document.getElementById('close-analytics');
    const dynamicHeaderDate = document.getElementById('dynamic-header-date');

    let allMessages = [];
    window.getAllMessages = () => allMessages;
    let displayedMessages = [];
    let otherPersonName = "Contact";
    let currentFilterType = 'all'; // 'all' | 'links' | 'media' | 'stickers' | 'bookmarks'
    let currentFilterDate = null;
    let activeSenderFilter = null;

    const firstUnicodeChar = (str, fallback = '?') => {
        const chars = Array.from(String(str || '').trim());
        return (chars[0] || fallback).toUpperCase();
    };

    function getBookmarkStorageKey(chatName) {
        return 'kotha_bookmarks_' + (chatName || currentChat || 'default');
    }
    function getBookmarkedIds(chatName) {
        try {
            const raw = localStorage.getItem(getBookmarkStorageKey(chatName));
            const arr = raw ? JSON.parse(raw) : [];
            return new Set(Array.isArray(arr) ? arr.map(String) : []);
        } catch {
            return new Set();
        }
    }
    window.kothaSavedMoments = () => getBookmarkedIds(currentChat);
    window.kothaToggleBookmark = function(msgId, btnEl) {
        if (!currentChat || msgId === undefined || msgId === null) return false;
        const key = getBookmarkStorageKey(currentChat);
        const set = getBookmarkedIds(currentChat);
        const sid = String(msgId);
        let added = false;
        if (set.has(sid)) {
            set.delete(sid);
        } else {
            set.add(sid);
            added = true;
        }
        try {
            localStorage.setItem(key, JSON.stringify([...set]));
        } catch {}
        if (btnEl) {
            btnEl.classList.toggle('is-bookmarked', added);
            btnEl.setAttribute('aria-pressed', added ? 'true' : 'false');
            btnEl.title = added ? 'Remove saved moment' : 'Save favorite moment';
            btnEl.innerHTML = added ? '★' : '☆';
            btnEl.style.color = added ? '#f59e0b' : '';
            btnEl.style.opacity = added ? '1' : '';
        }
        if (typeof window.updateFilterCounts === 'function') window.updateFilterCounts();
        if (currentFilterType === 'bookmarks' && typeof window.setChatFilter === 'function') {
            window.setChatFilter('bookmarks');
        }
        if (window.kothaToast) {
            window.kothaToast(added ? 'Saved to Starred Moments' : 'Removed from Starred Moments');
        }
        return added;
    };

    function isLinkMessage(msg) {
        if (!msg || !msg.text) return false;
        const text = msg.text;
        return /(https?:\/\/[^\s]+|www\.[^\s]+|[a-zA-Z0-9.-]+\.(?:com|org|net|in|co|io|app|ai|me|ly|be|edu|gov)\b[^\s]*)/i.test(text);
    }
    window.isLinkMessage = isLinkMessage;

    function isMediaMessage(msg) {
        if (!msg) return false;
        if (msg.attachment && msg.type !== 'system') return true;
        if (msg.type === 'image' || msg.type === 'video' || msg.type === 'audio' || msg.type === 'sticker' || msg.type === 'document' || msg.type === 'media') return true;
        if (msg.text) {
            const t = msg.text.toLowerCase();
            if (/<(image|video|audio|document|file|sticker):/i.test(t)) return true;
            const mediaIndicators = [
                'image omitted', 'video omitted', 'audio omitted', 'document omitted', 'photo omitted', 'sticker omitted',
                'multimedia omitido', 'archivo omitido', 'mídia omitida', 'arquivo anexado', 'archivo adjunto',
                '.jpg', '.jpeg', '.png', '.mp4', '.mov', '.mp3', '.opus', '.m4a', '.pdf', '.docx', '.webp'
            ];
            if (mediaIndicators.some(ext => t.includes(ext))) return true;
        }
        return false;
    }
    window.isMediaMessage = isMediaMessage;

    function isStickerMessage(msg) {
        if (!msg) return false;
        if (msg.type === 'sticker') return true;
        if (msg.attachment && (msg.attachment.toLowerCase().endsWith('.webp') || msg.attachment.toUpperCase().startsWith('STK-'))) return true;
        if (msg.text) {
            const t = msg.text.toLowerCase();
            if (/<sticker:/i.test(t)) return true;
            if (t.includes('sticker omitted') || t.includes('.webp') || t.includes('stk-')) return true;
        }
        return false;
    }
    window.isStickerMessage = isStickerMessage;
    
    // Robust mobile check matching CSS exactly
    const isMobile = () => window.matchMedia('(max-width: 767px)').matches;
    let myName = null;
    let currentChat = '';
    let datePartsOrder = { monthIdx: 0, dayIdx: 1 }; // default MM/DD/YY

    // View state
    let renderStart = 0;
    let renderEnd = 0;
    const compactArchive = window.innerWidth < 768 || window.navigator?.deviceMemory <= 4;
    const CHUNK_SIZE = compactArchive ? 60 : 100;
    const renderLimit = compactArchive ? 300 : 600;
    let _jumpLockUntil = 0;
    let _jumpUserUnlockAfter = 0;
    let _jumpTimer1 = null;
    let _jumpTimer2 = null;

    // Fast HTML escape utility
    function escapeHTML(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }
    window.escapeHTML = escapeHTML;

    // Robust Unicode & Special Character search normalizer
    function normalizeSearchText(str) {
        if (!str) return '';
        return String(str)
            .normalize('NFC')
            .replace(/[\uFE0E\uFE0F]/g, '') // strip emoji variation selectors for 100% accurate matching
            .toLowerCase();
    }
    window.normalizeSearchText = normalizeSearchText;

    // Safe regex-based search highlighter (handles special characters, emojis, and prevents HTML breakages)
    function highlightMatch(text, query) {
        if (!query || !text) return escapeHTML(text || '');
        try {
            const rawText = String(text);
            const escapedQ = query.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
            const regex = new RegExp(`(${escapedQ})`, 'gi');
            const parts = rawText.split(regex);
            if (parts.length <= 1) return escapeHTML(rawText);

            const normQ = normalizeSearchText(query);
            return parts.map(part => {
                if (normalizeSearchText(part) === normQ) {
                    return `<mark class="bg-yellow-200 dark:bg-yellow-500/40 text-gray-900 dark:text-yellow-100 font-bold px-0.5 rounded">${escapeHTML(part)}</mark>`;
                }
                return escapeHTML(part);
            }).join('');
        } catch (e) {
            return escapeHTML(text || '');
        }
    }
    window.highlightMatch = highlightMatch;

    // Comprehensive chat filtering matching folder names, display names, contact names and participants
    function matchesChatQuery(chatFolder, queryNorm) {
        if (!queryNorm) return true;
        const meta = window._chatMetaCache?.[chatFolder] || {};
        const folderNorm = normalizeSearchText(chatFolder);
        const cleanNameNorm = normalizeSearchText(cleanDisplayName(chatFolder));
        const contactNorm = normalizeSearchText(meta.contactName);

        if (folderNorm.includes(queryNorm) || cleanNameNorm.includes(queryNorm) || contactNorm.includes(queryNorm)) {
            return true;
        }

        // Check participants if available
        if (meta.participants) {
            let parts = meta.participants;
            if (typeof parts === 'string') {
                try { parts = JSON.parse(parts); } catch(e) { parts = [parts]; }
            }
            if (Array.isArray(parts)) {
                for (const p of parts) {
                    if (normalizeSearchText(p).includes(queryNorm)) return true;
                }
            }
        }
        return false;
    }

    // Smart name cleaning — used everywhere names are displayed
    function cleanDisplayName(raw) {
        if (!raw) return 'WhatsApp Chat';
        let n = String(raw).trim();
        // Strip WhatsApp prefixes
        n = n.replace(/^whatsapp[\s_-]*chat[\s_-]*(with[\s_-]*)?[-–—]?\s*/i, '');
        // Underscores → spaces
        n = n.replace(/_/g, ' ');
        // Trailing dates/numbers/junk
        n = n.replace(/[\s-]*\(?\d{4,}\)?[\s-]*$/g, '');
        n = n.replace(/[\s-]*\d{1,2}[\s/-]\d{1,2}[\s/-]\d{2,4}\s*$/g, '');
        n = n.replace(/[\s-]+\d+\s*$/g, '');
        n = n.replace(/\.(txt|zip|csv|json)\s*$/i, '');
        // Collapse spaces + trim
        n = n.replace(/\s{2,}/g, ' ').trim();
        // Title case
        if (n) n = n.replace(/\b\w+/g, w => w.charAt(0).toUpperCase() + w.slice(1));
        if (!n || /^(chat|whatsapp[\s_-]*chat)[\s_-]*\d*$/i.test(n.trim())) {
            // Check if window._chatMetaCache has real participants for this chat
            const meta = window._chatMetaCache?.[raw];
            if (Array.isArray(meta?.participants) && meta.participants.length > 0) {
                return meta.participants.length >= 2 ? `${meta.participants[0]} & ${meta.participants[1]}` : meta.participants[0];
            }
            let fallback = String(raw).replace(/\.(txt|zip|csv|json)\s*$/i, '').replace(/_/g, ' ').trim();
            if (/^(chat|whatsapp[\s_-]*chat)[\s_-]*\d*$/i.test(fallback)) {
                return 'WhatsApp Chat';
            }
            n = fallback || 'WhatsApp Chat';
            n = n.replace(/\b\w+/g, w => w.charAt(0).toUpperCase() + w.slice(1));
        }
        return n || 'WhatsApp Chat';
    }

    function isGarbageName(s) {
        if (!s) return true;
        const cleaned = s.replace(/[\s\-_+().]/g, '').toLowerCase();
        if (/^(user|contact|unknown|friend|you|me|myself|chat|group|whatsapp|whatsappchat)$/i.test(cleaned)) return true;
        // Mostly digits (phone numbers)
        const digitRatio = (cleaned.replace(/\D/g, '').length) / cleaned.length;
        if (digitRatio > 0.5) return true;
        if (cleaned.length < 2) return true;
        return false;
    }


    const closeMod = () => {
        mediaModal.classList.remove('opacity-100');
        mediaModal.classList.add('opacity-0');
        setTimeout(() => {
            mediaModal.classList.add('hidden');
            modalContent.innerHTML = '';
        }, 300);
    };

    closeModal.addEventListener('click', closeMod);
    mediaModal.addEventListener('click', (e) => {
        if (e.target === mediaModal) closeMod();
    });

    const getStringColor = (str, forceDark) => {
        const isDark = forceDark !== undefined ? forceDark : document.documentElement.classList.contains('dark');
        let hash = 0;
        for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
        // Quiet Studio Graphite + Pine Emerald palette passing AAA/AA contrast on both #ffffff and #18191c bubbles
        const lightPalette = ['#0d6e52', '#334155', '#0f766e', '#1e293b', '#047857', '#475569'];
        const darkPalette = ['#34d399', '#94a3b8', '#5eead4', '#cbd5e1', '#6ee7b7', '#a1a1aa'];
        const list = isDark ? darkPalette : lightPalette;
        return list[Math.abs(hash) % list.length];
    };
    window.getStringColor = getStringColor;

    // Sidebar toggle — true = open, false = close, undefined = toggle
    const toggleSidebar = (open) => {
        if (!isMobile() && !window.kothaCompact) return; // desktop mode
        const backdrop = document.getElementById('sidebar-backdrop');
        if (open === true) {
            sidebar.classList.remove('-translate-x-full');
            sidebar.classList.add('translate-x-0');
            if (backdrop) backdrop.classList.remove('hidden');
        } else if (open === false) {
            sidebar.classList.add('-translate-x-full');
            sidebar.classList.remove('translate-x-0');
            if (backdrop) backdrop.classList.add('hidden');
        } else {
            sidebar.classList.toggle('-translate-x-full');
            sidebar.classList.toggle('translate-x-0');
            if (backdrop) backdrop.classList.toggle('hidden');
        }
    };

    // Expose for other modules
    window.kothaSidebarOpen = () => toggleSidebar(true);
    window.kothaSidebarClose = () => toggleSidebar(false);

    // Mobile default: open Chat List sidebar only if neither ?chat= nor ?action=demo is requested
    const _initParams = new URLSearchParams(window.location.search);
    if (isMobile() && !_initParams.get('chat') && _initParams.get('action') !== 'demo' && _initParams.get('chat') !== 'sample_demo') {
        toggleSidebar(true);
    }

    document.getElementById('open-sidebar-btn').addEventListener('click', () => toggleSidebar(true));
    document.getElementById('close-sidebar-btn').addEventListener('click', () => toggleSidebar(false));
    const sidebarBackdrop = document.getElementById('sidebar-backdrop');
    if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', () => toggleSidebar(false));
    
    // Close chat button logic
    const closeChatBtn = document.getElementById('close-chat-btn');
    if (closeChatBtn) {
        closeChatBtn.addEventListener('click', () => {
            // ── Fully reset all chat state ──
            currentChat = '';
            window.currentChat = ''; localStorage.setItem("kotha_active_chat", '');
            allMessages = [];
            displayedMessages = [];
            renderStart = 0;
            renderEnd = 0;
            lastRenderedDate = '';
            isScrolling = false;
            
            // Clear the chat container content immediately
            if (chatContainer) chatContainer.innerHTML = '';
            const aiC = document.getElementById('ai-chat-container');
            if (aiC) aiC.innerHTML = '';
            if (typeof window.kothaOnChatSwitch === 'function') window.kothaOnChatSwitch('');
            
            // Update URL to remove ?chat=
            const urlParams = new URLSearchParams(window.location.search);
            if (urlParams.has('chat')) {
                window.history.pushState({}, '', window.location.pathname);
            }
            
            // Re-render chat list so no chat shows active
            if (typeof renderChatList === 'function' && Array.isArray(loadedChats)) {
                renderChatList(loadedChats, '');
            } else {
                document.querySelectorAll('.chat-item').forEach(el => {
                    el.classList.remove('bg-indigo-50/80', 'dark:bg-[#2a3942]', 'shadow-sm', 'ring-1', 'ring-indigo-100', 'dark:ring-transparent');
                    el.classList.add('hover:bg-gray-50', 'dark:hover:bg-[#202c33]');
                });
            }
            
            // Show the empty state screen
            showEmptyState();
            
            // On mobile, automatically re-open the sidebar since there's no chat to view
            if (isMobile() || window.kothaCompact) {
                toggleSidebar(true);
            }
        });
    }

    function isSwipeBlocked(target) {
        if (target && target.closest && target.closest('#onboarding-overlay, #wrapped-modal, #auth-modal, #upgrade-modal, #upload-modal, #mobile-popup-overlay, #analytics-modal, #settings-modal, #profile-modal, .kotha-story-overlay, [data-story-viewer], input, textarea, select')) {
            return true;
        }
        const blockingIds = ['onboarding-overlay', 'wrapped-modal', 'auth-modal', 'upgrade-modal', 'upload-modal', 'mobile-popup-overlay', 'analytics-modal', 'profile-modal'];
        for (const id of blockingIds) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden') && el.style.display !== 'none') return true;
        }
        return false;
    }

    // Swipe left to close sidebar
    let sidebarTouchStartX = 0;
    sidebar.addEventListener('touchstart', e => {
        if (e.touches.length > 1 || isSwipeBlocked(e.target)) { sidebarTouchStartX = -1; return; }
        sidebarTouchStartX = e.touches[0].clientX;
    }, {passive: true});
    sidebar.addEventListener('touchend', e => {
        if (sidebarTouchStartX < 0 || isSwipeBlocked(e.target)) return;
        const deltaX = e.changedTouches[0].clientX - sidebarTouchStartX;
        if (deltaX < -50) { // Swiped left by 50px
            toggleSidebar(false);
        }
    });

    // Swipe right from left edge to open sidebar
    let edgeTouchStartX = 0;
    let edgeTouchStartY = 0;
    document.addEventListener('touchstart', e => {
        if (e.touches.length > 1 || isSwipeBlocked(e.target)) { edgeTouchStartX = 9999; return; }
        edgeTouchStartX = e.touches[0].clientX;
        edgeTouchStartY = e.touches[0].clientY;
    }, {passive: true});
    document.addEventListener('touchend', e => {
        if (edgeTouchStartX >= 30 || isSwipeBlocked(e.target)) return;
        const deltaX = e.changedTouches[0].clientX - edgeTouchStartX;
        const deltaY = Math.abs(e.changedTouches[0].clientY - edgeTouchStartY);
        if (edgeTouchStartX < 30 && deltaX > 50 && deltaY < 50) {
            toggleSidebar(true);
        }
    });

    // Desktop sidebar collapse/expand
    const collapseBtn = document.getElementById('collapse-sidebar-btn');
    if (collapseBtn) {
        localStorage.removeItem('kotha_sidebar_collapsed');
        if (sidebar) sidebar.classList.remove('sidebar-collapsed');
        collapseBtn.addEventListener('click', () => {
            const collapsed = sidebar.classList.toggle('sidebar-collapsed');
            collapseBtn.title = collapsed ? 'Show Sidebar' : 'Hide Sidebar';
            collapseBtn.classList.toggle('bg-indigo-50', collapsed);
            collapseBtn.classList.toggle('dark:bg-indigo-900/30', collapsed);
            collapseBtn.classList.toggle('text-indigo-600', collapsed);
            localStorage.setItem('kotha_sidebar_collapsed', collapsed ? '1' : '0');
        });
    }

    const mobileFilterBtn = document.getElementById('mobile-filter-btn');
    if (mobileFilterBtn) {
        mobileFilterBtn.addEventListener('click', () => {
            // Force open the sidebar
            if (isMobile()) {
                toggleSidebar(true);
            }
            const container = document.getElementById('smart-filters-container');
            container.classList.remove('hidden'); // Focus filters
        });
    }

    function stripHtmlTags(str) {
        if (!str) return '';
        return String(str)
            .replace(/<thought[\s\S]*?<\/thought>/gi, '')
            .replace(/<think[\s\S]*?<\/think>/gi, '')
            .replace(/<\/?(?:thought|think)[^>]*>/gi, '')
            .replace(/<(?!\/?(?:image|video|audio|sticker|document|file):)\/?[a-zA-Z][^>]*>/gi, '')
            .replace(/<\/?(?:[a-zA-Z]{1,10})?\s*$/g, '');
    }
    window.stripHtmlTags = stripHtmlTags;

    function getAudioMime(filename) {
        const clean = String(filename || '').split('?')[0];
        const ext = (clean.split('.').pop() || '').toLowerCase();
        if (ext === 'opus') return 'audio/ogg; codecs=opus';
        if (ext === 'm4a' || ext === 'aac') return 'audio/mp4';
        if (ext === 'ogg') return 'audio/ogg';
        if (ext === 'wav') return 'audio/wav';
        if (ext === 'webm' || ext === 'weba') return 'audio/webm';
        if (ext === 'mp3' || ext === 'mpeg') return 'audio/mpeg';
        return '';
    }

    function buildWaveHeights(seedStr, barCount = 24) {
        let h = 2166136261;
        const s = String(seedStr || 'kotha');
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        const bars = [];
        for (let i = 0; i < barCount; i++) {
            h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
            const env = Math.sin(((i + 0.7) / barCount) * Math.PI);
            const raw = 24 + ((Math.abs(h) % 62) * (0.55 + env * 0.65));
            bars.push(Math.min(96, Math.max(22, Math.round(raw))));
        }
        return bars;
    }

    function formatAudioClock(sec) {
        if (!Number.isFinite(sec) || sec < 0) return '0:00';
        const whole = Math.floor(sec);
        const m = Math.floor(whole / 60);
        const s = String(whole % 60).padStart(2, '0');
        return `${m}:${s}`;
    }

    function getAudioDuration(audio) {
        if (!audio) return 0;
        if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
        try {
            if (audio.seekable && audio.seekable.length > 0) {
                const end = audio.seekable.end(audio.seekable.length - 1);
                if (Number.isFinite(end) && end > 0) return end;
            }
        } catch {}
        return 0;
    }

    function syncAudioVisuals(wrapper, ratio, currentSec, totalSec) {
        if (!wrapper) return;
        const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
        wrapper.style.setProperty('--ka-progress', (clamped * 100).toFixed(2) + '%');
        const slider = wrapper.querySelector('.audio-slider');
        if (slider && wrapper.dataset.scrubbing !== '1') {
            slider.value = String(Math.round(clamped * 1000));
        }
        const bars = wrapper.querySelectorAll('.kotha-audio-bar');
        const playedCutoff = clamped * bars.length;
        bars.forEach((bar, idx) => {
            bar.classList.toggle('is-played', idx + 0.35 <= playedCutoff && clamped > 0);
        });
        const timeEl = wrapper.querySelector('.audio-time');
        if (timeEl) {
            const currEl = timeEl.querySelector('.current-time');
            const sepEl = timeEl.querySelector('.time-separator');
            const totalEl = timeEl.querySelector('.total-time');
            if (totalSec > 0 && !timeEl.dataset.total) {
                timeEl.dataset.total = formatAudioClock(totalSec);
            }
            const totalLabel = timeEl.dataset.total || '';
            const curLabel = formatAudioClock(currentSec);
            if (currEl && sepEl && totalEl) {
                currEl.textContent = curLabel;
                if (totalLabel) {
                    sepEl.classList.remove('hidden');
                    totalEl.textContent = totalLabel;
                } else {
                    sepEl.classList.add('hidden');
                    totalEl.textContent = '';
                }
            } else {
                timeEl.textContent = totalLabel ? `${curLabel} / ${totalLabel}` : curLabel;
            }
        }
    }

    function renderAudioPlayer(opts = {}) {
        const src = String(opts.src || '').trim();
        const safeSrc = src.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const mime = opts.mime || getAudioMime(src);
        const safeMime = mime ? String(mime).replace(/"/g, '') : '';
        const label = opts.label || (opts.isVoiceNote ? 'Voice note' : 'Audio');
        const safeLabel = String(label).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const avatarUrl = opts.avatarUrl ? String(opts.avatarUrl).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) : '';
        const showDownload = opts.showDownload !== false && !avatarUrl;
        const barsHtml = buildWaveHeights(opts.seed || src || label, 24)
            .map((h) => `<span class="kotha-audio-bar" style="height:${h}%"></span>`)
            .join('');

        return `
            <div class="kotha-audio-player${avatarUrl ? ' has-avatar' : ''}" data-speed="1" data-playing="false" style="--ka-progress:0%;">
                ${avatarUrl ? `
                <div class="kotha-audio-avatar-wrap">
                    <img src="${avatarUrl}" alt="" loading="lazy" class="kotha-audio-avatar">
                    <span class="kotha-audio-mic-badge" aria-hidden="true">
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>
                    </span>
                </div>` : ''}
                <button type="button" class="kotha-audio-play" onclick="event.stopPropagation();window.kothaToggleAudio(this)" aria-label="Play audio" aria-pressed="false">
                    <svg class="play-icon" width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.86-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"/></svg>
                    <svg class="pause-icon hidden" width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7V5zm6.5 0H17v14h-3.5V5z"/></svg>
                </button>
                <div class="kotha-audio-main">
                    <div class="kotha-audio-scrub" onpointerdown="window.kothaAudioPointerScrub(this, event)">
                        <div class="kotha-audio-bars" aria-hidden="true">${barsHtml}</div>
                        <div class="kotha-audio-knob" aria-hidden="true"></div>
                        <input type="range" min="0" max="1000" step="1" value="0" class="audio-slider" aria-label="Seek audio position" onclick="event.stopPropagation()" oninput="window.kothaSeekAudioNative(this)" onchange="window.kothaSeekAudioNative(this)">
                    </div>
                    <div class="kotha-audio-meta">
                        <span class="audio-time"><span class="current-time">0:00</span><span class="time-separator hidden"> / </span><span class="total-time"></span></span>
                        <span class="kotha-audio-RightMeta">
                            <span class="kotha-audio-label">${safeLabel}</span>
                            ${showDownload ? `<a href="${safeSrc}" target="_blank" download onclick="event.stopPropagation()" class="kotha-audio-dl kotha-media-dl" title="Download audio" aria-label="Download audio">⬇</a>` : ''}
                        </span>
                    </div>
                </div>
                <button type="button" class="kotha-audio-speed" onclick="event.stopPropagation();window.kothaCycleAudioSpeed(this)" title="Change playback speed" aria-label="Playback speed 1x">1x</button>
                <audio preload="metadata" class="hidden"
                    onloadedmetadata="window.kothaAudioLoaded(this)"
                    ondurationchange="window.kothaAudioLoaded(this)"
                    oncanplay="window.kothaAudioLoaded(this)"
                    ontimeupdate="window.kothaUpdateAudioTime(this)"
                    onended="window.kothaAudioEnded(this)"
                    onerror="window.kothaAudioError(this)">
                    ${safeMime ? `<source src="${safeSrc}" type="${safeMime}">` : ''}
                    <source src="${safeSrc}">
                </audio>
            </div>
        `;
    }

    window.kothaRenderAudioPlayer = renderAudioPlayer;

    window.kothaToggleAudio = function (btn) {
        const wrapper = btn?.closest('.kotha-audio-player');
        const audio = wrapper?.querySelector('audio');
        if (!wrapper || !audio) return;
        const playIcon = wrapper.querySelector('.play-icon');
        const pauseIcon = wrapper.querySelector('.pause-icon');

        if (audio.paused) {
            document.querySelectorAll('.kotha-audio-player audio, video').forEach((media) => {
                if (media !== audio && !media.paused) {
                    media.pause();
                    const w = media.closest?.('.kotha-audio-player');
                    if (w) {
                        w.dataset.playing = 'false';
                        w.querySelector('.play-icon')?.classList.remove('hidden');
                        w.querySelector('.pause-icon')?.classList.add('hidden');
                        const pb = w.querySelector('.kotha-audio-play');
                        if (pb) pb.setAttribute('aria-pressed', 'false');
                    }
                }
            });
            const rate = parseFloat(wrapper.dataset.speed || '1') || 1;
            audio.playbackRate = rate;
            audio.play().then(() => {
                wrapper.dataset.playing = 'true';
                playIcon?.classList.add('hidden');
                pauseIcon?.classList.remove('hidden');
                btn.setAttribute('aria-pressed', 'true');
                btn.setAttribute('aria-label', 'Pause audio');
            }).catch(() => {
                const lbl = wrapper.querySelector('.kotha-audio-label');
                if (lbl) lbl.textContent = 'Tap ⬇ to open';
            });
        } else {
            audio.pause();
            wrapper.dataset.playing = 'false';
            playIcon?.classList.remove('hidden');
            pauseIcon?.classList.add('hidden');
            btn.setAttribute('aria-pressed', 'false');
            btn.setAttribute('aria-label', 'Play audio');
        }
    };

    window.kothaCycleAudioSpeed = function (btn) {
        const wrapper = btn?.closest('.kotha-audio-player');
        const audio = wrapper?.querySelector('audio');
        if (!wrapper) return;
        const steps = [1, 1.5, 2];
        const curr = parseFloat(wrapper.dataset.speed || '1') || 1;
        const next = steps[(steps.indexOf(curr) + 1) % steps.length];
        wrapper.dataset.speed = String(next);
        btn.textContent = `${next}x`;
        btn.setAttribute('aria-label', `Playback speed ${next}x`);
        if (audio) audio.playbackRate = next;
    };

    window.kothaAudioLoaded = function (audio) {
        const wrapper = audio?.closest('.kotha-audio-player');
        if (!wrapper) return;
        const dur = getAudioDuration(audio);
        if (dur > 0) {
            const timeEl = wrapper.querySelector('.audio-time');
            if (timeEl) timeEl.dataset.total = formatAudioClock(dur);
            syncAudioVisuals(wrapper, audio.currentTime / dur, audio.currentTime, dur);
        }
    };

    window.kothaUpdateAudioTime = function (audio) {
        const wrapper = audio?.closest('.kotha-audio-player');
        if (!wrapper || wrapper.dataset.scrubbing === '1') return;
        const dur = getAudioDuration(audio);
        const ratio = dur > 0 ? (audio.currentTime / dur) : 0;
        syncAudioVisuals(wrapper, ratio, audio.currentTime, dur);
    };

    window.kothaSeekAudioNative = function (slider) {
        const wrapper = slider?.closest('.kotha-audio-player');
        const audio = wrapper?.querySelector('audio');
        if (!wrapper || !audio) return;
        const ratio = Math.max(0, Math.min(1, (parseFloat(slider.value) || 0) / 1000));
        const dur = getAudioDuration(audio);
        if (dur > 0) {
            audio.currentTime = ratio * dur;
            syncAudioVisuals(wrapper, ratio, audio.currentTime, dur);
        } else {
            syncAudioVisuals(wrapper, ratio, 0, 0);
        }
    };

    window.kothaAudioPointerScrub = function (scrubEl, downEvt) {
        if (!scrubEl || !downEvt) return;
        if (downEvt.button !== undefined && downEvt.button !== 0 && downEvt.pointerType === 'mouse') return;
        downEvt.stopPropagation();
        const wrapper = scrubEl.closest('.kotha-audio-player');
        const audio = wrapper?.querySelector('audio');
        if (!wrapper || !audio) return;

        const applyAtClientX = (clientX, commitTime) => {
            const rect = scrubEl.getBoundingClientRect();
            if (!rect.width) return 0;
            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            const dur = getAudioDuration(audio);
            const previewTime = dur > 0 ? ratio * dur : 0;
            if (commitTime && dur > 0) {
                audio.currentTime = previewTime;
            }
            const slider = wrapper.querySelector('.audio-slider');
            if (slider) slider.value = String(Math.round(ratio * 1000));
            syncAudioVisuals(wrapper, ratio, previewTime, dur);
            return ratio;
        };

        wrapper.dataset.scrubbing = '1';
        scrubEl.classList.add('is-scrubbing');
        try { scrubEl.setPointerCapture?.(downEvt.pointerId); } catch {}
        applyAtClientX(downEvt.clientX, false);

        const onMove = (ev) => {
            ev.stopPropagation();
            applyAtClientX(ev.clientX, false);
        };
        const finish = (ev) => {
            scrubEl.removeEventListener('pointermove', onMove);
            scrubEl.removeEventListener('pointerup', finish);
            scrubEl.removeEventListener('pointercancel', finish);
            wrapper.dataset.scrubbing = '0';
            scrubEl.classList.remove('is-scrubbing');
            applyAtClientX(ev.clientX ?? downEvt.clientX, true);
        };
        scrubEl.addEventListener('pointermove', onMove);
        scrubEl.addEventListener('pointerup', finish);
        scrubEl.addEventListener('pointercancel', finish);
    };

    window.kothaAudioError = function (audio) {
        const wrapper = audio?.closest('.kotha-audio-player');
        const lbl = wrapper?.querySelector('.kotha-audio-label');
        if (lbl) lbl.textContent = 'Use ⬇ to open';
    };

    window.kothaAudioEnded = function (audio) {
        const wrapper = audio?.closest('.kotha-audio-player');
        if (!wrapper) return;
        wrapper.dataset.playing = 'false';
        wrapper.querySelector('.play-icon')?.classList.remove('hidden');
        wrapper.querySelector('.pause-icon')?.classList.add('hidden');
        const pb = wrapper.querySelector('.kotha-audio-play');
        if (pb) {
            pb.setAttribute('aria-pressed', 'false');
            pb.setAttribute('aria-label', 'Play audio');
        }
        const dur = getAudioDuration(audio);
        syncAudioVisuals(wrapper, 0, 0, dur);
    };

    function kothaLinkify(text) {
        if (!text) return '';
        const clean = stripHtmlTags(text);
        const esc = clean.replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[c]));
        
        let processed = esc.replace(/(https?:\/\/[^\s<]+|www\.[^\s<]+|[a-zA-Z0-9.-]+\.(?:com|org|net|in|co|io|app|ai|me|ly|be)\/[^\s<]*|[a-zA-Z0-9.-]+\.(?:com|org|net|in|co|io|app|ai|me|ly|be)\b)/gi, (url) => {
            const href = url.toLowerCase().startsWith('http') ? url : (url.toLowerCase().startsWith('www.') ? `http://${url}` : `https://${url}`);
            return `<a href="${href}" target="_blank" rel="noopener noreferrer" class="chat-link" onclick="event.stopPropagation()">${url}</a>`;
        });
        
        const mediaRegex = /&lt;(image|video|audio|sticker|document|file):\s*([^&>]+)&gt;/gi;
        processed = processed.replace(mediaRegex, (match, type, filename) => {
            const chatFolder = window.currentChat || (window.location.pathname.includes('/chat/') ? window.location.pathname.split('/').pop() : '');
            const fileUrl = `/media/${encodeURIComponent(chatFolder)}/${encodeURIComponent(filename.trim())}`;
            const t = type.toLowerCase();
            if (t === 'image' || t === 'sticker') {
                return `<div class="relative overflow-hidden rounded-xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-black/40 flex items-center justify-center w-[200px] max-w-full h-[200px] my-1"><img src="${fileUrl}" loading="lazy" class="w-full h-full object-contain rounded-lg cursor-zoom-in" onclick="if(window.openImageModal) window.openImageModal('${fileUrl}')" alt="${filename}"></div>`;
            } else if (t === 'video') {
                return `<div class="my-1 border border-black/10 dark:border-white/10 rounded-xl overflow-hidden w-[240px] max-w-full"><video controls class="w-full h-auto max-h-[300px]"><source src="${fileUrl}"></video><a href="${fileUrl}" target="_blank" download class="kotha-media-dl block text-[10px] text-center bg-black/5 dark:bg-white/5 py-1 font-bold hover:underline">Download</a></div>`;
            } else if (t === 'audio') {
                const cleanAudioName = filename.trim();
                const isVoice = cleanAudioName.toUpperCase().includes('PTT-') || cleanAudioName.toUpperCase().includes('AUD-');
                return `<div class="my-1">${renderAudioPlayer({ src: fileUrl, seed: cleanAudioName, isVoiceNote: isVoice, label: isVoice ? 'Voice note' : cleanAudioName })}</div>`;
            } else {
                return `<div class="flex items-center gap-2 p-2 bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-lg my-1 max-w-xs"><div class="text-xs font-bold w-8 h-8 flex items-center justify-center bg-white dark:bg-gray-800 rounded">DOC</div><a href="${fileUrl}" target="_blank" download class="kotha-media-dl text-[11px] font-bold hover:underline truncate w-full">${filename}</a></div>`;
            }
        });
        
        return processed;
    }
    function kothaFormatAiText(text) {
        const html = kothaLinkify(text);
        return html.replace(/(<[^>]+>)|([^<]+)/g, (m, tag, chunk) => {
            if (tag) return tag;
            return chunk
                .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
                .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
                .replace(/`([^`\n]+)`/g, '<code class="px-1 py-0.5 rounded bg-black/5 dark:bg-white/10 text-[12.5px] font-mono">$1</code>');
        });
    }
    window.kothaLinkify = kothaLinkify;
    window.kothaFormatAiText = kothaFormatAiText;

    const renderMessage = (msg, index, isConsecutive = false) => {
        const isMe = msg.sender === myName || msg.sender === 'You';
        const isSticker = msg.type === 'sticker' || (msg.attachment && (msg.attachment.toLowerCase().endsWith('.webp') || msg.attachment.toUpperCase().startsWith('STK-')));
        const isStickerOnly = isSticker && (!msg.text || !msg.text.trim());

        let mediaHtml = '';
        if (msg.attachment && msg.type !== 'system') {
            const fileUrl = `/media/${encodeURIComponent(currentChat)}/${encodeURIComponent(msg.attachment)}`;

            if (isSticker) {
                mediaHtml = `
                    <div class="relative group/sticker inline-block my-1 select-none" onclick="openImageModal('${fileUrl}')">
                        <img src="${fileUrl}" loading="lazy" class="w-32 sm:w-40 h-auto max-h-40 object-contain drop-shadow-md cursor-zoom-in transition-transform duration-200 hover:scale-105 active:scale-95" alt="Sticker" onerror="this.onerror=null;this.parentElement.innerHTML='<div class=\\'text-xs text-gray-400 p-2 italic\\'>[Sticker]</div>';">
                    </div>
                `;
            } else if (msg.type === 'image') {
                mediaHtml = `
                    <div class="relative group/media overflow-hidden rounded-2xl border border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5 p-1.5 shadow-sm backdrop-blur-sm transition-all duration-300 hover:shadow-md hover:border-indigo-400/50 w-[240px] sm:w-[260px] max-w-full h-[220px] sm:h-[240px] flex flex-col justify-between mb-1" onclick="openImageModal('${fileUrl}')">
                        <div class="relative overflow-hidden rounded-xl bg-white/80 dark:bg-black/40 flex items-center justify-center flex-1 w-full p-2.5">
                            <img src="${fileUrl}" loading="lazy" class="w-full h-full object-contain rounded-lg cursor-zoom-in transition-transform duration-300 group-hover/media:scale-105" alt="Image" onerror="this.onerror=null;this.parentElement.innerHTML='<div class=\\'flex flex-col items-center justify-center text-center p-3 text-xs text-gray-400\\'><span class=\\'text-2xl mb-1\\'>🖼️</span><span class=\\'font-semibold truncate max-w-[180px]\\'>${escapeHTML(msg.attachment)}</span><span class=\\'text-[10px] opacity-70 mt-1\\'>Media not included in export</span></div>';">
                        </div>
                    </div>
                `;
            } else if (msg.type === 'video') {
                const vext = (msg.attachment.split('.').pop() || '').toLowerCase();
                // .mov = server sends video/mp4 (same H.264 container, Chrome can play it)
                // .mkv / .avi may not play in browser — show player + download fallback
                const browserPlayable = ['mp4', 'mov', 'm4v', 'webm', '3gp'].includes(vext);
                const vmime = vext === 'webm' ? 'video/webm'
                    : vext === '3gp' ? 'video/3gpp'
                    : 'video/mp4';
                mediaHtml = `
                    <div class="relative z-10 pointer-events-auto mb-1">
                        ${browserPlayable ? `
                        <video controls playsinline preload="metadata" class="w-64 max-w-full rounded-xl shadow-md border border-white/20 bg-black"
                            onerror="this.style.display='none';this.nextElementSibling.style.display='block'">
                            <source src="${fileUrl}" type="${vmime}">
                            <source src="${fileUrl}">
                        </video>
                        <a href="${fileUrl}" target="_blank" download style="display:none" class="kotha-media-dl block text-[11px] font-bold hover:underline mt-1">⬇ Can't play — Download video</a>
                        ` : `
                        <div class="w-64 max-w-full h-16 rounded-xl bg-black/30 flex items-center justify-center text-xs text-gray-400">
                            <span>📹 ${escapeHTML(msg.attachment.split('/').pop() || 'video')}</span>
                        </div>
                        `}
                        <a href="${fileUrl}" target="_blank" download class="kotha-media-dl block text-[11px] font-bold hover:underline mt-1">⬇ Download video</a>
                    </div>
                `;
            } else if (msg.type === 'audio') {
                const aext = (msg.attachment.split('.').pop() || '').toLowerCase();
                const isVoiceNote = msg.attachment.toUpperCase().includes('PTT-') || msg.attachment.toUpperCase().includes('AUD-');
                const amime = getAudioMime(msg.attachment);

                mediaHtml = `
                    <div class="mb-1 max-w-full">
                        ${renderAudioPlayer({
                            src: fileUrl,
                            mime: amime,
                            seed: msg.attachment,
                            isVoiceNote,
                            label: isVoiceNote ? 'Voice note' : msg.attachment.split('/').pop(),
                            showDownload: true
                        })}
                    </div>
                `;
            } else {
                mediaHtml = `
                    <div class="flex items-center ${isMe ? 'doc-me' : 'doc-them'} p-3 rounded-xl gap-3 cursor-pointer hover:opacity-80 transition mb-1 border">
                        <div class="w-10 h-10 ${isMe ? 'doc-icon-me' : 'doc-icon-them'} rounded-lg flex items-center justify-center font-bold text-xs">DOC</div>
                        <div class="overflow-hidden">
                            <p class="text-sm font-semibold truncate">${escapeHTML(msg.attachment)}</p>
                            <a href="${fileUrl}" target="_blank" download class="kotha-media-dl text-xs font-bold uppercase hover:underline">Download</a>
                        </div>
                    </div>
                `;
            }
        }

        let msgClass = isMe ? 'glass-chat-me ml-auto rounded-2xl rounded-tr-sm' : 'glass-chat-them mr-auto rounded-2xl rounded-tl-sm';
        if (isConsecutive) {
            msgClass = isMe ? 'glass-chat-me ml-auto rounded-2xl rounded-tr-md rounded-br-sm' : 'glass-chat-them mr-auto rounded-2xl rounded-tl-md rounded-bl-sm';
        }
        if (isStickerOnly) {
            msgClass = isMe ? 'ml-auto p-1 bg-transparent border-0 shadow-none' : 'mr-auto p-1 bg-transparent border-0 shadow-none';
        }

        let nameHtml = '';
        if (!isMe && !isConsecutive && msg.sender) {
            nameHtml = `<p class="sender-name text-[11px] font-bold mb-1 tracking-wide" style="color: ${getStringColor(msg.sender)}">${escapeHTML(msg.sender)}</p>`;
        }

        let contentHtml = '';
        if (msg.text) {
            const isCall = /^(voice|video)\s+call/i.test(msg.text) || /^missed\s+(voice|video)\s+call/i.test(msg.text);
            if (isCall) {
                const isMissed = /no\s+answer|missed|declined/i.test(msg.text);
                const isVideo = /video/i.test(msg.text);
                contentHtml = `
                    <div class="flex items-center gap-2 py-0.5">
                        <div class="w-7 h-7 rounded-full ${isMissed ? 'bg-red-500/20 text-red-500' : 'kotha-call-badge'} flex items-center justify-center shrink-0">
                            ${isVideo ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>` : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`}
                        </div>
                        <div class="min-w-0">
                            <p class="text-[13px] font-semibold ${isMissed ? 'text-red-500 dark:text-red-400' : 'text-gray-800 dark:text-gray-200'} leading-tight">${escapeHTML(msg.text)}</p>
                        </div>
                    </div>
                `;
            } else {
                const onlyEmojis = /^[\u{1f300}-\u{1f5ff}\u{1f900}-\u{1f9ff}\u{1f600}-\u{1f64f}\u{1f680}-\u{1f6ff}\u{2600}-\u{26ff}\u{2700}-\u{27bf}\u{1f1e6}-\u{1f1ff}\u{1f191}-\u{1f251}\u{1f004}\u{1f0cf}\u{1f170}-\u{1f171}\u{1f17e}-\u{1f17f}\u{1f18e}\u{3030}\u{2b50}\u{2b55}\u{2934}-\u{2935}\u{2b05}-\u{2b07}\u{2b1b}-\u{2b1c}\u{3297}\u{3299}\u{303d}\u{00a9}\u{00ae}\u{2122}\u{23f3}\u{24c2}\u{23e9}-\u{23ef}\u{25b6}\u{23f8}-\u{23fa}\s]+$/gu;
                const isBigEmoji = msg.text.trim().length > 0 && msg.text.trim().length <= 6 && onlyEmojis.test(msg.text);
                const formattedBody = msg.sender === 'Kotha Assistant' ? kothaFormatAiText(msg.text) : kothaLinkify(msg.text);
                contentHtml = `<p style="color:var(--msg-text)" class="${isBigEmoji ? 'text-4xl' : 'text-[14px]'} leading-normal font-medium whitespace-pre-wrap break-words select-text">${isBigEmoji ? msg.text : formattedBody}</p>`;
            }
        }
        if (msg.type === 'system') {
            return `
            <div class="flex justify-center mb-4" id="msg-${msg.id}">
                <div class="glass-panel text-gray-600 text-[11px] px-4 py-2 font-medium rounded-full shadow-sm truncate max-w-xs md:max-w-md">
                    ${escapeHTML(msg.text || msg.attachment)}
                </div>
            </div>`;
        }

        const timeVar = isMe ? '--msg-time-me' : '--msg-time-them';
        const topMargin = isConsecutive ? 'mt-0.5' : 'mt-2';

        return `
            <div class="flex flex-col mb-1 w-full ${topMargin}" id="msg-${msg.id}">
                <div class="max-w-[60%] relative px-3 py-1.5 md:px-3.5 md:py-2 ${msgClass} flex flex-col gap-0.5">
                    ${nameHtml}
                    ${mediaHtml}
                    ${contentHtml}
                    <div style="color:var(${timeVar})" class="kotha-time-row text-[10px] flex items-center justify-end font-semibold mt-1 ml-auto select-none pt-0.5 ${isStickerOnly ? 'bg-black/50 text-white px-2 py-0.5 rounded-full backdrop-blur-sm' : ''}">
                        ${msg.time}
                        ${isMe ? `<svg class="w-3.5 h-3.5 ml-1 opacity-75" width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7" /></svg>` : ''}
                    </div>
                </div>
            </div>
        `;
    };

    window.openImageModal = (url) => {
        mediaModal.classList.remove('hidden');
        void mediaModal.offsetWidth;
        mediaModal.classList.remove('opacity-0');
        mediaModal.classList.add('opacity-100');
        modalContent.innerHTML = `<img src="${url}" class="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl border-4 border-white/20">`;
    };

    // ---------- Date formatting ----------
    function formatChatDate(raw) {
        if (!raw) return '';
        let d;
        if (raw.includes('-')) {
            // YYYY-MM-DD format (ISO style from desktop regex)
            const parts = raw.split('-');
            if (parts.length === 3) {
                let yStr = parts[0].trim();
                if (yStr.length > 4) yStr = yStr.substring(0, 4);
                const y = parseInt(yStr);
                const m = parseInt(parts[1].trim()) - 1;
                const day = parseInt(parts[2].trim().split(/\s+/)[0]);
                if (!isNaN(y) && !isNaN(m) && !isNaN(day)) {
                    d = new Date(y, m, day);
                }
            }
        } else if (raw.includes('/')) {
            // DD/MM/YY format (Indian WhatsApp style)
            const parts = raw.split('/');
            if (parts.length === 3) {
                const day = parseInt(parts[0]);
                const month = parseInt(parts[1]);
                let yearStr = parts[2].trim().split(/\s+/)[0].replace(/\D/g, '');
                if (yearStr.length > 4) yearStr = yearStr.substring(0, 4);
                const parsedD = parseMsgDate(raw);
                if (parsedD) {
                    d = new Date(parsedD.y, parsedD.mon - 1, parsedD.day);
                } else {
                    let year = yearStr.length === 2 ? 2000 + parseInt(yearStr) : parseInt(yearStr);
                    d = new Date(year, month - 1, day);
                }
            }
        }
        if (!d || isNaN(d.getTime())) return raw;
        return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    }

    let lastRenderedDate = '';

    const generateChatsHtml = (snippet) => {
        const frag = document.createDocumentFragment();
        const bookmarkedSet = getBookmarkedIds(currentChat);
        snippet.forEach((msg, idx) => {
            if (msg.date && msg.date !== lastRenderedDate) {
                const dateSep = document.createElement('div');
                dateSep.className = 'flex justify-center mb-6 w-full date-separator';
                dateSep.setAttribute('data-date', msg.date);
                dateSep.innerHTML = `<span class="bg-[#E1F2FB] dark:bg-[#182229] text-[#54656f] dark:text-[#8696a0] text-[12.5px] px-3 py-1 rounded-lg shadow-sm font-medium">${formatChatDate(msg.date)}</span>`;
                frag.appendChild(dateSep);
                lastRenderedDate = msg.date;
            }
            let isConsecutive = false;
            if (idx > 0) {
                const prevMsg = snippet[idx - 1];
                if (prevMsg.sender === msg.sender && prevMsg.type !== 'system' && msg.type !== 'system' && prevMsg.date === msg.date) {
                    isConsecutive = true;
                }
            }
            const wrapper = document.createElement('div');
            wrapper.innerHTML = renderMessage(msg, idx, isConsecutive);
            if (msg.type !== 'system' && msg.id !== undefined && msg.id !== null) {
                const msgEl = wrapper.firstElementChild;
                const bubble = msgEl && msgEl.firstElementChild;
                if (bubble) {
                    const isSaved = bookmarkedSet.has(String(msg.id));
                    const starBtn = document.createElement('button');
                    starBtn.type = 'button';
                    starBtn.className = `kotha-bookmark-btn${isSaved ? ' is-bookmarked' : ''}`;
                    starBtn.title = isSaved ? 'Remove saved moment' : 'Save favorite moment';
                    starBtn.setAttribute('aria-pressed', isSaved ? 'true' : 'false');
                    starBtn.textContent = isSaved ? '★' : '☆';
                    starBtn.onclick = (ev) => {
                        ev.stopPropagation();
                        window.kothaToggleBookmark(msg.id, starBtn);
                    };
                    const timeRow = bubble.querySelector('.kotha-time-row');
                    if (timeRow) {
                        timeRow.insertBefore(starBtn, timeRow.firstChild);
                    } else {
                        bubble.appendChild(starBtn);
                    }
                }
            }
            while (wrapper.firstChild) frag.appendChild(wrapper.firstChild);
        });
        return frag;
    };

    const renderChats = (startIndex, endIndex, mode = 'reset') => {
        // Guard: NEVER render messages if identity is not chosen yet for user/guest chats
        if (!myName && currentChat !== 'kotha_assistant' && currentChat !== '__global__') {
            return;
        }
        if (mode === 'reset' && currentChat === 'kotha_assistant') {
            if (Array.isArray(window._chatMsgCache?.['kotha_assistant'])) {
                allMessages = window._chatMsgCache['kotha_assistant'];
                displayedMessages = allMessages;
            }
            const aiC = document.getElementById('ai-chat-container');
            if (aiC) aiC.innerHTML = '';
        }

        if (mode === 'reset' && (startIndex === -1 || endIndex === -1 || startIndex >= endIndex || displayedMessages.length === 0)) {
            lastRenderedDate = '';
            let iconSvg = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
            let title = 'No messages found';
            let subtitle = 'No messages match your selected filter.';

            if (currentFilterType === 'links') {
                iconSvg = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
                title = 'No links found';
                subtitle = 'None of the messages in this chat contain URLs or web links.';
            } else if (currentFilterType === 'media') {
                iconSvg = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
                title = 'No media found';
                subtitle = 'There are no photos, videos, or attachments in this chat.';
            } else if (currentFilterType === 'stickers') {
                iconSvg = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/></svg>';
                title = 'No stickers found';
                subtitle = 'No stickers were shared in this conversation.';
            } else if (currentFilterType === 'bookmarks') {
                iconSvg = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
                title = 'No saved moments yet';
                subtitle = 'Tap the star icon on any chat bubble to bookmark and view it here.';
            } else if (currentFilterDate) {
                iconSvg = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';
                title = 'No messages on this date';
                subtitle = `No messages found on ${currentFilterDate}.`;
            }

            chatContainer.innerHTML = `
                <div class="flex flex-col items-center justify-center py-16 px-4 text-center max-w-sm mx-auto animate-fade-in" style="min-height: 350px;">
                    <div class="kotha-filter-empty-icon w-14 h-14 rounded-2xl flex items-center justify-center mb-3.5 shadow-sm">
                        ${iconSvg}
                    </div>
                    <h3 class="text-base font-bold kotha-ink-text mb-1">
                        ${title}
                    </h3>
                    <p class="text-xs kotha-soft-text mb-5 leading-relaxed max-w-xs">
                        ${subtitle}
                    </p>
                    <button type="button" onclick="if(window.clearChatFilters) window.clearChatFilters();" class="kotha-action-btn inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl shadow-sm transition-all active:scale-95 cursor-pointer">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
                        <span>Show All Messages</span>
                    </button>
                </div>
            `;
            renderStart = 0;
            renderEnd = 0;
            return;
        }

        const snippet = displayedMessages.slice(startIndex, endIndex);

        if (snippet.length === 0) return;

        if (mode === 'reset') {
            lastRenderedDate = '';
            chatContainer.innerHTML = '';
            chatContainer.appendChild(generateChatsHtml(snippet));
            renderStart = startIndex;
            renderEnd = endIndex;
        } else if (mode === 'older') {
            lastRenderedDate = '';
            const frag = generateChatsHtml(snippet);
            const anchorEl = chatContainer.querySelector('[id^="msg-"]') || chatContainer.firstElementChild;
            const anchorTopBefore = anchorEl ? anchorEl.getBoundingClientRect().top : null;
            const oldScroll = scrollArea.scrollHeight;
            // Deduplicate boundary date separator so consecutive identical dates never appear
            const firstExisting = chatContainer.firstElementChild;
            if (firstExisting && firstExisting.classList.contains('date-separator') && lastRenderedDate && firstExisting.getAttribute('data-date') === lastRenderedDate) {
                chatContainer.removeChild(firstExisting);
            }
            chatContainer.insertBefore(frag, chatContainer.firstChild);
            if (anchorEl && anchorTopBefore !== null && anchorEl.isConnected) {
                scrollArea.scrollTop += (anchorEl.getBoundingClientRect().top - anchorTopBefore);
            } else {
                scrollArea.scrollTop += (scrollArea.scrollHeight - oldScroll);
            }
            renderStart = startIndex;
        } else if (mode === 'newer') {
            lastRenderedDate = displayedMessages[renderEnd - 1]?.date || '';
            const frag = generateChatsHtml(snippet);
            chatContainer.appendChild(frag);
            renderEnd = endIndex;
        }

        // Remove loaders visually as we approach the edges
        const topLoader = document.getElementById('top-loader');
        if (topLoader && renderStart === 0) topLoader.remove();
    };

    window.loadOlder = () => {
        if (!myName && currentChat !== 'kotha_assistant' && currentChat !== '__global__') return;
        if (!currentChat || renderStart <= 0 || displayedMessages.length === 0) return;
        const newStart = Math.max(0, renderStart - CHUNK_SIZE);
        const addedCount = renderStart - newStart;
        renderChats(newStart, renderStart, 'older');

        // Memory prune from bottom while counting actual message nodes
        if (renderEnd - renderStart > renderLimit) {
            const msgCount = chatContainer.querySelectorAll('[id^="msg-"]').length;
            const excess = Math.max(addedCount, msgCount - (renderLimit - 50));
            let removedMsgs = 0;
            while (removedMsgs < excess && chatContainer.lastElementChild) {
                const el = chatContainer.lastElementChild;
                if (el.id && el.id.startsWith('msg-')) removedMsgs++;
                chatContainer.removeChild(el);
            }
            while (chatContainer.lastElementChild && chatContainer.lastElementChild.classList.contains('date-separator')) {
                chatContainer.removeChild(chatContainer.lastElementChild);
            }
            renderEnd = Math.max(renderStart, renderEnd - removedMsgs);
        }
    };

    window.loadNewer = () => {
        if (!myName && currentChat !== 'kotha_assistant' && currentChat !== '__global__') return;
        if (!currentChat || renderEnd >= displayedMessages.length || displayedMessages.length === 0) return;
        const newEnd = Math.min(displayedMessages.length, renderEnd + CHUNK_SIZE);
        renderChats(renderEnd, newEnd, 'newer');

        // Prune from top cleanly and compensate scrollTop via exact surviving anchor offset
        if (renderEnd - renderStart > renderLimit) {
            const msgNodes = chatContainer.querySelectorAll('[id^="msg-"]');
            const excess = Math.max(CHUNK_SIZE, msgNodes.length - (renderLimit - 50));
            const keepMsg = msgNodes[Math.min(msgNodes.length - 1, excess + 2)] || null;
            const keepTopBefore = keepMsg ? keepMsg.getBoundingClientRect().top : null;
            const oldScrollTop = scrollArea.scrollTop;
            const heightBefore = scrollArea.scrollHeight;
            let removedMsgs = 0;
            while (removedMsgs < excess && chatContainer.firstElementChild) {
                const el = chatContainer.firstElementChild;
                if (el.id && el.id.startsWith('msg-')) removedMsgs++;
                chatContainer.removeChild(el);
            }
            while (chatContainer.firstElementChild && chatContainer.firstElementChild.classList.contains('date-separator')
                && chatContainer.firstElementChild.nextElementSibling && chatContainer.firstElementChild.nextElementSibling.classList.contains('date-separator')) {
                chatContainer.removeChild(chatContainer.firstElementChild);
            }
            renderStart = Math.min(renderEnd, renderStart + removedMsgs);
            if (keepMsg && keepTopBefore !== null && keepMsg.isConnected) {
                scrollArea.scrollTop += (keepMsg.getBoundingClientRect().top - keepTopBefore);
            } else {
                const removedHeight = heightBefore - scrollArea.scrollHeight;
                scrollArea.scrollTop = Math.max(0, oldScrollTop - removedHeight);
            }
        }
    };

    function updateHeaderIdentityPill() {
        const btn = document.getElementById('header-switch-identity-btn');
        const label = document.getElementById('header-identity-name');
        if (!btn || !label) return;
        if (myName && currentChat && currentChat !== 'kotha_assistant' && currentChat !== '__global__') {
            label.innerText = myName;
            btn.classList.remove('hidden');
        } else {
            btn.classList.add('hidden');
        }
    }

    const switchIdentityHeaderBtn = document.getElementById('header-switch-identity-btn');
    if (switchIdentityHeaderBtn && !switchIdentityHeaderBtn._boundClick) {
        switchIdentityHeaderBtn._boundClick = true;
        switchIdentityHeaderBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (currentChat && typeof window.ensureIdentity === 'function') {
                window.ensureIdentity(currentChat, true).then((chosen) => {
                    if (chosen) loadData(currentChat);
                });
            }
        });
    }

    // Expose chat data getters globally for features (like Chat Wrapped)
    window.kothaGetAllMessages = () => allMessages;
    window.kothaGetMyName = () => myName;
    window.kothaGetOtherPersonName = () => otherPersonName;
    window.kothaGetCurrentChat = () => currentChat;

    // Called by ai-panel.js after identity is verified or chosen
    window.kothaSetMyName = (name, otherName, details = {}) => {
        const folder = details.chatFolder || currentChat;
        if (folder && folder !== 'kotha_assistant' && folder !== '__global__') {
            const cache = window._chatMetaCache ||= {};
            const meta = cache[folder] ||= {};
            if (Array.isArray(details.participants)) meta.participants = details.participants;
            if (typeof details.isGroup !== 'undefined') meta.isGroup = Boolean(details.isGroup);
            meta.userParticipant = name || null;
            const parts = meta.participants || [];
            const counterpart = !meta.isGroup && parts.length === 2 && parts.includes(name)
                ? parts.find(p => p !== name) : null;
            if (counterpart && meta.counterpartyName !== counterpart) {
                meta.counterpartyName = counterpart;
                meta.contactName = meta.customName || counterpart;
                if (folder === currentChat && loadedChats.includes(folder)) renderChatList(loadedChats, currentChat);
            }
        }
        // A late identity response for an older chat must not change the new chat.
        if (folder !== currentChat) return;
        const identityChanged = myName !== (name || null);
        myName = name || null;
        if (otherName && otherName !== 'Kotha Assistant') otherPersonName = otherName;
        else if (currentChat === 'kotha_assistant') otherPersonName = 'Kotha Assistant';
        updateHeaderIdentityPill();

        if (headerName && currentChat && currentChat !== 'kotha_assistant' && currentChat !== '__global__') {
            const meta = window._chatMetaCache?.[currentChat];
            if (!meta?.isGroup && otherPersonName && !['Group', 'Kotha Assistant', 'Contact'].includes(otherPersonName)) {
                headerName.innerText = meta?.customName || otherPersonName;
                if (headerAvatar) headerAvatar.innerText = firstUnicodeChar(meta?.customName || otherPersonName);
            }
        }

        // Do not rebuild the archive on every AI send when the identity is unchanged.
        if (identityChanged && window.kothaLoadedChat === currentChat && allMessages.length > 0 && chatContainer) {
            lastRenderedDate = '';
            chatContainer.innerHTML = '';
            if (!displayedMessages || displayedMessages.length === 0) displayedMessages = allMessages;
            const end = displayedMessages.length;
            renderChats(Math.max(0, end - CHUNK_SIZE), end, 'reset');
            requestAnimationFrame(() => {
                if (scrollArea && currentChat === folder) scrollArea.scrollTop = scrollArea.scrollHeight;
            });
        }
    };

    let isScrolling = false;
    let scrollTimeout;
    let _scrollRaf = null;
    let _floatingDateUserActiveUntil = 0;
    const floatingDate = document.getElementById('floating-date');
    if (scrollArea && !scrollArea._floatingDateIntentBound) {
        scrollArea._floatingDateIntentBound = true;
        const markScrollIntent = () => {
            const now = Date.now();
            _floatingDateUserActiveUntil = now + 2000;
            if (now >= _jumpUserUnlockAfter) {
                _jumpLockUntil = 0;
                clearTimeout(_jumpTimer1);
                clearTimeout(_jumpTimer2);
            }
        };
        scrollArea.addEventListener('wheel', markScrollIntent, { passive: true });
        scrollArea.addEventListener('touchmove', markScrollIntent, { passive: true });
        scrollArea.addEventListener('pointerdown', markScrollIntent, { passive: true });
    }

    // Cached date string for header — avoid repeated DOM updates
    let _lastHeaderDateStr = '';

    function parseMsgDate(dateStr) {
        if (!dateStr) return null;
        let day, mon, y;
        if (dateStr.includes('-')) {
            const parts = dateStr.split('-');
            if (parts.length !== 3) return null;
            let yStr = parts[0].trim();
            if (yStr.length > 4) yStr = yStr.substring(0, 4);
            y = parseInt(yStr, 10);
            mon = parseInt(parts[1], 10);
            day = parseInt(parts[2], 10);
        } else if (dateStr.includes('/')) {
            const parts = dateStr.split('/');
            if (parts.length !== 3) return null;
            const mIdx = (datePartsOrder && typeof datePartsOrder.monthIdx === 'number') ? datePartsOrder.monthIdx : 0;
            const dIdx = (datePartsOrder && typeof datePartsOrder.dayIdx === 'number') ? datePartsOrder.dayIdx : 1;
            mon = parseInt(parts[mIdx], 10);
            day = parseInt(parts[dIdx], 10);
            const yStr = parts[2].trim();
            y = yStr.length === 2 ? 2000 + parseInt(yStr, 10) : parseInt(yStr, 10);

            if (mon > 12 && day <= 12) {
                const temp = day; day = mon; mon = temp;
            } else {
                const d = new Date(y, mon - 1, day);
                if (d > new Date()) {
                    const altD = new Date(y, day - 1, mon);
                    if (altD <= new Date() && day <= 12) {
                        const temp = day; day = mon; mon = temp;
                    }
                }
            }
        } else {
            return null;
        }
        if (isNaN(day) || isNaN(mon) || isNaN(y)) return null;
        return { day, mon, y };
    }

    scrollArea.addEventListener('scroll', () => {
        // ── Guard: skip ALL scroll processing when no chat is open ──
        if (!currentChat || currentChat === '__global__') return;

        // Use rAF to batch scroll work — prevents layout thrashing
        if (!_scrollRaf) {
            _scrollRaf = requestAnimationFrame(() => {
                _scrollRaf = null;

                // ── Floating date + header date ──
                // Scan rendered DOM children by offsetTop (<= ~150 nodes) to stay exact with variable heights
                if (floatingDate && displayedMessages.length > 0) {
                    const viewportTop = scrollArea.scrollTop + 44;
                    let rawDate = null;
                    let lastSepDate = null;
                    const kids = chatContainer ? chatContainer.children : null;
                    if (kids && kids.length > 0) {
                        for (let i = 0; i < kids.length; i++) {
                            const k = kids[i];
                            if (k.classList && k.classList.contains('date-separator')) {
                                lastSepDate = k.getAttribute('data-date') || lastSepDate;
                            }
                            if ((k.offsetTop + k.offsetHeight) >= viewportTop) {
                                rawDate = k.getAttribute('data-date') || lastSepDate;
                                break;
                            }
                        }
                    }
                    if (!rawDate) {
                        rawDate = (displayedMessages[renderStart] && displayedMessages[renderStart].date) || null;
                    }

                    let closestDate = null;
                    if (rawDate) {
                        const pd = parseMsgDate(rawDate);
                        if (pd) {
                            const dateObj = new Date(pd.y, pd.mon - 1, pd.day);
                            const monthName = dateObj.toLocaleString('en-IN', { month: 'long' });
                            closestDate = `${pd.day} ${monthName} ${pd.y}`;
                        }
                    }

                    if (closestDate) {
                        // Check if AI section is visible and override closestDate
                        const aiContainer = document.getElementById('ai-chat-container');
                        if (aiContainer && aiContainer.childElementCount > 0) {
                            const aiTopOffset = aiContainer.offsetTop;
                            const scrollPos = scrollArea.scrollTop + scrollArea.clientHeight;
                            if (aiTopOffset < scrollPos - 50) {
                                const aiSeps = aiContainer.getElementsByClassName('ai-date-separator');
                                if (aiSeps.length > 0) {
                                    let closestSep = aiSeps[aiSeps.length - 1];
                                    const threshold = scrollArea.scrollTop + 50;
                                    for (let i = 0; i < aiSeps.length; i++) {
                                        // offsetTop is much faster than getBoundingClientRect
                                        if (aiSeps[i].offsetTop > threshold) {
                                            closestSep = i > 0 ? aiSeps[i - 1] : aiSeps[i];
                                            break;
                                        }
                                    }
                                    if (closestSep) {
                                        closestDate = closestSep.getAttribute('data-date') || closestDate;
                                    }
                                }
                            }
                        }

                        const nearBottom = (scrollArea.scrollHeight - scrollArea.scrollTop - scrollArea.clientHeight) < 36;
                        if (Date.now() <= _floatingDateUserActiveUntil && !nearBottom) {
                            floatingDate.innerText = closestDate;
                            floatingDate.classList.remove('opacity-0', 'translate-y-[-10px]');
                            floatingDate.classList.add('opacity-100', 'translate-y-0');

                            clearTimeout(scrollTimeout);
                            scrollTimeout = setTimeout(() => {
                                floatingDate.classList.add('opacity-0', 'translate-y-[-10px]');
                                floatingDate.classList.remove('opacity-100', 'translate-y-0');
                            }, 950);
                        } else if (nearBottom) {
                            floatingDate.classList.add('opacity-0', 'translate-y-[-10px]');
                            floatingDate.classList.remove('opacity-100', 'translate-y-0');
                        }

                        if (dynamicHeaderDate && closestDate !== _lastHeaderDateStr && currentChat !== 'kotha_assistant') {
                            _lastHeaderDateStr = closestDate;
                            dynamicHeaderDate.innerText = closestDate;
                            dynamicHeaderDate.classList.remove('hidden');
                        }
                    }
                }

                // ── Infinite scroll: load older/newer chunks ──
                if (!isScrolling && Date.now() >= _jumpLockUntil) {
                    const aiContainerEl = document.getElementById('ai-chat-container');
                    const hasAiMsgs = Boolean(aiContainerEl && aiContainerEl.children.length > 0);
                    const distToNewerBottom = hasAiMsgs && chatContainer.offsetHeight > 0
                        ? (chatContainer.offsetTop + chatContainer.offsetHeight - scrollArea.scrollTop - scrollArea.clientHeight)
                        : (scrollArea.scrollHeight - scrollArea.scrollTop - scrollArea.clientHeight);
                    if (scrollArea.scrollTop <= 400 && renderStart > 0) {
                        isScrolling = true;
                        window.loadOlder();
                        setTimeout(() => { isScrolling = false; }, 100);
                    } else if (distToNewerBottom <= 400 && (!hasAiMsgs || distToNewerBottom >= -400) && renderEnd < displayedMessages.length) {
                        isScrolling = true;
                        window.loadNewer();
                        setTimeout(() => { isScrolling = false; }, 100);
                    }
                }
            });
        }
    }, { passive: true });

    const detectDateFormat = (messages) => {
        for (const msg of messages) {
            if (!msg.date) continue;
            const parts = msg.date.split('/');
            if (parts.length === 3) {
                const val0 = parseInt(parts[0], 10);
                const val1 = parseInt(parts[1], 10);
                if (val0 > 12) return { monthIdx: 1, dayIdx: 0 }; // DD/MM/YY
                if (val1 > 12) return { monthIdx: 0, dayIdx: 1 }; // MM/DD/YY
            }
        }
        return { monthIdx: 0, dayIdx: 1 }; // default MM/DD/YY
    };

    const animatePlaceholder = (inputEl, text) => {
        if (!inputEl) return;
        inputEl.targetPlaceholderText = text;
        if (inputEl.placeholderTimer) clearTimeout(inputEl.placeholderTimer);
        if (inputEl.cursorTimer) clearInterval(inputEl.cursorTimer);
        inputEl.placeholder = text;
    };

    const loadData = async (chatName) => {
        // Remove sample floating banner whenever leaving sample chat cleanly
        if (!chatName || (chatName !== window.__SAMPLE_CHAT_DATA__?.name && chatName !== 'sample_demo' && !String(chatName).includes('Sample Chat'))) {
            document.getElementById('sample-demo-floating-banner')?.remove();
        }
        // Mark messages for this chat as still loading and clear previous chat immediately to avoid stale flashes
        window.kothaChatLoading = true;
        document.querySelectorAll('[data-open-memories]').forEach(b=>b.hidden=true);
        window.kothaLoadedChat = null;
        allMessages = [];
        displayedMessages = [];
        const aiContainer = document.getElementById('ai-chat-container');
        if (aiContainer) aiContainer.innerHTML = '';
        if (typeof window.kothaOnChatSwitch === 'function') window.kothaOnChatSwitch(chatName);
        try {
            // Clean state for the new chat — NEVER leak previous chat's identity or Kotha Assistant
            if (chatName !== 'kotha_assistant') {
                myName = null;
                otherPersonName = 'Contact';
            }
            if (typeof updateHeaderIdentityPill === 'function') updateHeaderIdentityPill();

            // Block UI while we check/ensure identity
            showSkeleton();
            statsInfo.innerText = 'Loading identity...';

            if (typeof window.ensureIdentity === 'function') {
                await window.ensureIdentity(chatName);
            }
            if (currentChat !== chatName) return;

            // ── Client-side cache: re-opening a chat is instant (no network/re-fetch) ──
            if (!window._chatMsgCache) window._chatMsgCache = {};
            let data = window._chatMsgCache[chatName];

            if (!data) {
                statsInfo.innerText = 'Loading...';
                
                if (chatName === 'kotha_assistant') {
                    try {
                        const resp = await fetch('/api/demo-chat/history?_t=' + Date.now());
                        const resData = await resp.json();
                        if (resData.ok && Array.isArray(resData.messages) && resData.messages.length > 0) {
                            data = resData.messages;
                        } else {
                            // Only migrate from local storage if NOT currently impersonating (prevents admin's chat leaking into user)
                            const isImpersonating = window.__USER__ && window.__USER__.is_impersonating;
                            let localHist = [];
                            if (!isImpersonating) {
                                const uKey = window.__USER__ ? `kotha_assistant_history_${window.__USER__.id}` : 'kotha_assistant_history';
                                const stored = localStorage.getItem(uKey) || localStorage.getItem('kotha_assistant_history');
                                if (stored) {
                                    try { localHist = JSON.parse(stored); } catch(e){}
                                }
                            }
                            if (localHist.length > 1) {
                                data = localHist;
                                fetch('/api/demo-chat/history/sync', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ messages: localHist })
                                }).then(() => {
                                    try { localStorage.removeItem('kotha_assistant_history'); } catch(e){}
                                }).catch(()=>{});
                            } else {
                                const todayIso = new Date().toLocaleDateString('en-CA');
                                data = [
                                    {
                                        text: "Hi there! 👋 I'm Kotha Assistant, the official in-app AI assistant for OnlineKotha. How can I help you today? Ask me about exporting WhatsApp chats, how AI chat works, Wrapped, or our plans!",
                                        sender: "Kotha Assistant",
                                        time: new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
                                        date: todayIso
                                    }
                                ];
                            }
                        }
                    } catch (err) {
                        console.error('Failed to fetch assistant history:', err);
                        const todayIso = new Date().toLocaleDateString('en-CA');
                        data = [
                            {
                                text: "Hi there! 👋 I'm Kotha Assistant, the official in-app AI assistant for OnlineKotha. How can I help you today? Ask me about exporting WhatsApp chats, how AI chat works, Wrapped, or our plans!",
                                sender: "Kotha Assistant",
                                time: new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
                                date: todayIso
                            }
                        ];
                    }
                    window._chatMsgCache[chatName] = data;
                } else if (window.__SAMPLE_CHAT_DATA__ && (chatName === window.__SAMPLE_CHAT_DATA__.name || chatName === 'sample_demo' || chatName.includes('Sample Chat'))) {
                    data = window.__SAMPLE_CHAT_DATA__.messages;
                    myName = window.__SAMPLE_CHAT_DATA__.myName;
                    otherPersonName = window.__SAMPLE_CHAT_DATA__.contactName;
                    window._chatMsgCache[chatName] = data;
                    if (!window._chatMetaCache) window._chatMetaCache = {};
                    window._chatMetaCache[chatName] = {
                        contactName: otherPersonName,
                        isGroup: false,
                        lastMessage: data[data.length - 1].text,
                        lastTime: data[data.length - 1].time
                    };
                } else {
                    const resp = await fetch(`/api/messages?chat=${encodeURIComponent(chatName)}`);
                    data = await resp.json();
                    if (currentChat !== chatName) return;

                    if (data.error) {
                        statsInfo.innerText = "Error: " + data.error;
                        chatContainer.innerHTML = `
                            <div class="flex flex-col items-center justify-center py-16 px-4 text-center max-w-sm mx-auto">
                                <div class="text-3xl mb-3">⚠️</div>
                                <h3 class="text-sm font-bold text-gray-800 dark:text-gray-100 mb-1">Could not load chat</h3>
                                <p class="text-xs text-gray-500 dark:text-gray-400 mb-4">${escapeHTML(data.error)}</p>
                                <button type="button" onclick="window.location.reload()" class="px-4 py-2 bg-indigo-600 text-white text-xs font-semibold rounded-xl cursor-pointer">Reload App</button>
                            </div>`;
                        window.kothaChatLoading = false;
                        return;
                    }
                    // Stash in cache for instant re-open
                    window._chatMsgCache[chatName] = data;
                }
            }

            // Safety: if the user switched to a different chat while this was
            // loading, abort — never render one chat's data under another's name.
            if (currentChat !== chatName) return;

            if (Array.isArray(data)) data.forEach((m, i) => { if (m && (m.id === undefined || m.id === null)) m.id = i; });
            // Keep recent chats warm, releasing large, inactive arrays first.
            const recent = window._chatMsgCache;
            delete recent[chatName];
            recent[chatName] = data;
            let count = 0, total = 0;
            for (const key of Object.keys(recent).reverse()) {
                if (key === 'kotha_assistant' || !Array.isArray(recent[key])) continue;
                total += recent[key].length;
                if ((++count > (compactArchive ? 2 : 4) || total > (compactArchive ? 85000 : 200000)) && key !== chatName) delete recent[key];
            }
            allMessages = data;
            // Messages now belong to this chat — safe for Wrapped to read.
            window.kothaLoadedChat = chatName;
            window.kothaChatLoading = false;
            displayedMessages = allMessages; // Default view is everything
            datePartsOrder = detectDateFormat(allMessages);

            // Cache last message preview for sidebar display
            if (!window._chatMetaCache) window._chatMetaCache = {};
            if (allMessages.length > 0) {
                // Backward loop instead of [...arr].reverse() — avoids copying huge arrays
                let lastTextMsg = null, count = 0;
                for (let i = allMessages.length - 1; i >= 0; i--) {
                    const m = allMessages[i];
                    if (m.type !== 'system') {
                        count++;
                        if (!lastTextMsg && m.text) lastTextMsg = m;
                    }
                }
                window._chatMetaCache[chatName] = {
                    ...window._chatMetaCache[chatName],
                    lastMessage: lastTextMsg ? (lastTextMsg.text.length > 40 ? lastTextMsg.text.slice(0, 40) + '…' : lastTextMsg.text) : '',
                    lastTime: lastTextMsg?.time || '',
                    count: count,
                };
            }

            // Clear previous dynamically added filters if changing chats
            const participantContainer = document.getElementById('participant-filters-container');
            if (participantContainer) {
                participantContainer.innerHTML = '';
                participantContainer.classList.add('hidden');
            }

            // Ensure Quick Actions toolbar (Top, Bottom, Media, Stats, Wrapped, Filter) is visible
            const filterBar = document.getElementById('filter-buttons-container');
            if (filterBar && chatName !== '__global__') {
                filterBar.classList.remove('hidden');
            }

            // Keep in-chat quick filter bar hidden until explicitly opened by user
            _floatingDateUserActiveUntil = 0;
            if (floatingDate) {
                floatingDate.classList.add('opacity-0', 'translate-y-[-10px]');
                floatingDate.classList.remove('opacity-100', 'translate-y-0');
            }
            const chatFilterBar = document.getElementById('chat-filter-bar');
            if (chatFilterBar) {
                chatFilterBar.classList.add('hidden');
                const headerFilterBtn = document.getElementById('header-filter-btn');
                if (headerFilterBtn) headerFilterBtn.classList.remove('text-amber-600', 'bg-amber-100', 'dark:bg-amber-900/40', 'dark:text-amber-400');
                const qaBtn = document.querySelector('.qa-btn[data-target="btn-filters-toggle"]');
                if (qaBtn) qaBtn.classList.remove('text-amber-600', 'dark:text-amber-400');
            }

            if (chatName === 'kotha_assistant') {
                otherPersonName = 'Kotha Assistant';
                const uName = (window.__USER__ && (window.__USER__.display_name || window.__USER__.email?.split('@')[0])) || 'You';
                myName = uName;
                if (typeof window.kothaSetMyName === 'function') {
                    window.kothaSetMyName(uName, 'Kotha Assistant');
                }
                if (!window._chatMetaCache) window._chatMetaCache = {};
                if (!window._chatMetaCache['kotha_assistant']) window._chatMetaCache['kotha_assistant'] = {};
                window._chatMetaCache['kotha_assistant'].contactName = 'Kotha Assistant';
                window._chatMetaCache['kotha_assistant'].isGroup = false;

                if (headerName) {
                    headerName.innerHTML = `Kotha Assistant <span class="text-[11px] font-medium block -mt-0.5 kotha-accent-text">Online · Official Guide</span>`;
                }
                if (headerAvatar) {
                    headerAvatar.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>`;
                    headerAvatar.style.background = 'linear-gradient(140deg, #0d6e52, #094f3b)';
                    headerAvatar.className = 'w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center text-white shrink-0 shadow-sm';
                }
                if (dynamicHeaderDate) {
                    dynamicHeaderDate.innerText = '';
                    dynamicHeaderDate.classList.add('hidden');
                }
                _lastHeaderDateStr = '';
                if (sidebarAvatar) sidebarAvatar.innerText = 'K';

                const groupRolesBtn = document.getElementById('group-roles-btn');
                if (groupRolesBtn) groupRolesBtn.classList.add('hidden');

                sidebarTitle.innerText = "All Chats";
                renderChatList(loadedChats, currentChat);

                const bottomAiInput = document.getElementById('bottom-ai-input');
                if (bottomAiInput) {
                    animatePlaceholder(bottomAiInput, 'Ask Kotha Assistant anything…');
                }

                statsInfo.innerHTML = `Kotha Assistant · Official OnlineKotha Guide`;

                const end = displayedMessages.length;
                const start = Math.max(0, end - CHUNK_SIZE);
                renderChats(start, end, 'reset');
                setTimeout(() => { scrollArea.scrollTop = scrollArea.scrollHeight; }, 10);
                return;
            }

            if (allMessages.length > 0) {
                const senderCounts = {};
                let totalMessages = 0;
                allMessages.forEach(msg => {
                    if (msg.sender && msg.type !== 'system') {
                        senderCounts[msg.sender] = (senderCounts[msg.sender] || 0) + 1;
                        totalMessages++;
                    }
                });

                const sortedSenders = Object.keys(senderCounts).sort((a, b) => senderCounts[b] - senderCounts[a]);
                const dynamicThreshold = Math.min(2, Math.max(1, Math.floor(totalMessages * 0.005)));
                const realParticipants = sortedSenders.filter(s => senderCounts[s] >= dynamicThreshold && !s.toLowerCase().includes('http') && !s.toLowerCase().includes('www.'));
                if (realParticipants.length === 0) realParticipants.push(...sortedSenders);

                let isGroupChatFrontend = realParticipants.length > 2;
                if (isGroupChatFrontend && sortedSenders.length >= 2) {
                    const top2Messages = senderCounts[sortedSenders[0]] + senderCounts[sortedSenders[1]];
                    if (top2Messages / Math.max(totalMessages, 1) > 0.95) {
                        isGroupChatFrontend = false;
                        realParticipants.length = 2; // Trim to top 2
                        realParticipants[0] = sortedSenders[0];
                        realParticipants[1] = sortedSenders[1];
                    }
                }

                // Override senders array format to match existing code `[[name, count], ...]`
                const senders = realParticipants.map(s => [s, senderCounts[s]]);
                const senderNames = realParticipants;
                const chatContactName = chatName.replace('WhatsApp Chat - ', '');
                
                // ── Change Identity Button ──
                const groupRolesBtn = document.getElementById('group-roles-btn');
                if (groupRolesBtn) {
                    groupRolesBtn.classList.remove('hidden');
                    groupRolesBtn.innerHTML = `
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path></svg>
                        <span>Change Identity</span>
                    `;
                    groupRolesBtn.onclick = () => {
                        if (typeof window.ensureIdentity === 'function') {
                            window.ensureIdentity(chatName, true).then((chosen) => {
                                if (chosen) {
                                    loadData(chatName);
                                }
                            });
                        }
                    };
                }

                // Identity is already set by ensureIdentity() earlier in loadData.
                // We do NOT overwrite myName or otherPersonName here.
                if (!myName) {
                    console.warn('[IDENTITY FLOW] myName is still null after ensureIdentity! Assuming identityStatus is required.');
                }


                const isGroupChat = data.isGroup || isGroupChatFrontend;
                let actualGroupName = window._chatMetaCache?.[chatName]?.contactName || chatContactName;
                if (actualGroupName === 'Kotha Assistant') {
                    actualGroupName = chatContactName;
                }

                if (isGroupChat) {
                    headerName.innerText = actualGroupName.replace(/(Group, \d+ members)/, '').trim();
                    const participantCount = data.participants ? data.participants.length : senderNames.length;
                    const subTitle = document.createElement('span');
                    subTitle.className = 'text-[11px] font-normal text-gray-400 block -mt-1';
                    subTitle.innerText = `${participantCount} members`;
                    headerName.appendChild(subTitle);
                    
                    headerAvatar.innerHTML = `<svg class="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>`;
                    if (sidebarAvatar) sidebarAvatar.innerText = 'G';
                } else {
                    let fallbackContact = senderNames.find(s => s !== myName) || actualGroupName;
                    if (fallbackContact === 'Kotha Assistant') fallbackContact = chatContactName;
                    if (!otherPersonName || otherPersonName === 'Contact' || otherPersonName === 'Kotha Assistant') {
                        otherPersonName = (fallbackContact && fallbackContact !== 'Kotha Assistant') ? fallbackContact : cleanDisplayName(chatName);
                    }
                    headerName.innerText = window._chatMetaCache?.[chatName]?.customName || otherPersonName;
                    if (otherPersonName) {
                        headerAvatar.innerText = firstUnicodeChar(otherPersonName);
                        headerAvatar.style.background = '';
                        headerAvatar.className = 'w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center font-bold text-white shadow-sm text-sm';
                        if (sidebarAvatar) sidebarAvatar.innerText = 'C';
                    }
                }
                
                sidebarTitle.innerText = "All Chats";

                if (window._chatMetaCache[chatName] && chatName !== 'kotha_assistant') {
                    const finalContact = isGroupChat ? actualGroupName : otherPersonName;
                    window._chatMetaCache[chatName].contactName = window._chatMetaCache[chatName].customName || ((finalContact && finalContact !== 'Kotha Assistant') ? finalContact : cleanDisplayName(chatName));
                }
                renderChatList(loadedChats, currentChat);

                // Animate bottom input placeholder concisely so it never truncates on 360px phones
                const bottomAiInput = document.getElementById('bottom-ai-input');
                if (bottomAiInput) {
                    const placeholderTarget = isGroupChat ? 'Group Chat' : otherPersonName;
                    animatePlaceholder(bottomAiInput, `Message ${placeholderTarget}…`);
                }

                statsInfo.innerHTML = `Loaded <span class="font-bold kotha-accent-text">${allMessages.length.toLocaleString()}</span> messages dynamically.`;

                // New archive, new filter state. Never inherit a previous date or person.
            currentFilterType = 'all';
            currentFilterDate = null;
            document.getElementById('filter-date-input').value = '';
            document.querySelectorAll('.chat-filter-chip,.sidebar-filter-btn').forEach(b=>{
                const selected = (b.dataset.type || b.dataset.filterType) === 'all';
                b.classList.toggle('active', selected);
                b.setAttribute('aria-pressed', String(selected));
            });
            document.querySelectorAll('#reset-filters,#mobile-filter-reset,#chat-filter-badge').forEach(b=>b.classList.add('hidden'));
            document.querySelectorAll('#btn-media,.qa-btn[data-target="btn-media"],.qa-btn[data-target="btn-filters-toggle"]').forEach(b=>b.classList.remove('kotha-qa-active'));
                activeSenderFilter = null;
                const senderBtns = [];
                const smartSendersWrap = document.getElementById('smart-filter-senders');
                if (smartSendersWrap) {
                    smartSendersWrap.innerHTML = '';
                    smartSendersWrap.classList.add('hidden');
                }
                const effectiveSenders = senders.length > 0
                    ? senders
                    : [[otherPersonName || actualGroupName || chatContactName || 'Messages', totalMessages]];

                if (effectiveSenders.length > 0 && participantContainer) {
                    participantContainer.classList.remove('hidden');
                    participantContainer.style.display = 'flex';
                    
                    const headerRow = document.createElement('div');
                    headerRow.className = 'flex items-center justify-between px-3 py-1.5 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 transition select-none';
                    
                    const leftCol = document.createElement('div');
                    leftCol.className = 'flex items-center gap-1.5';
                    leftCol.innerHTML = `
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" class="text-gray-400">
                            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                            <circle cx="9" cy="7" r="4"></circle>
                            <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                            <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                        </svg>
                        <span class="uppercase tracking-wider font-bold kotha-member-title" style="font-size: 10px; font-weight: 700; letter-spacing: 0.05em;">Members (${effectiveSenders.length})</span>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" class="text-gray-400 transition-transform duration-200" id="participant-chevron">
                            <path d="M6 9l6 6 6-6"></path>
                        </svg>
                    `;

                    const rightCol = document.createElement('div');
                    rightCol.className = 'flex items-center gap-1.5';
                    
                    const avatarsWrap = document.createElement('div');
                    avatarsWrap.className = 'flex items-center -space-x-1 mr-0.5';
                    
                    const topSenders = effectiveSenders.slice(0, 3);
                    topSenders.forEach(([sName]) => {
                        const av = document.createElement('div');
                        av.className = 'w-4 h-4 rounded-full kotha-mini-avatar flex items-center justify-center font-semibold border border-white dark:border-[#231f20]';
                        av.style.fontSize = '8px';
                        av.innerText = firstUnicodeChar(sName);
                        avatarsWrap.appendChild(av);
                    });

                    rightCol.appendChild(avatarsWrap);
                    
                    const countSpan = document.createElement('span');
                    countSpan.className = 'font-medium px-1.5 py-0.5 rounded leading-none flex items-center gap-1 kotha-member-badge';
                    countSpan.style.fontSize = '10px';
                    const formatNum = n => n > 9999 ? (n/1000).toFixed(1) + 'k' : n.toLocaleString();
                    countSpan.innerHTML = `<span class="tabular-nums">${formatNum(totalMessages)} msgs</span><span class="opacity-70" style="font-size: 8px;">&gt;</span>`;
                    rightCol.appendChild(countSpan);

                    headerRow.appendChild(leftCol);
                    headerRow.appendChild(rightCol);
                    participantContainer.appendChild(headerRow);

                    const expandedContent = document.createElement('div');
                    expandedContent.className = 'hidden flex flex-col gap-2 border-t border-gray-100 dark:border-gray-800 pt-2 pb-2.5 px-3 kotha-member-expanded';
                    
                    // Add quick stats strip
                    let activeDays = new Set(allMessages.filter(m => m.date).map(m => m.date)).size;
                    let mediaCount = allMessages.filter(m => m.text && (m.text.includes('<Media omitted>') || m.text.includes('image omitted') || m.text.includes('video omitted') || m.text.includes('sticker omitted') || m.text.includes('audio omitted') || m.text.includes('document omitted') || m.text.includes('omitted') || m.media)).length;
                    
                    const statsStrip = document.createElement('div');
                    statsStrip.className = 'grid grid-cols-3 gap-1.5 rounded-xl p-1.5 kotha-member-stat-strip';
                    statsStrip.innerHTML = `
                        <div class="flex flex-col items-center justify-center py-1 px-1 rounded-lg bg-black/[0.03] dark:bg-white/[0.04]">
                            <div class="flex items-center gap-1 text-[9.5px] font-medium text-gray-500 dark:text-gray-400">
                                <span>Active</span>
                            </div>
                            <span class="kotha-member-stat-val text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 mt-0.5 leading-tight tabular-nums">${activeDays}d</span>
                        </div>
                        <div class="flex flex-col items-center justify-center py-1 px-1 rounded-lg bg-black/[0.03] dark:bg-white/[0.04]">
                            <div class="flex items-center gap-1 text-[9.5px] font-medium text-gray-500 dark:text-gray-400">
                                <span>Media</span>
                            </div>
                            <span class="kotha-member-stat-val text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 mt-0.5 leading-tight tabular-nums">${formatNum(mediaCount)}</span>
                        </div>
                        <div class="flex flex-col items-center justify-center py-1 px-1 rounded-lg bg-black/[0.03] dark:bg-white/[0.04]">
                            <div class="flex items-center gap-1 text-[9.5px] font-medium kotha-accent-text">
                                <span>Total</span>
                            </div>
                            <span class="kotha-member-stat-val text-[11.5px] font-semibold mt-0.5 leading-tight tabular-nums">${formatNum(totalMessages)}</span>
                        </div>
                    `;
                    expandedContent.appendChild(statsStrip);
                    
                    const filterWrap = document.createElement('div');
                    filterWrap.className = 'flex flex-wrap gap-1.5 pt-0.5';
                    expandedContent.appendChild(filterWrap);
                    
                    participantContainer.appendChild(expandedContent);

                    let isExpanded = false;
                    headerRow.onclick = () => {
                        isExpanded = !isExpanded;
                        expandedContent.classList.toggle('hidden', !isExpanded);
                        const chev = document.getElementById('participant-chevron');
                        if (chev) chev.style.transform = isExpanded ? 'rotate(180deg)' : '';
                    };

                    window.kothaSyncSenderFilterUI = () => {
                        document.querySelectorAll('.kotha-member-chip').forEach(b => {
                            const bName = b.getAttribute('data-sender-name');
                            b.classList.toggle('is-active', Boolean(activeSenderFilter && bName === activeSenderFilter));
                            b.classList.toggle('is-muted', Boolean(activeSenderFilter && bName !== activeSenderFilter));
                        });
                        if (smartSendersWrap) {
                            smartSendersWrap.querySelectorAll('[data-sender-filter]').forEach(btn => {
                                const targetSender = btn.getAttribute('data-sender-filter');
                                const isSel = targetSender ? (activeSenderFilter === targetSender) : !activeSenderFilter;
                                btn.classList.toggle('active', isSel);
                        btn.setAttribute('aria-pressed', String(isSel));
                            });
                        }
                    };

                    const applySenderSelection = (sName) => {
                        activeSenderFilter = (!sName || activeSenderFilter === sName) ? null : sName;
                        window.kothaSyncSenderFilterUI();
                        if (typeof window.setChatFilter === 'function') {
                            window.setChatFilter(currentFilterType, currentFilterDate);
                        }
                        toggleSidebar(false);
                    };

                    effectiveSenders.slice(0, 6).forEach(([sName, count]) => {
                        if (!sName) return;
                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.setAttribute('data-sender-filter', sName);
                        btn.setAttribute('data-sender-name', sName);
                        btn.className = 'kotha-member-chip rounded-full px-2.5 py-1 font-medium border transition whitespace-nowrap cursor-pointer flex items-center gap-1.5 active:scale-95';
                        btn.style.fontSize = '10.5px';
                        const formatCount = count > 9999 ? (count/1000).toFixed(1) + 'k' : count.toLocaleString();
                        btn.innerHTML = `<div class="kotha-mini-avatar w-3.5 h-3.5 rounded-full flex items-center justify-center font-semibold text-[7.5px] shrink-0">${escapeHTML(firstUnicodeChar(sName))}</div> <span class="font-medium text-[10.5px] leading-none max-w-[95px] truncate">${escapeHTML(sName)}</span> <span class="opacity-65 text-[8.5px] font-medium ml-0.5 leading-none tabular-nums">${formatCount}</span>`;
                        btn.onclick = () => applySenderSelection(sName);
                        senderBtns.push(btn);
                        filterWrap.appendChild(btn);
                    });

                    if (smartSendersWrap && effectiveSenders.length > 1) {
                        smartSendersWrap.classList.remove('hidden');
                        const allChip = document.createElement('button');
                        allChip.type = 'button';
                        allChip.setAttribute('data-sender-filter', '');
                        allChip.className = 'sidebar-sender-btn active px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer whitespace-nowrap';
                        allChip.textContent = 'All people';
                        allChip.onclick = () => applySenderSelection(null);
                        smartSendersWrap.appendChild(allChip);

                        effectiveSenders.slice(0, 6).forEach(([sName]) => {
                            if (!sName) return;
                            const sChip = document.createElement('button');
                            sChip.type = 'button';
                            sChip.setAttribute('data-sender-filter', sName);
                            sChip.className = 'sidebar-sender-btn px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer whitespace-nowrap';
                            sChip.textContent = sName;
                            sChip.onclick = () => applySenderSelection(sName);
                            smartSendersWrap.appendChild(sChip);
                        });
                    }
                }

                // Update and initialize smart filters (cached per chat for 0ms repeat opens on huge chats)
                const pad2 = (n) => (n < 10 ? '0' + n : '' + n);
                const formatIsoYmd = (p) => `${p.y}-${pad2(p.mon)}-${pad2(p.day)}`;

                window.updateFilterCounts = function() {
                    const total = allMessages ? allMessages.length : 0;
                    const elAll = document.getElementById('chip-count-all');
                    const elLinks = document.getElementById('chip-count-links');
                    const elMedia = document.getElementById('chip-count-media');
                    const elStickers = document.getElementById('chip-count-stickers');
                    const elBookmarks = document.getElementById('chip-count-bookmarks');
                    const dateInput = document.getElementById('filter-date-input');

                    if (!total) {
                        if (elAll) elAll.textContent = '0';
                        if (elLinks) elLinks.textContent = '0';
                        if (elMedia) elMedia.textContent = '0';
                        if (elStickers) elStickers.textContent = '0';
                        if (elBookmarks) elBookmarks.textContent = '0';
                        if (dateInput) {
                            dateInput.removeAttribute('min');
                            dateInput.removeAttribute('max');
                        }
                        return;
                    }

                    const cacheKey = `${currentChat || ''}:${total}`;
                    let cached = window._kothaFilterCache?.key === cacheKey && window._kothaFilterCache.source === allMessages
                        ? window._kothaFilterCache
                        : null;

                    if (!cached) {
                        let linkCount = 0, mediaCount = 0, stickerCount = 0;
                        let minIso = '', maxIso = '', busy = '';
                    const days = new Map();
                        for (let i = 0; i < total; i++) {
                            const m = allMessages[i];
                            if (isLinkMessage(m)) linkCount++;
                            if (isMediaMessage(m)) mediaCount++;
                            if (isStickerMessage(m)) stickerCount++;
                            if (m.date) {
                                const pd = parseMsgDate(m.date);
                                if (pd) {
                                    const iso = formatIsoYmd(pd);
                                    if (m.type !== 'system') days.set(iso,(days.get(iso)||0)+1);
                            if (!minIso || iso < minIso) minIso = iso;
                                    if (!maxIso || iso > maxIso) maxIso = iso;
                                }
                            }
                        }
                        for (const [day,count] of days) {
                        if (!busy || count > days.get(busy) || (count === days.get(busy) && day < busy)) busy = day;
                    }
                    cached = { key: cacheKey, source:allMessages, days, busy, total, linkCount, mediaCount, stickerCount, minIso, maxIso };
                        window._kothaFilterCache = cached;
                    }

                    const bookmarkedSet = getBookmarkedIds(currentChat);
                    if (elAll) elAll.textContent = cached.total.toLocaleString();
                    if (elLinks) elLinks.textContent = cached.linkCount.toLocaleString();
                    if (elMedia) elMedia.textContent = cached.mediaCount.toLocaleString();
                    if (elStickers) elStickers.textContent = cached.stickerCount.toLocaleString();
                    if (elBookmarks) elBookmarks.textContent = bookmarkedSet.size.toLocaleString();
                    if (dateInput) {
                        dateInput.removeAttribute('min');
                    dateInput.removeAttribute('max');
                    if (cached.minIso) dateInput.min = cached.minIso;
                        if (cached.maxIso) dateInput.max = cached.maxIso;
                    }
                };
                window.updateFilterCounts();

                // Unified filter setter
                window.setChatFilter = function(type = 'all', dateStr = currentFilterDate, opts = {}) {
                    if (!allMessages || allMessages.length === 0 || currentChat === '__global__') {
                        if (window.kothaToast) window.kothaToast('Open or import a WhatsApp chat first to filter');
                        if (typeof window.closeMobileFilterModal === 'function') window.closeMobileFilterModal();
                        return;
                    }

                    currentFilterType = type || 'all';
                    if (dateStr !== undefined) {
                        currentFilterDate = dateStr;
                    document.getElementById('filter-date-input').value = dateStr || '';
                    }

                    // Update in-chat pill buttons
                    document.querySelectorAll('.chat-filter-chip').forEach(chip => {
                        const cType = chip.getAttribute('data-filter-type');
                        chip.setAttribute('aria-pressed',String(cType === currentFilterType));
                    if (cType === currentFilterType) chip.classList.add('active');
                        else chip.classList.remove('active');
                    });

                    // Update sidebar & mobile modal filter buttons
                    document.querySelectorAll('.sidebar-filter-btn').forEach(btn => {
                        const bType = btn.getAttribute('data-type');
                        btn.setAttribute('aria-pressed',String(bType === currentFilterType));
                    if (bType === currentFilterType) btn.classList.add('active');
                        else btn.classList.remove('active');
                    });

                    // Update bottom bar Media button
                    const isMedia = (currentFilterType === 'media');
                    [document.getElementById('btn-media'), document.getElementById('btn-media-2'), document.querySelector('.qa-btn[data-target="btn-media"]')].forEach(btn => {
                        if (!btn) return;
                        btn.classList.toggle('kotha-qa-active', isMedia);
                    });

                    if (typeof window.kothaSyncSenderFilterUI === 'function') window.kothaSyncSenderFilterUI();

                    const hasActiveFilter = (currentFilterType !== 'all' || !!currentFilterDate || !!activeSenderFilter);
                    [document.getElementById('reset-filters'), document.getElementById('mobile-filter-reset')].forEach(resetBtn => {
                        if (resetBtn) resetBtn.classList.toggle('hidden', !hasActiveFilter);
                    });

                    // Tint mobile bottom Filter icon when a filter is active
                    const qaFilterBtn = document.querySelector('.qa-btn[data-target="btn-filters-toggle"]');
                    if (qaFilterBtn) {
                        qaFilterBtn.classList.toggle('kotha-qa-active', hasActiveFilter);
                    }

                    const bookmarkedSet = currentFilterType === 'bookmarks' ? getBookmarkedIds(currentChat) : null;

                    // Filter allMessages into displayedMessages
                    const targetParts = currentFilterDate?.split('-').map(Number);
                displayedMessages = !hasActiveFilter ? allMessages : allMessages.filter(msg => {
                        if (activeSenderFilter && msg.sender !== activeSenderFilter) return false;
                        if (currentFilterType === 'links' && !isLinkMessage(msg)) return false;
                        if (currentFilterType === 'media' && !isMediaMessage(msg)) return false;
                        if (currentFilterType === 'stickers' && !isStickerMessage(msg)) return false;
                        if (currentFilterType === 'bookmarks' && !(msg.id !== undefined && msg.id !== null && bookmarkedSet.has(String(msg.id)))) return false;
                        if (currentFilterDate) {
                            const parsed = parseMsgDate(msg.date);
                            if (!parsed) return false;
                            if (parsed.y !== targetParts[0] || parsed.mon !== targetParts[1] || parsed.day !== targetParts[2]) return false;
                        }
                        return true;
                    });

                    // Subheader active filter badge + reveal bar on mobile when filtered
                    const filterBar = document.getElementById('chat-filter-bar');
                    const badgeWrap = document.getElementById('chat-filter-badge');
                    const badgeText = document.getElementById('chat-filter-badge-text');
                    if (filterBar) {
                        if (hasActiveFilter) {
                            filterBar.classList.remove('hidden');
                        } else if (isMobile()) {
                            filterBar.classList.add('hidden');
                        }
                    }
                    if (badgeWrap && badgeText) {
                        if (hasActiveFilter) {
                            badgeWrap.classList.remove('hidden');
                            let label = '';
                            if (currentFilterType === 'links') label = `${displayedMessages.length.toLocaleString()} links`;
                            else if (currentFilterType === 'media') label = `${displayedMessages.length.toLocaleString()} media`;
                            else if (currentFilterType === 'stickers') label = `${displayedMessages.length.toLocaleString()} stickers`;
                            else if (currentFilterType === 'bookmarks') label = `${displayedMessages.length.toLocaleString()} saved`;
                            else label = displayedMessages.length.toLocaleString() + (displayedMessages.length === 1 ? ' message' : ' messages');
                    if (activeSenderFilter) label += ' · ' + activeSenderFilter;
                    if (currentFilterDate) label += ' · ' + new Date(currentFilterDate+'T12:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
                    badgeText.textContent = label;
                    badgeText.title = label;
                        } else {
                            badgeWrap.classList.add('hidden');
                        }
                    }

                    if (!opts?.skipRender) {
                        if (displayedMessages.length > 0) {
                            const end = opts.fromStart ? Math.min(CHUNK_SIZE,displayedMessages.length) : displayedMessages.length;
                        const start = Math.max(0, end - CHUNK_SIZE);
                        renderChats(start, end, 'reset');
                        if (opts.fromStart) scrollArea.scrollTop = 0;
                        else snapChatToBottom();
                            statsInfo.innerHTML = `Showing <span class="font-bold kotha-accent-text">${displayedMessages.length.toLocaleString()}</span> ${displayedMessages.length === 1 && currentFilterType === 'all' ? 'message' : (currentFilterType === 'all' ? 'messages' : currentFilterType)}.`;
                        } else {
                            renderChats(-1, -1, 'reset');
                            statsInfo.innerHTML = `Showing <span class="font-bold kotha-accent-text">0</span> messages.`;
                        }
                    } else if (statsInfo) {
                        statsInfo.innerHTML = `Showing <span class="font-bold kotha-accent-text">${displayedMessages.length.toLocaleString()}</span> ${displayedMessages.length === 1 && currentFilterType === 'all' ? 'message' : (currentFilterType === 'all' ? 'messages' : currentFilterType)}.`;
                    }

                    if (typeof window.closeMobileFilterModal === 'function') {
                        window.closeMobileFilterModal();
                    }
                };

                window.clearChatFilters = function(opts = {}) {
                    currentFilterType = 'all';
                    currentFilterDate = null;
                    activeSenderFilter = null;
                    if (typeof window.kothaSyncSenderFilterUI === 'function') window.kothaSyncSenderFilterUI();
                    const dateInput = document.getElementById('filter-date-input');
                    if (dateInput) dateInput.value = '';
                    window.setChatFilter('all', null, opts);
                };

                const resetFiltersBtn = document.getElementById('reset-filters');
                if (resetFiltersBtn) {
                    resetFiltersBtn.onclick = () => window.clearChatFilters();
                }
                const mobileResetBtn = document.getElementById('mobile-filter-reset');
                if (mobileResetBtn) {
                    mobileResetBtn.onclick = () => window.clearChatFilters();
                }

                // Reuse the existing counts pass, including on very large exports.
            function exploreDay(key) {
                const {days,busy} = window._kothaFilterCache || {};
                if (!days?.size) return window.kothaToast?.('No dated messages in this chat');
                let day = busy;
                if (key === 'first') {
                    for (const date of days.keys()) if (date < day) day = date;
                } else if (key === 'random') {
                    const dates = [...days.keys()].filter(d=>d!==currentFilterDate);
                    day = dates[Math.floor(Math.random()*dates.length)] || busy;
                }
                activeSenderFilter = null;
                window.setChatFilter('all',day,{fromStart:true});
                window.kothaToast?.(({first:'First day',busy:'Busiest day',random:'A day to revisit'})[key]+' · '+day);
            }
            document.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>exploreDay(b.dataset.day));
            document.getElementById('only-date-btn').onclick=()=>{
                const value = document.getElementById('filter-date-input').value;
                if (!value) return window.kothaToast?.('Select a date first');
                window.setChatFilter(currentFilterType,value,{fromStart:true});
            };
                const jumpDateBtn = document.getElementById('jump-to-date-btn');
                const filterDateInput = document.getElementById('filter-date-input');
                if (jumpDateBtn && filterDateInput) {
                    jumpDateBtn.onclick = () => {
                        if (!allMessages || !allMessages.length || currentChat === '__global__') {
                            if (window.kothaToast) window.kothaToast('Open an imported chat first');
                            if (typeof window.closeMobileFilterModal === 'function') window.closeMobileFilterModal();
                            return;
                        }
                        const val = filterDateInput.value;
                        if (!val) {
                            if (window.kothaToast) window.kothaToast('Select a date first');
                            return;
                        }
                        filterDateInput.blur();
                        const parts = val.split('-');
                        if (parts.length !== 3) return;
                        const targetY = parseInt(parts[0], 10);
                        const targetM = parseInt(parts[1], 10);
                        const targetD = parseInt(parts[2], 10);

                        if (currentFilterType !== 'all' || activeSenderFilter || currentFilterDate) {
                            window.clearChatFilters({ skipRender: true });
                        }

                        let targetIdx = -1;
                        let nearestIdx = -1;
                        let bestDelta = Infinity;
                        const targetTs = new Date(targetY, targetM - 1, targetD).getTime();

                        for (let i = 0; i < displayedMessages.length; i++) {
                            const parsed = parseMsgDate(displayedMessages[i].date);
                            if (!parsed) continue;
                            if (parsed.y === targetY && parsed.mon === targetM && parsed.day === targetD) {
                                targetIdx = i;
                                break;
                            }
                            const msgTs = new Date(parsed.y, parsed.mon - 1, parsed.day).getTime();
                            const delta = Math.abs(msgTs - targetTs);
                            if (delta < bestDelta) {
                                bestDelta = delta;
                                nearestIdx = i;
                            }
                        }

                        const jumpIdx = targetIdx !== -1 ? targetIdx : nearestIdx;
                        if (jumpIdx !== -1) {
                            const halfWin = Math.max(80, CHUNK_SIZE);
                            const start = Math.max(0, jumpIdx - halfWin);
                            const end = Math.min(displayedMessages.length, jumpIdx + halfWin);
                            _jumpLockUntil = Date.now() + 550;
                            _jumpUserUnlockAfter = Date.now() + 120;
                            clearTimeout(_jumpTimer1);
                            clearTimeout(_jumpTimer2);
                            renderChats(start, end, 'reset');
                            const targetMsg = displayedMessages[jumpIdx];
                            const alignDateJump = () => {
                                const targetEl = document.getElementById(`msg-${targetMsg.id}`);
                                if (targetEl && scrollArea) {
                                    const elRect = targetEl.getBoundingClientRect();
                                    const areaRect = scrollArea.getBoundingClientRect();
                                    scrollArea.scrollTop = Math.max(0, scrollArea.scrollTop + (elRect.top - areaRect.top) - (areaRect.height / 2) + (elRect.height / 2));
                                    return targetEl;
                                }
                                return null;
                            };
                            const flashedEl = alignDateJump();
                            if (flashedEl) {
                                flashedEl.classList.add('jump-highlight');
                                setTimeout(() => flashedEl.classList.remove('jump-highlight'), 2500);
                            }
                            _jumpTimer1 = setTimeout(alignDateJump, 90);
                            _jumpTimer2 = setTimeout(alignDateJump, 280);
                            if (targetIdx !== -1) {
                                statsInfo.innerHTML = `Jumped to <span class="font-bold kotha-accent-text">${val}</span>.`;
                            } else {
                                const nearestLabel = targetMsg.date || val;
                                statsInfo.innerHTML = `Closest match on <span class="font-bold kotha-accent-text">${escapeHTML(nearestLabel)}</span>.`;
                                if (window.kothaToast) window.kothaToast(`No msgs on ${val} — jumped to nearest (${nearestLabel})`);
                            }
                            if (typeof window.closeMobileFilterModal === 'function') window.closeMobileFilterModal();
                            toggleSidebar(false);
                        } else {
                            if (window.kothaToast) window.kothaToast('No dated messages found in this chat');
                            else statsInfo.innerHTML = `<span class="text-amber-500 font-semibold">No messages found on ${val}</span>`;
                        }
                    };
                }

                document.getElementById('chat-filter-badge-text').onclick = () => {
                if (isMobile()) window.openMobileFilterModal?.();
                else if (document.getElementById('smart-filters-container').classList.contains('hidden')) document.getElementById('btn-filters-toggle')?.click();
            };
            // Global delegator for filter chips & buttons
                if (!window._kothaFilterClicksBound) {
                    window._kothaFilterClicksBound = true;
                    document.addEventListener('click', (e) => {
                        const chip = e.target.closest('.chat-filter-chip');
                        if (chip) {
                            const type = chip.getAttribute('data-filter-type');
                            if (type && typeof window.setChatFilter === 'function') {
                                window.setChatFilter(currentFilterType === type && type !== 'all' ? 'all' : type);
                            }
                            return;
                        }

                        const sBtn = e.target.closest('.sidebar-filter-btn');
                        if (sBtn) {
                            const type = sBtn.getAttribute('data-type');
                            if (type && typeof window.setChatFilter === 'function') {
                                window.setChatFilter(currentFilterType === type && type !== 'all' ? 'all' : type);
                            }
                            return;
                        }

                        if (e.target.closest('#chat-filter-badge-clear') && typeof window.clearChatFilters === 'function') {
                            window.clearChatFilters();
                            return;
                        }
                    });
                }

                // Check if user has selected who they are in this chat
                if (!myName && chatName !== 'kotha_assistant' && chatName !== '__global__') {
                    // Reset render boundaries so scroll handlers don't leak messages
                    renderStart = 0;
                    renderEnd = 0;
                    // Do NOT render one-sided chat!
                    chatContainer.innerHTML = `
                        <div class="flex flex-col items-center justify-center min-h-[380px] p-6 text-center max-w-md mx-auto my-auto animate-fade-in" style="margin-top:auto;margin-bottom:auto;">
                            <div class="w-14 h-14 rounded-xl bg-gray-100 dark:bg-white/10 text-gray-800 dark:text-gray-200 flex items-center justify-center mb-4 border border-gray-200 dark:border-white/10">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                            </div>
                            <h3 class="text-xl font-semibold text-gray-900 dark:text-white mb-2 tracking-tight">Who are you in this chat?</h3>
                            <p class="text-sm text-gray-500 dark:text-gray-400 mb-6 leading-relaxed max-w-xs">
                                Select your name so your messages appear on the right, and the contact's replies align on the left.
                            </p>
                            <button id="chat-select-identity-btn" class="px-5 py-3 bg-gray-900 hover:bg-gray-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold text-sm rounded-xl active:scale-[0.98] transition cursor-pointer flex items-center gap-2">
                                <span>Select Who You Are</span>
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                            </button>
                        </div>
                    `;
                    const promptBtn = document.getElementById('chat-select-identity-btn');
                    if (promptBtn) {
                        promptBtn.onclick = () => {
                            if (typeof window.ensureIdentity === 'function') {
                                window.ensureIdentity(currentChat, true).then((chosen) => {
                                    if (chosen) {
                                        loadData(currentChat);
                                    }
                                });
                            }
                        };
                    }
                    window.kothaChatLoading = false;
                    window.kothaLoadedChat = chatName;
                    updateHeaderIdentityPill();
                    return;
                }

                if (!['kotha_assistant','__global__'].includes(chatName) && allMessages.length)
                    document.querySelectorAll('[data-open-memories]').forEach(b=>b.hidden=false);
                // Initial render: last CHUNK_SIZE messages
                const end = allMessages.length;
                const start = Math.max(0, end - CHUNK_SIZE);
                renderChats(start, end);
                updateHeaderIdentityPill();

                if (filterBar && chatName !== '__global__') {
                    filterBar.classList.remove('hidden');
                }

                const plan = queuedMoment?.chat === chatName ? queuedMoment.key : null;
            if (plan) queuedMoment = null;
            if (plan === 'first' || plan === 'busy') exploreDay(plan);
            else {
                const initialView = displayedMessages;
                const settle = () => {
                    if (currentChat === chatName && displayedMessages === initialView && renderStart === start) snapChatToBottom();
                };
                snapChatToBottom();
                requestAnimationFrame(settle);
                setTimeout(settle, 100);
                setTimeout(settle, 220);
                if (plan === 'wrapped') document.getElementById('btn-wrapped')?.click();
            }

                if (window.kothaLoadAiHistory && chatName !== 'kotha_assistant') {
                    window.kothaLoadAiHistory(chatName);
                }

            } else {
                chatContainer.innerHTML = '';
            }
        } catch (e) {
            statsInfo.innerText = "Fetch error: " + e.message;
            window.kothaChatLoading = false;
        }
    };

    // ---------- Chat List UI Rendering ----------
    const chatListUI = document.getElementById('chat-list-ui');

    const chatColors = [
        'from-[#c86446] to-[#9a3f28]',
        'from-[#b05a7a] to-[#823855]',
        'from-[#b87b45] to-[#8c572b]',
        'from-[#9e5347] to-[#74342d]',
        'from-[#b96b54] to-[#894230]',
        'from-[#9c6157] to-[#6f3d35]',
    ];

    function getUploadPromoCardHtml() {
        return `
            <div class="kotha-cute-upload-card" onclick="document.getElementById('open-upload-btn')?.click()" style="cursor: pointer;">
                <!-- Cute floating 3D squircle avatar with sparkles -->
                <div class="kotha-cute-upload-icon-wrap">
                    <div class="kotha-cute-upload-icon">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>
                        </svg>
                    </div>
                    <span class="kotha-cute-sparkle-badge">✨</span>
                </div>

                <!-- Cute Title -->
                <div class="kotha-cute-title">Import your first chat</div>

                <!-- Clean Promo Badges -->
                <p class="kotha-cute-desc">
                    Import chat (<strong class="kotha-accent-text">.zip</strong> or <strong class="kotha-accent-text">.txt</strong>) to search, make Wrapped cards and explore AI
                </p>

                <div class="kotha-cute-badges-row">
                    <span class="kotha-cute-pill">Searchable</span>
                    <span class="kotha-cute-pill">Smart AI</span>
                    <span class="kotha-cute-pill">Free</span>
                </div>

                <!-- PROMINENT UPLOAD BUTTON (INDUSTRY STANDARD) -->
                <button type="button" class="kotha-cute-upload-btn" onclick="event.stopPropagation(); document.getElementById('open-upload-btn')?.click()">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>
                    </svg>
                    <span>Choose chat export</span>
                </button>

                <!-- Sub-action / helper -->
                <div class="kotha-cute-sub-action">
                    <span>Tap to browse, or drag &amp; drop</span>
                </div>
            </div>
        `;
    }

    function renderChatList(chats, activeChat) {
        if (!chatListUI) return;
        const listScroll = chatListUI.scrollTop;
        const fragment = document.createDocumentFragment();
        const realChats = (chats || []).filter(c => c && c !== 'kotha_assistant' && c !== '__global__');
        if (typeof window.kothaUpdateUpgradeVisibility === 'function') {
            window.kothaUpdateUpgradeVisibility(realChats.length > 0);
        }
        if (chats.length === 0) {
            chatListUI.innerHTML = getUploadPromoCardHtml();
            return;
        }
        chats.forEach((chat, idx) => {
            const isAssistant = chat === 'kotha_assistant';
            const chatMeta = window._chatMetaCache?.[chat];
            const isGenericName = (name) => !name || /^(chat|whatsapp[\s_-]*chat)[\s_-]*\d*$/i.test(String(name).trim());
            let displayName;
            if (isAssistant) {
                displayName = 'Kotha Assistant';
            } else if (chatMeta?.customName) {
                displayName = chatMeta.customName;
            } else if (!chatMeta?.isGroup && chatMeta?.counterpartyName) {
                displayName = chatMeta.counterpartyName;
            } else if (chatMeta?.contactName && chatMeta.contactName !== 'Kotha Assistant' && !isGenericName(chatMeta.contactName)) {
                displayName = cleanDisplayName(chatMeta.contactName);
            } else if (Array.isArray(chatMeta?.participants) && chatMeta.participants.length > 0) {
                if (chatMeta.participants.length >= 2) {
                    displayName = `${chatMeta.participants[0]} & ${chatMeta.participants[1]}`;
                } else {
                    displayName = chatMeta.participants[0];
                }
            } else {
                displayName = cleanDisplayName(chat);
            }
            if (!displayName || !displayName.trim()) displayName = 'WhatsApp Chat';
            const initial = firstUnicodeChar(displayName, 'W');
            const colorClass = chatColors[idx % chatColors.length];
            const isActive = chat === activeChat;

            // Get last message preview from cache if available
            const lastMsg = chatMeta?.lastMessage || (isAssistant ? "Ask me anything about OnlineKotha…" : '');
            const lastTime = chatMeta?.lastTime || '';
            const msgCount = chatMeta?.messageCount || chatMeta?.count || '';

            let subTextHtml = '';
            if (isActive) {
                subTextHtml = '<span class="kotha-accent-text font-semibold">● Active</span>';
            } else if (lastMsg) {
                subTextHtml = `<span class="truncate">${escapeHTML(lastMsg)}</span>`;
            } else if (msgCount) {
                const countNum = Number(msgCount);
                const countStr = countNum === 1 ? '1 message' : (countNum > 999 ? (countNum / 1000).toFixed(1) + 'k messages' : countNum + ' messages');
                subTextHtml = `<span class="kotha-soft-text">${countStr}</span>`;
            } else {
                subTextHtml = '<span>Tap to open</span>';
            }

            const item = document.createElement('div');
            item.className = `chat-item flex items-center gap-3 px-3 py-2.5 mx-1 mb-0 rounded-xl cursor-pointer transition-all duration-200 group border-b border-gray-100 dark:border-gray-800/50 last:border-0 ${isActive ? 'bg-indigo-50/80 dark:bg-[#2a3942] shadow-sm ring-1 ring-indigo-100 dark:ring-transparent' : 'hover:bg-gray-50 dark:hover:bg-[#202c33]'}`;
            item.dataset.chat = chat;
            item.innerHTML = `
                ${isAssistant
                    ? `<div class="w-9 h-9 rounded-xl kotha-assistant-avatar flex items-center justify-center shrink-0"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>`
                    : `<div class="w-9 h-9 rounded-full bg-gradient-to-br ${colorClass} flex items-center justify-center text-white font-bold text-[14px] shadow-sm shrink-0">${initial}</div>`
                }
                <div class="min-w-0 flex-1 pb-0.5">
                    <div class="flex items-center justify-between gap-1 mt-0">
                        <div class="flex items-center gap-1.5 overflow-hidden">
                            <p class="text-[14px] font-semibold text-gray-900 dark:text-gray-100 truncate leading-tight tracking-tight">${escapeHTML(displayName)}</p>
                            ${chatMeta?.deletedByUser ? '<span class="px-1 py-0.5 rounded text-[9px] font-bold bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 border border-red-200 dark:border-red-800 shrink-0">Deleted</span>' : ''}
                        </div>
                        <span class="text-[10px] text-gray-400 font-medium shrink-0 whitespace-nowrap">${lastTime}</span>
                    </div>
                    <div class="flex items-center justify-between gap-1 mt-0.5">
                        <p class="text-[12px] text-gray-500 dark:text-gray-400 font-normal truncate leading-tight">${subTextHtml}</p>
                    </div>
                </div>
                <div class="flex items-center gap-0.5 shrink-0 opacity-75 md:opacity-0 md:group-hover:opacity-100 transition">
                    <button class="chat-rename-btn w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 md:text-gray-300 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition" title="Rename chat" data-chat="${chat}">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                    <button class="chat-del-btn w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 md:text-gray-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition" title="Delete chat" data-chat="${chat}">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                </div>
            `;
            // Rename button
            const renameBtn = item.querySelector('.chat-rename-btn');
            if (renameBtn) {
                renameBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    if (window.__IS_GUEST__ === true) {
                        if (typeof window.openAuthModal === 'function') {
                            window.openAuthModal('Sign in free to rename, delete, or organize your uploaded chats!');
                        }
                        return;
                    }
                    const newName = prompt(`Rename "${displayName}" to:`, displayName);
                    if (!newName || !newName.trim() || newName.trim() === displayName) return;
                    const cleanNewName = newName.trim();
                    try {
                        const r = await fetch(`/api/chats/${encodeURIComponent(chat)}/rename`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ newName: cleanNewName })
                        });
                        if (r.status === 401) {
                            if (typeof window.openAuthModal === 'function') window.openAuthModal('Sign in free to rename chats!');
                            return;
                        }
                        if (!r.ok) throw new Error('Rename failed');
                        if (!window._chatMetaCache) window._chatMetaCache = {};
                        if (!window._chatMetaCache[chat]) window._chatMetaCache[chat] = {};
                        window._chatMetaCache[chat].contactName = cleanNewName;
                        window._chatMetaCache[chat].customName = cleanNewName;
                        
                        if (chat === currentChat) {
                            const headerName = document.getElementById('chat-header-name');
                            if (headerName) headerName.innerText = cleanNewName;
                        }
                        renderChatList(loadedChats || [], currentChat);
                    } catch (err) {
                        if (window.kothaToast) window.kothaToast('Could not rename chat: ' + err.message);
                    }
                });
            }

            // Delete button
            const delBtn = item.querySelector('.chat-del-btn');
            if (delBtn) {
                delBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    if (window.__IS_GUEST__ === true) {
                        if (typeof window.openAuthModal === 'function') {
                            window.openAuthModal('Sign in free to manage or permanently delete chats!');
                        }
                        return;
                    }
                    if (!confirm(`Are you sure you want to delete "${displayName}"?`)) return;
                    try {
                        const res = await fetch(`/api/chats/${encodeURIComponent(chat)}`, { method: 'DELETE' });
                        if (res.status === 401) {
                            if (typeof window.openAuthModal === 'function') window.openAuthModal('Sign in free to delete uploaded chats!');
                            return;
                        }
                        if (!res.ok) throw new Error('Delete failed');
                        loadedChats = loadedChats.filter(c => c !== chat);
                        if (chat === currentChat) {
                            document.getElementById('close-chat-btn')?.click();
                        }
                        renderChatList(loadedChats, currentChat);
                    } catch (error) {
                        if (window.kothaToast) window.kothaToast('Failed to delete chat: ' + error.message);
                    }
                });
            }

            item.addEventListener('click', (e) => {
                if (e.target.closest('.chat-del-btn') || e.target.closest('.chat-rename-btn')) return;
                if (chat === currentChat && !document.getElementById('empty-state')) {
                    if (isMobile() || window.kothaCompact) toggleSidebar(false);
                    return;
                }
                if (currentChat === '__global__') {
                    deactivateGlobalUI();
                }
                if (searchBox && searchBox.value) {
                    searchBox.value = '';
                    if (searchClearBtn) searchClearBtn.classList.add('hidden');
                    if (searchResultsContainer) searchResultsContainer.classList.add('hidden');
                    if (resultsList) resultsList.innerHTML = '';
                    document.getElementById('global-space-section')?.classList.remove('hidden');
                    document.getElementById('chats-list-section')?.classList.remove('hidden');
                }
                currentChat = chat;
                window.currentChat = chat; localStorage.setItem("kotha_active_chat", chat);
                try {
                    const newUrl = new URL(window.location.href);
                    newUrl.searchParams.set('chat', chat);
                    window.history.replaceState({ chat }, '', newUrl.toString());
                } catch(e) {}
                const selector = document.getElementById('chat-selector');
                if (selector) selector.value = chat;
                removeEmptyState();
                renderChatList(chats, chat);
                loadData(chat).then(() => {
                    if (window.innerWidth >= 768) {
                        const inp = document.getElementById('bottom-ai-input');
                        if (inp) inp.focus({ preventScroll: true });
                    }
                });

                toggleSidebar(false);
                // Also try focus after sidebar animation completes (mobile)
                setTimeout(() => { 
                    if (window.innerWidth >= 768) {
                        const inp = document.getElementById('bottom-ai-input'); 
                        if (inp) inp.focus({ preventScroll: true }); 
                    }
                }, 350);
            });
            fragment.appendChild(item);
        });
        chatListUI.replaceChildren(fragment);

        if (realChats.length === 0 && chats.includes('kotha_assistant')) {
            const promoDiv = document.createElement('div');
            promoDiv.innerHTML = getUploadPromoCardHtml();
            if (promoDiv.firstElementChild) chatListUI.appendChild(promoDiv.firstElementChild);
        }

        // Add Reactivate Assistant button if hidden
        if (localStorage.getItem('hide_kotha_assistant') === 'true') {
            const btnContainer = document.createElement('div');
            btnContainer.className = 'mt-4 flex justify-center pb-4';
            btnContainer.innerHTML = `
                <button class="text-[11px] text-indigo-500 font-medium hover:underline flex items-center gap-1 opacity-80 hover:opacity-100 transition">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                    Reactivate Assistant
                </button>
            `;
            btnContainer.querySelector('button').addEventListener('click', () => {
                localStorage.removeItem('hide_kotha_assistant');
                if (!loadedChats.includes('kotha_assistant')) {
                    loadedChats.push('kotha_assistant');
                }
                renderChatList(loadedChats, currentChat);
            });
            chatListUI.appendChild(btnContainer);
        }
        chatListUI.scrollTop = listScroll;
    }

    // Keep reference to loaded chats for re-rendering
    let loadedChats = [];

    const loadChatsList = async () => {
        // Show skeleton in sidebar while loading
        if (chatListUI) {
            chatListUI.innerHTML = `
                <div class="skeleton-chat-item"><div class="skeleton skeleton-avatar"></div><div class="skeleton-lines"><div class="skeleton skeleton-line skeleton-line-long"></div><div class="skeleton skeleton-line skeleton-line-short"></div></div></div>
                <div class="skeleton-chat-item"><div class="skeleton skeleton-avatar"></div><div class="skeleton-lines"><div class="skeleton skeleton-line skeleton-line-long"></div><div class="skeleton skeleton-line skeleton-line-short"></div></div></div>
                <div class="skeleton-chat-item"><div class="skeleton skeleton-avatar"></div><div class="skeleton-lines"><div class="skeleton skeleton-line skeleton-line-long"></div><div class="skeleton skeleton-line skeleton-line-short"></div></div></div>
            `;
        }
        try {
            const resp = await fetch('/api/chats?include=meta');
            if (resp.status === 401) {
                return;
            }
            if (!resp.ok) {
                const assistantHidden = localStorage.getItem('hide_kotha_assistant') === 'true';
                const fallbackChats = assistantHidden ? [] : ['kotha_assistant'];
                loadedChats = fallbackChats;
                renderChatList(fallbackChats, currentChat);
                return;
            }
            const rawChats = await resp.json();
            // An older server returns the original array during a rolling deploy.
            const legacy = Array.isArray(rawChats);
            const chats = legacy ? rawChats : (rawChats?.folders || []);
            const metaMap = legacy
                ? await fetch('/api/chats/meta').then(r => r.ok ? r.json() : null).catch(() => null)
                : rawChats?.meta;

            // Kotha Assistant Injection
            const assistantHidden = localStorage.getItem('hide_kotha_assistant') === 'true';
            if (!assistantHidden && !chats.includes('kotha_assistant')) {
                chats.push('kotha_assistant');
            }
            loadedChats = chats;

            if (metaMap) {
                try {
                    if (!window._chatMetaCache) window._chatMetaCache = {};
                    for (const [folder, meta] of Object.entries(metaMap)) {
                        if (Object.prototype.hasOwnProperty.call(Object.prototype, folder)) continue;
                        if (!window._chatMetaCache[folder]) window._chatMetaCache[folder] = {};
                        if (typeof meta === 'object' && meta !== null) {
                            window._chatMetaCache[folder].contactName = meta.custom_name || meta.counterparty_name || meta.display_name;
                            window._chatMetaCache[folder].customName = meta.custom_name || null;
                            window._chatMetaCache[folder].counterpartyName = meta.counterparty_name || null;
                            window._chatMetaCache[folder].userParticipant = meta.user_participant || null;
                            window._chatMetaCache[folder].deletedByUser = meta.deleted_by_user;
                            window._chatMetaCache[folder].messageCount = meta.message_count;
                            window._chatMetaCache[folder].isGroup = meta.is_group === 1;
                            window._chatMetaCache[folder].participants = meta.participants;
                        } else {
                            window._chatMetaCache[folder].contactName = meta;
                        }
                    }
                } catch (_) {}
            }
            if (chats.includes('kotha_assistant')) {
                if (!window._chatMetaCache) window._chatMetaCache = {};
                if (!window._chatMetaCache['kotha_assistant']) window._chatMetaCache['kotha_assistant'] = {};
                window._chatMetaCache['kotha_assistant'].contactName = "Kotha Assistant";
                window._chatMetaCache['kotha_assistant'].isGroup = false;

                const cacheMsgs = window._chatMsgCache && window._chatMsgCache['kotha_assistant'];
                if (cacheMsgs && cacheMsgs.length > 0) {
                    const last = cacheMsgs[cacheMsgs.length - 1];
                    window._chatMetaCache['kotha_assistant'].lastMessage = last.text.length > 40 ? last.text.slice(0, 40) + '…' : last.text;
                    window._chatMetaCache['kotha_assistant'].lastTime = last.time || '';
                } else if (!window._chatMetaCache['kotha_assistant'].lastMessage) {
                    const isImpersonating = window.__USER__ && window.__USER__.is_impersonating;
                    const uKey = window.__USER__ ? `kotha_assistant_history_${window.__USER__.id}` : 'kotha_assistant_history';
                    const stored = !isImpersonating ? localStorage.getItem(uKey) : null;
                    let history = [];
                    if (stored) { try { history = JSON.parse(stored); } catch(e){} }
                    if (history.length > 0) {
                        const last = history[history.length - 1];
                        window._chatMetaCache['kotha_assistant'].lastMessage = last.text.length > 40 ? last.text.slice(0, 40) + '…' : last.text;
                        window._chatMetaCache['kotha_assistant'].lastTime = last.time || '';
                    } else {
                        window._chatMetaCache['kotha_assistant'].lastMessage = "Ask me anything about OnlineKotha…";
                        window._chatMetaCache['kotha_assistant'].lastTime = new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
                    }
                }
            }
            const selector = document.getElementById('chat-selector');
            if (!selector) return;
            selector.innerHTML = '<option value="">Select a chat...</option>';
            chats.forEach(chat => {
                const opt = document.createElement('option');
                opt.value = chat;
                opt.textContent = chat.replace('WhatsApp Chat - ', '');
                selector.appendChild(opt);
            });
            if (chats.length > 0) {
                const urlParams = new URLSearchParams(window.location.search);
                const urlChat = urlParams.get('chat');
                const savedChat = localStorage.getItem('kotha_active_chat');
                let targetChat = urlChat || savedChat;
                
                // If the user is viewing a Direct Message (DM) via hash or saved DM conversation, do NOT load WhatsApp chats
                const isViewingDM = (window.location.hash && window.location.hash.startsWith('#chat-')) || (localStorage.getItem('kotha_dm_view') === 'messages' && localStorage.getItem('kotha_dm_active_conv'));
                if (isViewingDM) {
                    targetChat = null;
                }

                if (targetChat === '__global__') {
                    const isGuest = window.__IS_GUEST__ === true || !window.__USER__ || (window.__USER__ && window.__USER__.plan === 'guest');
                    if (isGuest) {
                        localStorage.removeItem('kotha_active_chat');
                        if (typeof window.openAuthModal === 'function') {
                            window.openAuthModal('Sign in with Google to join the Global Community Chat room!');
                        }
                    } else {
                        const btn = document.getElementById('global-chat-item');
                        if (btn) btn.click();
                        if (isMobile() || window.kothaCompact) {
                            toggleSidebar(false);
                        }
                    }
                } else if (targetChat) {
                    const match = chats.find(c => c === targetChat || c.toLowerCase() === targetChat.toLowerCase());
                    if (match) {
                        if (selector) selector.value = match;
                        currentChat = match;
                        window.currentChat = match; localStorage.setItem("kotha_active_chat", match);
                        
                        try {
                            const newUrl = new URL(window.location.href);
                            if (newUrl.searchParams.get('chat') !== match) {
                                newUrl.searchParams.set('chat', match);
                                window.history.replaceState({ chat: match }, '', newUrl.toString());
                            }
                        } catch(e) {}

                        if (!window.__kothaSkipNextAutoOpen) {
                            loadData(match);
                        }
                        removeEmptyState();

                        // Keep mobile sidebar closed so the user stays inside the open chat after refresh
                        if (isMobile() || window.kothaCompact) {
                            toggleSidebar(false);
                        }
                    } else {
                        // Target chat not found
                        if (targetChat === 'kotha_assistant' && chats.includes('kotha_assistant')) {
                            currentChat = 'kotha_assistant';
                            window.currentChat = 'kotha_assistant'; localStorage.setItem("kotha_active_chat", 'kotha_assistant');
                            loadData('kotha_assistant');
                            removeEmptyState();
                            if (isMobile() || window.kothaCompact) {
                                toggleSidebar(false);
                            }
                        } else {
                            showEmptyState(); // Restore empty state
                        }
                    }
                } else if (currentChat && chats.includes(currentChat)) {
                    // Already viewing an active chat, preserve it
                    if (selector) selector.value = currentChat;
                    removeEmptyState();
                    if (isMobile() || window.kothaCompact) {
                        toggleSidebar(false);
                    }
                } else if (!isViewingDM) {
                    if (chatParam === 'kotha_assistant' && chats.includes('kotha_assistant')) {
                        currentChat = 'kotha_assistant';
                        window.currentChat = 'kotha_assistant'; localStorage.setItem("kotha_active_chat", 'kotha_assistant');
                        loadData('kotha_assistant');
                        removeEmptyState();
                        if (isMobile() || window.kothaCompact) {
                            toggleSidebar(false);
                        }
                    } else {
                        // Fresh startup with no active chat: do not open any chat by default
                        currentChat = '';
                        window.currentChat = ''; localStorage.setItem("kotha_active_chat", '');
                        showEmptyState();
                        if (isMobile() || window.kothaCompact) {
                            toggleSidebar(true);
                        }
                    }
                }
                
                // Render visual chat list (always)
                renderChatList(chats, currentChat);
            } else {
                renderChatList([], '');
            }
        } catch (e) {
            console.error("Failed to load chats:", e);
            statsInfo.innerText = "Error loading chats list";
        }
    };

    // ── Skeleton Loading ──
    function showSkeleton() {
        chatContainer.innerHTML = `
            <div id="chat-skeleton" class="py-4 px-2">
                <div class="skeleton skeleton-date"></div>
                <div class="skeleton skeleton-bubble-left" style="width:50%;animation-delay:0.1s"></div>
                <div class="skeleton skeleton-bubble-right" style="animation-delay:0.2s"></div>
                <div class="skeleton skeleton-bubble-left" style="width:60%;animation-delay:0.3s"></div>
                <div class="skeleton skeleton-bubble-right-sm" style="animation-delay:0.4s"></div>
                <div class="skeleton skeleton-date" style="animation-delay:0.5s"></div>
                <div class="skeleton skeleton-bubble-right" style="width:55%;animation-delay:0.6s"></div>
                <div class="skeleton skeleton-bubble-left" style="animation-delay:0.7s"></div>
                <div class="skeleton skeleton-bubble-right-sm" style="width:35%;animation-delay:0.8s"></div>
                <div class="skeleton skeleton-bubble-left" style="width:45%;animation-delay:0.9s"></div>
            </div>`;
    }

    function showEmptyState() {
        document.getElementById('sample-demo-floating-banner')?.remove();
        document.querySelectorAll('[data-open-memories]').forEach(b=>b.hidden=true);
        // If the user is currently viewing a DM, do not show the WhatsApp empty state
        if (window.location.hash && window.location.hash.startsWith('#chat-')) return;
        
        if (closeSidebarBtn) {
            closeSidebarBtn.classList.add('hidden');
            closeSidebarBtn.classList.remove('flex');
        }
        
        const container = document.getElementById('chat-container');
        if (!container) return;

        // Hide header, bottom input, and mobile bottom toolbar robustly on empty state
        const header = document.getElementById('chat-header-bar');
        const footer = document.getElementById('bottom-ai-bar');
        const filterBar = document.getElementById('filter-buttons-container');
        const mobileNav = document.getElementById('mobile-bottom-nav');
        if (header) header.style.display = 'none';
        if (footer) footer.style.display = 'none';
        if (mobileNav) mobileNav.style.display = 'none';
        if (filterBar) filterBar.classList.add('hidden');
        
        // Hide participants
        const partContainer = document.getElementById('participant-filters-container');
        if (partContainer) { partContainer.innerHTML = ''; partContainer.classList.add('hidden'); }
        
        // Lock scroll area completely with inline style (more reliable than class)
        const scrollArea = document.getElementById('chat-scroll-area');
        if (scrollArea) {
            scrollArea.style.overflow = 'hidden';
            scrollArea.scrollTop = 0;
        }

        // Also ensure any lingering AI chat content is cleared
        const aiContainer = document.getElementById('ai-chat-container');
        if (aiContainer) aiContainer.innerHTML = '';

        // Check if user is on Pro/Paid plan to hide upsell (respect target user plan during impersonation)
        const isPro = window.__USER__ && (
            (window.__USER__.effective_plan === 'paid' || window.__USER__.plan === 'paid' || window.__USER__.plan === 'pro') &&
            (!window.__USER__.is_impersonating || window.__USER__.plan === 'paid' || window.__USER__.plan === 'pro')
        );

        container.innerHTML = `
            <div class="absolute inset-0 z-[25] flex flex-col items-center justify-center overflow-y-auto p-4 select-none" id="empty-state">
                
                <!-- Mobile sidebar open button (shows user avatar if signed in) -->
                <button id="empty-open-sidebar-btn" class="md:hidden absolute z-30 w-10 h-10 rounded-full bg-white dark:bg-[#202c33] shadow-md border border-gray-200 dark:border-gray-700 flex items-center justify-center transition hover:bg-gray-100 dark:hover:bg-gray-700 active:scale-95 cursor-pointer overflow-hidden" style="top: max(1rem, env(safe-area-inset-top)); left: 1rem;">
                    ${window.__USER__ && window.__USER__.avatar_url ? `
                        <img src="${window.__USER__.avatar_url}" referrerpolicy="no-referrer" class="w-full h-full object-cover rounded-full" alt="Profile">
                    ` : `
                        <svg class="w-5 h-5 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h7"></path>
                        </svg>
                    `}
                </button>

                <div class="empty-welcome">
                    <div class="welcome-memory-art" aria-hidden="true">
                        <img src="/img/letter-cats-small.webp" alt="" width="640" height="480" loading="lazy" decoding="async">
                        <div class="welcome-memory-logo"><img src="/img/logo.svg" alt="" width="42" height="42"></div>
                    </div>
                    <h2>Every conversation<br><em>holds a little story.</em></h2>
                    <p>Bring your WhatsApp chat into Kotha. Rediscover the messages, create your Wrapped and explore AI replies inspired by your chat.</p>
                    <button id="empty-upload-btn" type="button" class="welcome-primary">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>
                        <span>Import my chat</span><span aria-hidden="true">→</span>
                    </button>
                    <div class="welcome-actions">
                        <button id="empty-demo-btn" type="button">Try a sample</button>
                        <button id="empty-dm-btn" type="button">Message a friend</button>
                    </div>
                    <p class="welcome-pillars">Search history · Chat Wrapped · AI conversations</p>
                    <details class="welcome-guide">
                        <summary>How do I export my WhatsApp chat?</summary>
                        <p>Android: open a chat → ⋮ → More → Export chat. iPhone: tap the contact or group name → Export Chat. Choose with or without media, save the TXT or ZIP, then select it here.</p>
                        <a href="/blog/export-whatsapp-chat-android-iphone-2026" target="_blank" rel="noopener">See the illustrated guide</a>
                    </details>
                    ${!isPro ? '<button id="empty-pro-btn" type="button" class="welcome-pro">Explore unlimited imports &amp; replies with Pro →</button>' : ''}
                    <a class="welcome-privacy" href="/privacy" target="_blank" rel="noopener">Privacy &amp; data management</a>
                </div>
            </div>
        `;


        // Wire up mobile sidebar button on empty state
        const emptySidebarBtn = document.getElementById('empty-open-sidebar-btn');
        if (emptySidebarBtn) emptySidebarBtn.addEventListener('click', () => {
            toggleSidebar(true);
        });

        const btn = document.getElementById('empty-upload-btn');
        if (btn) btn.addEventListener('click', () => {
            const openUploadBtn = document.getElementById('open-upload-btn');
            if (openUploadBtn) openUploadBtn.click();
            else if (typeof window.openUploadModal === 'function') window.openUploadModal();
        });
        const demoBtn = document.getElementById('empty-demo-btn');
        if (demoBtn) demoBtn.addEventListener('click', () => {
            if (typeof window.openSampleChat === 'function') window.openSampleChat();
        });
        const dmBtn = document.getElementById('empty-dm-btn');
        if (dmBtn) dmBtn.addEventListener('click', () => {
            const tabDmBtn = document.getElementById('tab-dm-btn');
            if (tabDmBtn) tabDmBtn.click();
            else if (typeof window.kothaShowDmTab === 'function') window.kothaShowDmTab();
            if (isMobile() || window.kothaCompact) {
                toggleSidebar(true);
            }
        });
        const proBtn = document.getElementById('empty-pro-btn');
        if (proBtn) proBtn.addEventListener('click', () => {
            if (typeof openUpgradeModal === 'function') openUpgradeModal();
        });
    }

    function removeEmptyState() {
        const e = document.getElementById('empty-state');
        if (e) e.remove();
        
        if (closeSidebarBtn) {
            closeSidebarBtn.classList.remove('hidden');
            closeSidebarBtn.classList.add('flex');
        }
        
        // Show header, bottom input, and mobile bottom toolbar again
        const header = document.getElementById('chat-header-bar');
        const footer = document.getElementById('bottom-ai-bar');
        const mobileNav = document.getElementById('mobile-bottom-nav');
        if (header) header.style.display = 'flex';
        if (footer) footer.style.display = 'block';
        if (mobileNav) mobileNav.style.display = '';
        
        // Re-enable scroll with inline style (matches how showEmptyState locks it)
        const scrollArea = document.getElementById('chat-scroll-area');
        if (scrollArea) {
            scrollArea.style.overflow = '';
        }

        // Show Quick Actions bottom toolbar (Top, Bottom, Media, Stats, Wrapped, Filter)
        const filterBar = document.getElementById('filter-buttons-container');
        if (filterBar && currentChat !== '__global__') {
            filterBar.classList.remove('hidden');
        }
    }

    window.showEmptyState = showEmptyState;
    window.removeEmptyState = removeEmptyState;

    window.openSampleChat = function() {
        localStorage.setItem('kotha_onboarded', '1');
        const onboardingOverlay = document.getElementById('onboarding-overlay');
        if (onboardingOverlay) onboardingOverlay.remove();

        if (window.installSampleChat) window.installSampleChat();
        const sampleName = window.__SAMPLE_CHAT_DATA__ ? window.__SAMPLE_CHAT_DATA__.name : 'Sample Chat (Sarah & Alex)';
        currentChat = sampleName;
        window.currentChat = sampleName;
        localStorage.setItem("kotha_active_chat", sampleName);

        if (!loadedChats.includes(sampleName)) {
            loadedChats.unshift(sampleName);
        }
        renderChatList(loadedChats, currentChat);
        removeEmptyState();
        loadData(sampleName);
        if (isMobile() || window.kothaCompact) {
            toggleSidebar(false);
        }

        // Add subtle floating demo banner if not already present
        if (!document.getElementById('sample-demo-floating-banner')) {
            const banner = document.createElement('div');
            banner.id = 'sample-demo-floating-banner';
            banner.className = 'w-full text-[12px] font-medium py-1.5 px-3 text-center flex items-center justify-center gap-2.5 border-b relative z-40';
            banner.innerHTML = `
                <span>Sample conversation: <strong class="font-semibold">Sarah &amp; Alex</strong></span>
                <button type="button" data-action="open-upload" onclick="if(typeof window.openUploadModal === 'function') { window.openUploadModal(); } else { document.getElementById('open-upload-btn')?.click(); }" class="font-semibold px-3 py-1 rounded-lg text-[11px] transition cursor-pointer">
                    Upload Your Chat
                </button>
            `;
            const mainPanel = document.getElementById('main-panel');
            if (mainPanel && mainPanel.firstChild) {
                mainPanel.insertBefore(banner, mainPanel.firstChild);
            }
        }
    };

    const chatSelector = document.getElementById('chat-selector');
    if (chatSelector) {
        chatSelector.addEventListener('change', (e) => {
            if (e.target.value) {
                if (currentChat === '__global__') {
                    deactivateGlobalUI();
                }
                currentChat = e.target.value;
                window.currentChat = currentChat; localStorage.setItem("kotha_active_chat", currentChat);
                try {
                    const newUrl = new URL(window.location.href);
                    newUrl.searchParams.set('chat', currentChat);
                    window.history.replaceState({ chat: currentChat }, '', newUrl.toString());
                } catch(err) {}
                removeEmptyState();
                loadData(currentChat);
                if (isMobile() || window.kothaCompact) {
                    toggleSidebar(false);
                }
            }
        });
    }

    // Expose for upload.js & dm.js
    window.kothaSyncChatDetails = () => {
        const participantContainer = document.getElementById('participant-filters-container');
        if (!participantContainer) return;
        const shouldShow = Boolean(
            currentChat &&
            currentChat !== 'kotha_assistant' &&
            currentChat !== '__global__' &&
            allMessages &&
            allMessages.length > 0 &&
            participantContainer.children.length > 0 &&
            !(searchBox && searchBox.value.trim())
        );
        participantContainer.classList.toggle('hidden', !shouldShow);
        participantContainer.style.display = shouldShow ? 'flex' : '';
    };

    // Expose for upload.js to refresh after import (avoid double-opening/focusing on mobile)
    window.refreshChats = async (selectName, opts = {}) => {
        if (selectName) {
            currentChat = selectName;
            window.currentChat = selectName; localStorage.setItem("kotha_active_chat", selectName);
            const prevSkip = window.__kothaSkipNextAutoOpen;
            window.__kothaSkipNextAutoOpen = true;
            try {
                await loadChatsList();
            } finally {
                window.__kothaSkipNextAutoOpen = prevSkip;
            }
            if (currentChat === '__global__' && typeof deactivateGlobalUI === 'function') {
                deactivateGlobalUI();
            }
            const selector = document.getElementById('chat-selector');
            if (selector) selector.value = selectName;
            renderChatList(loadedChats, selectName);

            if (opts && opts.listOnly) {
                removeEmptyState();
                return;
            }

            if (searchBox && searchBox.value) {
                searchBox.value = '';
                if (searchClearBtn) searchClearBtn.classList.add('hidden');
                if (searchResultsContainer) searchResultsContainer.classList.add('hidden');
                if (resultsList) resultsList.innerHTML = '';
                document.getElementById('global-space-section')?.classList.remove('hidden');
                document.getElementById('chats-list-section')?.classList.remove('hidden');
            }
            const tabChatsBtn = document.getElementById('tab-chats-btn');
            if (tabChatsBtn) tabChatsBtn.click();
            const dmChatArea = document.getElementById('dm-chat-area');
            if (dmChatArea) dmChatArea.style.display = 'none';
            const dmEmpty = document.getElementById('dm-empty-state');
            if (dmEmpty) dmEmpty.classList.add('hidden');

            removeEmptyState();
            toggleSidebar(false);
            await loadData(selectName);

            if (window.innerWidth >= 768) {
                setTimeout(() => {
                    const inp = document.getElementById('bottom-ai-input');
                    if (inp) inp.focus({ preventScroll: true });
                }, 100);
            }
        } else {
            await loadChatsList();
        }
    };

    // Inline Filters toggle under search bar
    const filtersToggle = document.getElementById('btn-filters-toggle');
    const filtersToggle2 = document.getElementById('btn-filters-toggle-2');
    const filtersContainer = document.getElementById('smart-filters-container');
    const closeFiltersBtn = document.getElementById('close-filters-btn');
    if (filtersContainer) {
        function openFilters() {
            filtersContainer.classList.remove('hidden');
            if (filtersToggle) filtersToggle.classList.add('text-amber-600', 'bg-amber-50', 'dark:bg-amber-900/30');
            if (filtersToggle2) filtersToggle2.classList.add('text-amber-600', 'bg-amber-50', 'dark:bg-amber-900/30');
            // Scroll sidebar list to top so filters are in full view
            const sidebarChatsTab = document.getElementById('sidebar-chats-tab');
            if (sidebarChatsTab) sidebarChatsTab.scrollTop = 0;
        }
        function closeFilters() {
            filtersContainer.classList.add('hidden');
            if (filtersToggle) filtersToggle.classList.remove('text-amber-600', 'bg-amber-50', 'dark:bg-amber-900/30');
            if (filtersToggle2) filtersToggle2.classList.remove('text-amber-600', 'bg-amber-50', 'dark:bg-amber-900/30');
            if (typeof window.closeMobileFilterModal === 'function') {
                window.closeMobileFilterModal();
            }
        }
        const toggleFilters = (e) => {
            e.stopPropagation();
            if (filtersContainer.classList.contains('hidden')) { openFilters(); } else { closeFilters(); }
        };
        if (filtersToggle) filtersToggle.addEventListener('click', toggleFilters);
        if (filtersToggle2) filtersToggle2.addEventListener('click', toggleFilters);
        if (closeFiltersBtn) closeFiltersBtn.addEventListener('click', closeFilters);
    }


    // Expose for ai-panel.js — keep window.currentChat in sync
    window.scrollToMessageId = (id) => {
        if (typeof window.jumpToMsg === 'function') {
            window.jumpToMsg(id);
        }
    };

    // ── Onboarding Flow (first-time users) ──
    // ── Global Chat Room Logic ──
    let globalEventSource = null;
    const globalToggle = document.getElementById('global-toggle-btn');
    const globalWrapper = document.getElementById('global-chat-wrapper');
    if (globalToggle && globalWrapper) {
        const setGlobalExpanded = expanded => {
            globalToggle.setAttribute('aria-expanded', String(expanded));
            globalWrapper.hidden = !expanded;
            globalWrapper.classList.toggle('hidden', !expanded);
        };
        let expanded = false;
        try { expanded = localStorage.getItem('kotha_global_expanded') === '1'; } catch (_) {}
        setGlobalExpanded(expanded);
        globalToggle.addEventListener('click', () => {
            const next = globalToggle.getAttribute('aria-expanded') !== 'true';
            setGlobalExpanded(next);
            try { localStorage.setItem('kotha_global_expanded', next ? '1' : '0'); } catch (_) {}
        });
    }
    const globalChatItem = document.getElementById('global-chat-item');
    const globalOnlineUsersList = document.getElementById('global-online-users-list');
    const globalActiveIndicator = document.getElementById('global-active-indicator');
    const globalOnlineCount = document.getElementById('global-online-count');
    const askAiBtn = document.getElementById('ask-ai-btn');
    const bottomAiInput = document.getElementById('bottom-ai-input');
    const clearGlobalChatBtn = document.getElementById('clear-global-chat-btn');

    // Poll online count independently of SSE so the sidebar updates globally
    let isPollingStopped = false;
    async function pollGlobalOnlineCount() {
        if (isPollingStopped || document.hidden || currentChat === '__global__') return;
        try {
            const r = await fetch('/api/global-chat/online-count');
            if (r.status === 401 || r.status === 403) {
                isPollingStopped = true; // Stop spamming if user is a guest/unauthorized
                if (globalOnlineCount) {
                    globalOnlineCount.innerHTML = '<span class="text-indigo-500 dark:text-indigo-400 font-semibold flex items-center gap-1">🔒 Sign in to join</span>';
                }
                return;
            }
            if (!r.ok) return;
            const data = await r.json();
            if (globalOnlineCount) {
                if (window.__IS_GUEST__) {
                    globalOnlineCount.innerHTML = '<span class="text-indigo-500 dark:text-indigo-400 font-semibold flex items-center gap-1">🔒 Sign in to join</span>';
                } else {
                    globalOnlineCount.textContent = `${data.count} user${data.count === 1 ? '' : 's'} online`;
                }
            }
        } catch (err) {}
    }
    setInterval(pollGlobalOnlineCount, 15000); // Reduced frequency for efficiency
    setTimeout(pollGlobalOnlineCount, 1000); // Initial fetch

    // Reply and Reaction State variables
    window.replyingTo = null;
    let activePicker = null;

    const replyPreview = document.getElementById('reply-preview-container');
    const replySender = document.getElementById('reply-preview-sender');
    const replyText = document.getElementById('reply-preview-text');
    const replyClose = document.getElementById('reply-preview-close');
    const inputWrap = document.getElementById('ai-input-wrap');

    function setupReply(msgId, sender, text) {
        window.replyingTo = { msgId, sender, text };
        if (replySender) replySender.textContent = sender;
        if (replyText) replyText.textContent = text;
        if (replyPreview) replyPreview.classList.remove('hidden');
        if (inputWrap) {
            inputWrap.classList.remove('rounded-2xl');
            inputWrap.classList.add('rounded-b-2xl', 'rounded-t-none', 'border-t', 'border-gray-100', 'dark:border-gray-800');
        }
        if (bottomAiInput) bottomAiInput.focus({ preventScroll: true });
    }

    window.clearReplyPreview = function () {
        window.replyingTo = null;
        if (replyPreview) replyPreview.classList.add('hidden');
        if (inputWrap) {
            inputWrap.classList.add('rounded-2xl');
            inputWrap.classList.remove('rounded-b-2xl', 'rounded-t-none', 'border-t', 'border-gray-100', 'dark:border-gray-800');
        }
    };

    if (replyClose) {
        replyClose.addEventListener('click', window.clearReplyPreview);
    }

    function showReactionPicker(btn, msgId) {
        if (activePicker) activePicker.remove();

        const picker = document.createElement('div');
        picker.className = 'reaction-picker absolute bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-full px-2.5 py-1.5 flex items-center gap-1 z-50 shadow-lg';

        const emojis = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
        emojis.forEach(emoji => {
            const emojiBtn = document.createElement('button');
            emojiBtn.className = 'reaction-emoji-btn text-[17px] hover:scale-125 transition duration-150 p-1 cursor-pointer';
            emojiBtn.textContent = emoji;
            emojiBtn.addEventListener('click', () => {
                sendReaction(msgId, emoji);
                picker.remove();
            });
            picker.appendChild(emojiBtn);
        });

        document.body.appendChild(picker);
        const rect = btn.getBoundingClientRect();
        picker.style.position = 'fixed';
        const pickerW = Math.min(250, picker.offsetWidth || 236);
        const clampedLeft = Math.max(8, Math.min(rect.left - 70, window.innerWidth - pickerW - 8));
        const clampedTop = Math.max(8, Math.min(rect.top - 48, window.innerHeight - 56));
        picker.style.left = `${clampedLeft}px`;
        picker.style.top = `${clampedTop}px`;

        activePicker = picker;

        setTimeout(() => {
            document.addEventListener('click', (e) => {
                if (picker.parentNode && !picker.contains(e.target) && e.target !== btn) {
                    picker.remove();
                }
            }, { once: true });
        }, 10);
    }

    async function sendReaction(messageId, emoji) {
        try {
            await fetch('/api/global-chat/react', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ messageId, emoji })
            });
        } catch (err) {
            console.error('Failed to send reaction:', err);
        }
    }

    function updateMessageReactionsInDOM(messageId, reactions) {
        const msgEl = document.getElementById(`global-msg-${messageId}`);
        if (!msgEl) return;

        const bubbleEl = msgEl.querySelector('.glass-chat-me, .glass-chat-them');
        if (!bubbleEl) return;

        let badge = bubbleEl.querySelector('.msg-reactions-badge');
        if (!reactions || Object.keys(reactions).length === 0) {
            if (badge) badge.remove();
            return;
        }

        if (!badge) {
            badge = document.createElement('div');
            const isMe = bubbleEl.classList.contains('glass-chat-me');
            badge.className = `msg-reactions-badge absolute -bottom-2.5 ${isMe ? 'right-2' : 'left-2'} bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-full px-1.5 py-0.5 shadow-sm text-[10px] flex items-center gap-1 select-none z-10`;
            bubbleEl.appendChild(badge);
        }

        let inner = '';
        for (const [emoji, count] of Object.entries(reactions)) {
            inner += `<span>${emoji}<span class="text-[8px] font-bold text-gray-400 ml-0.5">${count}</span></span>`;
        }
        badge.innerHTML = inner;
    }

    function renderSystemMessage(text) {
        chatContainer.insertAdjacentHTML('beforeend', `
            <div class="flex justify-center my-3 w-full animate-message">
                <span class="bg-gray-200/50 dark:bg-white/5 text-gray-500 dark:text-gray-400 text-[11px] px-3.5 py-1 font-semibold rounded-full border border-gray-300/30 dark:border-white/5 shadow-sm">${escapeHTML(text)}</span>
            </div>
        `);
        scrollArea.scrollTop = scrollArea.scrollHeight;
    }

    function updateTypingStatus(typers) {
        const otherTypers = typers.filter(name => name !== window.myGlobalAnonName);
        const statusEl = document.querySelector('#chat-header-name + div p');
        if (!statusEl) return;

        if (otherTypers.length === 0) {
            const countText = globalOnlineCount ? globalOnlineCount.textContent : '0 users online';
            statusEl.innerHTML = `<span class="flex items-center gap-1.5"><span class="online-pulse"></span> ${countText}</span>`;
        } else {
            let text = '';
            if (otherTypers.length === 1) {
                text = `${otherTypers[0]} is typing...`;
            } else if (otherTypers.length === 2) {
                text = `${otherTypers[0]} and ${otherTypers[1]} are typing...`;
            } else {
                text = 'Several people are typing...';
            }
            statusEl.innerHTML = `<span class="text-emerald-500 font-semibold italic animate-pulse">${escapeHTML(text)}</span>`;
        }
    }

    let typingTimeout = null;
    let isCurrentlyTyping = false;

    if (bottomAiInput) {
        bottomAiInput.addEventListener('input', () => {
            if (currentChat === '__global__') {
                if (!isCurrentlyTyping) {
                    isCurrentlyTyping = true;
                    sendGlobalTypingState(true);
                }
                clearTimeout(typingTimeout);
                typingTimeout = setTimeout(() => {
                    isCurrentlyTyping = false;
                    sendGlobalTypingState(false);
                }, 2000);
            }
        });
    }

    async function sendGlobalTypingState(isTyping) {
        try {
            await fetch('/api/global-chat/typing', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ isTyping })
            });
        } catch { }
    }

    // Event delegation for message actions (Reply, React, Delete)
    chatContainer.addEventListener('click', (e) => {
        const replyBtn = e.target.closest('.reply-btn');
        if (replyBtn) {
            const msgId = replyBtn.dataset.msgId;
            const sender = replyBtn.dataset.sender;
            const text = replyBtn.dataset.text;
            setupReply(msgId, sender, text);
            return;
        }

        const reactTrigger = e.target.closest('.react-trigger-btn');
        if (reactTrigger) {
            const msgId = reactTrigger.dataset.msgId;
            showReactionPicker(reactTrigger, msgId);
            return;
        }

        const delBtn = e.target.closest('.delete-msg-btn');
        if (delBtn) {
            const msgId = delBtn.dataset.msgId;
            if (!confirm('Delete this message for everyone in Global Chat?')) return;
            fetch(`/api/global-chat/messages/${msgId}`, { method: 'DELETE' })
                .then(r => r.json())
                .then(d => { if (!d.ok) alert(d.error || 'Failed to delete'); })
                .catch(err => console.error('[Delete Msg Error]', err));
            return;
        }
    });

    async function promptChangeGlobalAlias() {
        const currentName = window.myGlobalAnonName || '';
        const newAlias = prompt(`Set your Global Chat Handle / Nickname:\n(Only visible in Global Chat. Leave empty to use random animal name)`, currentName);
        if (newAlias === null) return;

        try {
            const r = await fetch('/api/global-chat/alias', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ alias: newAlias.trim() })
            });
            const d = await r.json();
            if (d.ok) {
                window.myGlobalAnonName = d.name;
                const aliasLabel = document.querySelector('#change-global-alias-btn span');
                if (aliasLabel) aliasLabel.textContent = `Alias: ${d.name}`;
            } else {
                alert(d.error || 'Failed to update alias');
            }
        } catch(err) {
            console.error('[promptChangeGlobalAlias]', err);
            alert('Error updating alias');
        }
    }

    function connectGlobalChat() {
        const isGuest = window.__IS_GUEST__ === true || !window.__USER__ || (window.__USER__ && window.__USER__.plan === 'guest');
        if (isGuest) {
            if (typeof window.openAuthModal === 'function') {
                window.openAuthModal('Sign in with Google to join the Global Community Chat room!');
            }
            return;
        }

        if (globalEventSource) return;

        chatContainer.innerHTML = `
            <div class="flex justify-center my-6 animate-pulse">
                <span class="bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs px-4 py-2 font-bold rounded-full shadow-sm border border-indigo-100 dark:border-indigo-900/40">Connecting to Global Chat...</span>
            </div>
        `;

        globalEventSource = new EventSource('/api/global-chat/stream');

        globalEventSource.addEventListener('init', (e) => {
            try {
                const data = JSON.parse(e.data);
                window.myGlobalAnonName = data.name;
                if (currentChat === '__global__' && headerName) {
                    headerName.innerHTML = `
                        <div class="flex items-center gap-2">
                            <span>Global Chat Room</span>
                            <button id="change-global-alias-btn" title="Set your custom anonymous handle" class="text-xs px-2 py-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200 transition flex items-center gap-1 font-medium">
                                <span>Alias: ${escapeHTML(data.name)}</span>
                                <span class="text-[10px]">✏️</span>
                            </button>
                        </div>
                    `;
                    document.getElementById('change-global-alias-btn')?.addEventListener('click', promptChangeGlobalAlias);
                }
            } catch (err) { }
        });

        globalEventSource.addEventListener('history', (e) => {
            try {
                const msgs = JSON.parse(e.data);
                chatContainer.innerHTML = '';
                let lastDate = '';
                msgs.forEach(msg => {
                    if (msg.date !== lastDate) {
                        chatContainer.insertAdjacentHTML('beforeend', `
                            <div class="flex justify-center mb-6 w-full date-separator">
                                <span class="bg-[#E1F2FB] dark:bg-[#182229] text-[#54656f] dark:text-[#8696a0] text-[12.5px] px-3 py-1 rounded-lg shadow-sm font-medium">${formatChatDate(msg.date)}</span>
                            </div>
                        `);
                        lastDate = msg.date;
                    }
                    const bubble = renderGlobalMessage(msg);
                    chatContainer.insertAdjacentHTML('beforeend', bubble);
                });
                scrollArea.scrollTop = scrollArea.scrollHeight;
            } catch (err) {
                console.error('Failed to parse global chat history:', err);
            }
        });

        globalEventSource.addEventListener('message', (e) => {
            try {
                const msg = JSON.parse(e.data);
                const bubble = renderGlobalMessage(msg);
                chatContainer.insertAdjacentHTML('beforeend', bubble);
                scrollArea.scrollTop = scrollArea.scrollHeight;
            } catch (err) {
                console.error('Failed to parse incoming global message:', err);
            }
        });

        globalEventSource.addEventListener('clear', (e) => {
            chatContainer.innerHTML = '';
        });

        globalEventSource.addEventListener('online-list', (e) => {
            try {
                const users = JSON.parse(e.data);
                updateOnlineUsersList(users);
                if (currentChat === '__global__') {
                    const statusEl = document.querySelector('#chat-header-name + div p');
                    if (statusEl) {
                        statusEl.innerHTML = `<span class="flex items-center gap-1.5"><span class="online-pulse"></span> ${users.length} user${users.length === 1 ? '' : 's'} online</span>`;
                    }
                }
            } catch (err) {
                console.error('Failed to parse online users list:', err);
            }
        });

        globalEventSource.addEventListener('typing-list', (e) => {
            try {
                const typers = JSON.parse(e.data);
                updateTypingStatus(typers);
            } catch (err) { }
        });

        globalEventSource.addEventListener('system', (e) => {
            try {
                const sys = JSON.parse(e.data);
                renderSystemMessage(sys.text);
            } catch (err) { }
        });

        globalEventSource.addEventListener('reaction', (e) => {
            try {
                const data = JSON.parse(e.data);
                updateMessageReactionsInDOM(data.messageId, data.reactions);
            } catch (err) { }
        });

        globalEventSource.addEventListener('delete-message', (e) => {
            try {
                const data = JSON.parse(e.data);
                const msgEl = document.getElementById(`global-msg-${data.messageId}`);
                if (msgEl) {
                    msgEl.style.transition = 'all 0.2s ease-out';
                    msgEl.style.opacity = '0';
                    msgEl.style.transform = 'scale(0.95)';
                    setTimeout(() => msgEl.remove(), 200);
                }
            } catch (err) { }
        });

        globalEventSource.onerror = (err) => {
            console.error('Global EventSource error:', err);
        };

        if (globalActiveIndicator) globalActiveIndicator.classList.remove('hidden');
    }

    function disconnectGlobalChat() {
        if (globalEventSource) {
            globalEventSource.close();
            globalEventSource = null;
        }
        if (globalActiveIndicator) globalActiveIndicator.classList.add('hidden');
        window.clearReplyPreview();
    }

    function updateOnlineUsersList(users) {
        if (globalOnlineCount) {
            globalOnlineCount.textContent = `${users.length} user${users.length === 1 ? '' : 's'} online`;
        }
        if (!globalOnlineUsersList) return;
        globalOnlineUsersList.innerHTML = '';
        users.forEach(u => {
            const item = document.createElement('div');
            item.className = 'flex items-center gap-2 py-0.5';
            const displayName = u.name || 'Anonymous User';

            let avatarHtml = `<div class="w-4 h-4 rounded-full bg-indigo-500 text-white font-bold flex items-center justify-center text-[8px] shrink-0">${escapeHTML(firstUnicodeChar(displayName))}</div>`;

            item.innerHTML = `
                ${avatarHtml}
                <span class="truncate font-semibold text-gray-700 dark:text-gray-300 flex-1">${escapeHTML(displayName)}</span>
                <div class="w-1.5 h-1.5 rounded-full bg-green-500"></div>
            `;
            globalOnlineUsersList.appendChild(item);
        });
    }

    function renderGlobalMessage(msg) {
        const isMe = window.__USER__ && msg.userId === window.__USER__.id;
        const msgClass = isMe ? 'glass-chat-me ml-auto rounded-2xl rounded-tr-sm' : 'glass-chat-them mr-auto rounded-2xl rounded-tl-sm';
        const nameHtml = (!isMe && msg.sender) ? `<p class="sender-name text-[11px] font-bold mb-1 tracking-wide" style="color: ${getStringColor(msg.sender)}">${escapeHTML(msg.sender)}</p>` : '';

        let replyBlockHtml = '';
        if (msg.replyTo) {
            replyBlockHtml = `
                <div class="reply-block border-l-4 border-emerald-600 bg-black/5 dark:bg-white/5 px-2 py-1 rounded-md mb-1.5 text-xs select-none">
                    <p class="font-bold text-emerald-700 dark:text-emerald-400">${escapeHTML(msg.replyTo.sender)}</p>
                    <p class="text-gray-500 dark:text-gray-300 truncate">${escapeHTML(msg.replyTo.text)}</p>
                </div>
            `;
        }

        const contentHtml = `<p style="color:var(--msg-text)" class="text-[14px] leading-normal font-medium whitespace-pre-wrap break-words">${escapeHTML(msg.text)}</p>`;
        const timeVar = isMe ? '--msg-time-me' : '--msg-time-them';

        // Actions: reply, react & delete (for own messages)
        const actionsHtml = `
            <div class="msg-actions absolute top-1/2 -translate-y-1/2 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150 flex items-center gap-1 z-30 ${isMe ? 'right-full mr-2 flex-row-reverse' : 'left-full ml-2'}">
                <button class="msg-action-btn reply-btn w-6 h-6 rounded-full bg-white dark:bg-gray-800 shadow-sm border border-gray-100 dark:border-gray-700 flex items-center justify-center text-gray-500 hover:text-emerald-600 transition" title="Reply" data-msg-id="${msg.id}" data-sender="${escapeHTML(msg.sender)}" data-text="${escapeHTML(msg.text)}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
                </button>
                <button class="msg-action-btn react-trigger-btn w-6 h-6 rounded-full bg-white dark:bg-gray-800 shadow-sm border border-gray-100 dark:border-gray-700 flex items-center justify-center text-gray-500 hover:text-amber-500 transition" title="React" data-msg-id="${msg.id}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>
                </button>
                ${isMe || (window.__USER__ && (window.__USER__.is_admin === 1 || window.__USER__.is_admin === true)) ? `
                <button class="msg-action-btn delete-msg-btn w-6 h-6 rounded-full bg-white dark:bg-gray-800 shadow-sm border border-gray-100 dark:border-gray-700 flex items-center justify-center text-gray-500 hover:text-red-600 transition" title="Delete for everyone" data-msg-id="${msg.id}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>` : ''}
            </div>
        `;

        let reactionsHtml = '';
        if (msg.reactions && Object.keys(msg.reactions).length > 0) {
            reactionsHtml = `<div class="msg-reactions-badge absolute -bottom-2.5 ${isMe ? 'right-2' : 'left-2'} bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-full px-1.5 py-0.5 shadow-sm text-[10px] flex items-center gap-1 select-none z-10">`;
            for (const [emoji, count] of Object.entries(msg.reactions)) {
                reactionsHtml += `<span>${emoji}<span class="text-[8px] font-bold text-gray-400 ml-0.5">${count}</span></span>`;
            }
            reactionsHtml += `</div>`;
        }

        const ticksHtml = isMe ? `
            <svg class="w-3.5 h-3.5 ml-1 text-blue-500 inline-block align-middle" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 12l5.25 5 10.75-11" />
                <path d="M8 12l5.25 5 6.75-7" stroke-width="2.5" />
            </svg>
        ` : '';

        return `
            <div class="flex flex-col mb-3.5 w-full animate-message relative group" id="global-msg-${msg.id}">
                <div class="max-w-[60%] relative px-3 py-1.5 md:px-3.5 md:py-2 ${msgClass} flex flex-col gap-0.5">
                    ${replyBlockHtml}
                    ${nameHtml}
                    ${contentHtml}
                    <div style="color:var(${timeVar})" class="text-[9px] flex items-center justify-end font-semibold mt-1 ml-auto select-none pt-0.5">
                        ${msg.time}
                        ${ticksHtml}
                    </div>
                    ${reactionsHtml}
                </div>
                ${actionsHtml}
            </div>
        `;
    }

    function escapeHTML(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[c]));
    }

    function deactivateGlobalUI() {
        disconnectGlobalChat();
        if (globalChatItem) {
            globalChatItem.classList.remove('bg-zinc-100', 'dark:bg-zinc-800', 'border-zinc-200', 'shadow-sm');
            globalChatItem.classList.add('hover:bg-gray-100', 'border-transparent');
        }
        if (globalOnlineUsersList) globalOnlineUsersList.classList.add('hidden');
        if (askAiBtn) askAiBtn.classList.remove('hidden');
        if (clearGlobalChatBtn) clearGlobalChatBtn.classList.add('hidden');
        if (bottomAiInput) {
            animatePlaceholder(bottomAiInput, `Message ${otherPersonName}…`);
        }
        // Restore header to current chat's contact name
        if (headerName && otherPersonName) headerName.innerText = otherPersonName;
        const statusEl = document.querySelector('#chat-header-name + div p');
        if (statusEl) statusEl.innerText = 'online';

        // Show filters and search since they apply to private chats
        const filterBar = document.getElementById('filter-buttons-container');
        if (filterBar) filterBar.classList.remove('hidden');
        const searchBar = document.querySelector('.px-4.pt-3.pb-2.shrink-0.flex.gap-2.relative');
        if (searchBar) searchBar.classList.remove('hidden');
        const searchResults = document.getElementById('search-results');
        if (searchResults) searchResults.classList.remove('hidden');
        const smartFilters = document.getElementById('smart-filters-container');
        if (smartFilters) smartFilters.classList.add('hidden'); // remains hidden unless toggled
    }

    if (globalChatItem) {
        globalChatItem.addEventListener('click', (e) => {
            const isGuest = window.__IS_GUEST__ === true || !window.__USER__ || (window.__USER__ && window.__USER__.plan === 'guest');
            if (isGuest) {
                if (e) {
                    e.preventDefault();
                    e.stopPropagation();
                }
                if (typeof window.openAuthModal === 'function') {
                    window.openAuthModal('Sign in with Google to join the Global Community Chat room!');
                }
                return;
            }

            if (currentChat === '__global__') {
                if (isMobile() || window.kothaCompact) toggleSidebar(false);
                return;
            }

            disconnectGlobalChat();

            currentChat = '__global__';
            window.currentChat = '__global__'; localStorage.setItem("kotha_active_chat", '__global__');

            globalChatItem.classList.add('bg-zinc-100', 'dark:bg-zinc-800', 'border-zinc-200', 'shadow-sm');
            globalChatItem.classList.remove('hover:bg-gray-100', 'border-transparent');
            if (globalOnlineUsersList) globalOnlineUsersList.classList.remove('hidden');

            renderChatList(loadedChats, '');

            if (askAiBtn) askAiBtn.classList.add('hidden');
            if (window.__USER__ && (window.__USER__.is_admin === 1 || window.__USER__.is_admin === true)) {
                if (clearGlobalChatBtn) clearGlobalChatBtn.classList.remove('hidden');
            }
            if (headerName) {
                const myAlias = window.myGlobalAnonName || '';
                headerName.innerHTML = `
                    <div class="flex items-center gap-2">
                        <span>Global Chat Room</span>
                        <button id="change-global-alias-btn" title="Set your custom anonymous handle" class="text-xs px-2 py-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200 transition flex items-center gap-1 font-medium">
                            <span>Alias: ${escapeHTML(myAlias || 'Set Alias')}</span>
                            <span class="text-[10px]">✏️</span>
                        </button>
                    </div>
                `;
                document.getElementById('change-global-alias-btn')?.addEventListener('click', promptChangeGlobalAlias);
            }
            if (sidebarTitle) sidebarTitle.innerText = 'Global Chat';
            const statusEl = document.querySelector('#chat-header-name + div p');
            if (statusEl) statusEl.innerText = 'Connecting...';

            if (bottomAiInput) {
                animatePlaceholder(bottomAiInput, 'Send a message to everyone…');
            }

            const aiChatContainer = document.getElementById('ai-chat-container');
            if (aiChatContainer) aiChatContainer.innerHTML = '';

            // Hide filters and search since they don't apply to global chat
            const filterBar = document.getElementById('filter-buttons-container');
            if (filterBar) filterBar.classList.add('hidden');
            const searchBar = document.querySelector('.px-4.pt-3.pb-2.shrink-0.flex.gap-2.relative');
            if (searchBar) searchBar.classList.add('hidden');
            const searchResults = document.getElementById('search-results');
            if (searchResults) searchResults.classList.add('hidden');
            const smartFilters = document.getElementById('smart-filters-container');
            if (smartFilters) smartFilters.classList.add('hidden');

            document.querySelectorAll('[data-open-memories]').forEach(b=>b.hidden=true);
            // Reset displayed messages so scroll/other filters don't operate on old data
            displayedMessages = [];
            allMessages = [];
            renderStart = 0;
            renderEnd = 0;

            removeEmptyState();

            connectGlobalChat();
            toggleSidebar(false);
        });
    }

    if (clearGlobalChatBtn) {
        clearGlobalChatBtn.addEventListener('click', async () => {
            if (!confirm('Are you sure you want to clear the entire global chat history? This cannot be undone.')) return;
            try {
                const resp = await fetch('/api/global-chat/clear', { method: 'DELETE' });
                if (!resp.ok) {
                    const err = await resp.json();
                    alert('Failed to clear global chat: ' + (err.error || resp.statusText));
                } else {
                    window.kothaToast('Global chat cleared');
                }
            } catch (err) {
                alert('Network error: ' + err.message);
            }
        });
    }

    // Initialize application by fetching the list of available chats
    loadChatsList();
    // The empty state already gives import instructions. Avoid stacking a
    // second welcome overlay on top of a shared file, checkout or sample chat.

    // Quick Action Listeners
    const scrollToTopAction = () => {
        if (!currentChat || currentChat === '__global__' || !allMessages.length) {
            if (window.kothaToast) window.kothaToast('Open a chat first');
            return;
        }
        if (!displayedMessages || !displayedMessages.length) {
            if (typeof window.clearChatFilters === 'function') window.clearChatFilters();
            else displayedMessages = allMessages;
        }
        renderChats(0, Math.min(CHUNK_SIZE, displayedMessages.length), 'reset');
        setTimeout(() => { if (scrollArea) scrollArea.scrollTop = 0; }, 10);
        toggleSidebar(false);
    };
    if (btnTop) btnTop.addEventListener('click', scrollToTopAction);
    if (btnTop2) btnTop2.addEventListener('click', scrollToTopAction);

    const snapChatToBottom = () => {
        if (!scrollArea) return;
        scrollArea.scrollTop = scrollArea.scrollHeight;
        const aiEl = document.getElementById('ai-chat-container');
        const targetEl = (aiEl && aiEl.lastElementChild) || (chatContainer && chatContainer.lastElementChild);
        if (targetEl) {
            const delta = targetEl.getBoundingClientRect().bottom - scrollArea.getBoundingClientRect().bottom + 14;
            if (delta > 0) scrollArea.scrollTop += delta;
        }
    };

    const scrollToBottomAction = () => {
        if (!currentChat || currentChat === '__global__' || !allMessages.length) {
            if (window.kothaToast) window.kothaToast('Open a chat first');
            return;
        }
        if (!displayedMessages || !displayedMessages.length) {
            if (typeof window.clearChatFilters === 'function') window.clearChatFilters();
            else displayedMessages = allMessages;
        }
        const end = displayedMessages.length;
        renderChats(Math.max(0, end - CHUNK_SIZE), end, 'reset');
        snapChatToBottom();
        requestAnimationFrame(snapChatToBottom);
        setTimeout(snapChatToBottom, 60);
        setTimeout(snapChatToBottom, 160);
        toggleSidebar(false);
    };
    if (btnBottom) btnBottom.addEventListener('click', scrollToBottomAction);
    if (btnBottom2) btnBottom2.addEventListener('click', scrollToBottomAction);

    const openMediaGallery = () => {
        if (!currentChat || currentChat === '__global__' || !allMessages.length) {
            if (window.kothaToast) window.kothaToast('Open a chat first');
            return;
        }
        if (typeof window.setChatFilter === 'function') {
            window.setChatFilter(currentFilterType === 'media' ? 'all' : 'media');
        }
        toggleSidebar(false);
    };
    if (btnMedia) btnMedia.addEventListener('click', openMediaGallery);
    if (btnMedia2) btnMedia2.addEventListener('click', openMediaGallery);

    const closeAnModal = () => {
        analyticsModal.classList.remove('opacity-100');
        analyticsModal.classList.add('opacity-0');
        setTimeout(() => analyticsModal.classList.add('hidden'), 300);
    };

    closeAnalytics.addEventListener('click', closeAnModal);
    analyticsModal.addEventListener('click', (e) => {
        if (e.target === analyticsModal) closeAnModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (analyticsModal && !analyticsModal.classList.contains('hidden')) closeAnModal();
            const fm = document.getElementById('mobile-filter-modal');
            if (fm && !fm.classList.contains('hidden') && typeof window.closeMobileFilterModal === 'function') {
                window.closeMobileFilterModal();
            }
        }
    });

    const openAnalyticsModal = () => {
        if (!allMessages || allMessages.length === 0) {
            if (window.kothaToast) window.kothaToast('Open a chat first to view analytics');
            return;
        }
        const totalMsgs = allMessages.filter(m => m.type !== 'system').length;
        const totalMedia = allMessages.filter(m => isMediaMessage(m)).length;
        const totalLinks = allMessages.filter(m => isLinkMessage(m)).length;
        const firstDate = allMessages.find(m => m.date)?.date || '-';

        document.getElementById('stat-chat-title').innerText = `Chat with ${otherPersonName}`;
        document.getElementById('stat-total-msgs').innerText = totalMsgs.toLocaleString();
        document.getElementById('stat-total-media').innerText = totalMedia.toLocaleString();
        document.getElementById('stat-total-links').innerText = totalLinks.toLocaleString();
        document.getElementById('stat-first-date').innerText = firstDate;

        // Clean sender filter — rejects URLs, links, or system message artifacts
        const isCleanSender = (name) => {
            if (!name || typeof name !== 'string') return false;
            const s = name.trim();
            if (s.length < 2) return false;
            if (/^https?:\/\//i.test(s) || /^www\./i.test(s) || /https?:\/\//i.test(s) || /\.(com|org|net|me|in|io|co|app)\b/i.test(s)) return false;
            if (/(end-to-end|security code|changed the subject|changed this group|left the group|joined using|added you|removed you|<media omitted>|omitted|deleted this message)/i.test(s)) return false;
            return true;
        };

        const senderCounts = {};
        allMessages.forEach(msg => {
            if (msg.sender && msg.type !== 'system' && isCleanSender(msg.sender)) {
                senderCounts[msg.sender] = (senderCounts[msg.sender] || 0) + 1;
            }
        });

        // Fallback if no sender parsed cleanly
        if (Object.keys(senderCounts).length === 0) {
            senderCounts[otherPersonName || 'You'] = totalMsgs;
        }

        let contributorsHtml = '';
        const sortedContributors = Object.entries(senderCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
        const maxTotal = Math.max(1, totalMsgs);
        sortedContributors.forEach(([sName, count], idx) => {
            const pct = Math.round((count / maxTotal) * 100);
            const warmColors = [
                'text-[#34d399] bg-[#34d399]/15',
                'text-[#94a3b8] bg-[#94a3b8]/15',
                'text-[#e2e8f0] bg-[#e2e8f0]/15',
                'text-[#6ee7b7] bg-[#6ee7b7]/15'
            ];
            const barStyles = [
                'background:#34d399',
                'background:#94a3b8',
                'background:#e2e8f0',
                'background:#6ee7b7'
            ];
            const cClass = warmColors[idx] || warmColors[3];
            const bStyle = barStyles[idx] || barStyles[3];

            contributorsHtml += `
                <div>
                    <div class="flex justify-between items-center text-xs mb-1">
                        <span class="font-bold text-white/90 truncate max-w-[180px]">${escapeHTML(sName)}</span>
                        <span class="font-extrabold ${cClass} px-2 py-0.5 rounded text-[10px]">${count.toLocaleString()} (${pct}%)</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div class="h-full rounded-full" style="width: ${pct}%; ${bStyle}"></div>
                    </div>
                </div>
            `;
        });
        document.getElementById('stat-contributors').innerHTML = contributorsHtml;

        // ── Compute Impressive Chat Stats ──
        // 1. Peak Weekday
        const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const weekdayTallies = [0, 0, 0, 0, 0, 0, 0];
        allMessages.forEach(m => {
            if (!m.date || m.type === 'system') return;
            const pd = parseMsgDate(m.date);
            if (pd) {
                const dObj = new Date(pd.y, pd.mon - 1, pd.day);
                if (!isNaN(dObj.getTime())) {
                    weekdayTallies[dObj.getDay()]++;
                }
            }
        });
        let maxWIdx = -1, maxWCnt = 0;
        weekdayTallies.forEach((cnt, idx) => {
            if (cnt > maxWCnt) { maxWCnt = cnt; maxWIdx = idx; }
        });
        const peakWeekday = maxWIdx === -1 ? '-' : weekdayNames[maxWIdx];

        // 2. Night Owls (11 PM – 5 AM)
        let nightCount = 0;
        allMessages.forEach(m => {
            if (!m.time || m.type === 'system') return;
            const isPM = /pm/i.test(m.time);
            const isAM = /am/i.test(m.time);
            const parts = m.time.replace(/[^0-9:]/g, '').split(':');
            let h = parseInt(parts[0], 10);
            if (isNaN(h)) return;
            if (isPM && h !== 12) h += 12;
            if (isAM && h === 12) h = 0;
            if (h >= 23 || h < 5) nightCount++;
        });

        // 3. Laughs Count
        let laughCount = 0;
        const laughRegex = /[\u{1F602}\u{1F923}\u{1F606}]|haha|hehe|lmao|lol\b|rofl/iu;
        allMessages.forEach(m => {
            if (m.text && m.type !== 'system' && laughRegex.test(m.text)) {
                laughCount++;
            }
        });

        // 4. Top Emojis
        const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu;
        const emojiCounts = {};
        allMessages.forEach(m => {
            if (!m.text || m.type === 'system') return;
            const matches = m.text.match(emojiRegex);
            if (matches) {
                matches.forEach(e => { emojiCounts[e] = (emojiCounts[e] || 0) + 1; });
            }
        });
        const topEmojis = Object.entries(emojiCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4);

        // Populate Impressive Highlight Metrics
        const peakDayEl = document.getElementById('stat-peak-day');
        if (peakDayEl) peakDayEl.innerText = peakWeekday;

        const nightMsgsEl = document.getElementById('stat-night-msgs');
        if (nightMsgsEl) nightMsgsEl.innerText = nightCount.toLocaleString();

        const laughCountEl = document.getElementById('stat-laugh-count');
        if (laughCountEl) laughCountEl.innerText = laughCount.toLocaleString();

        const emojisRow = document.getElementById('stat-emojis-row');
        const emojisContainer = document.getElementById('stat-top-emojis');
        if (emojisRow && emojisContainer) {
            if (topEmojis.length > 0) {
                emojisContainer.innerHTML = topEmojis.map(([e, cnt]) => `
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-xs font-bold" title="${cnt} times">
                        <span>${e}</span>
                        <span class="text-[10px] text-white/60">${cnt}</span>
                    </span>
                `).join('');
                emojisRow.classList.remove('hidden');
            } else {
                emojisRow.classList.add('hidden');
            }
        }

        // Hook up download/copy handlers
        const dlBtn = document.getElementById('stat-download-btn');
        const cpBtn = document.getElementById('stat-copy-btn');

        const showToast = (msg) => {
            if (window.kothaToast) window.kothaToast(msg);
            else console.log(msg);
        };

        const statsPayload = {
            contactName: otherPersonName,
            totalMsgs,
            totalMedia,
            totalLinks,
            firstDate,
            peakDay: peakWeekday,
            nightMsgs: nightCount,
            laughCount: laughCount,
            topEmojis: topEmojis,
            contributors: sortedContributors.map(([sName, count]) => {
                const pct = Math.round((count / maxTotal) * 100);
                return [sName, count, pct];
            })
        };

        if (dlBtn) dlBtn.statsPayload = statsPayload;
        if (cpBtn) cpBtn.statsPayload = statsPayload;

        if (dlBtn && !dlBtn.hasListener) {
            dlBtn.hasListener = true;
            const handleDl = (e) => {
                e.stopPropagation();
                e.preventDefault();
                showToast('Generating stats card...');
                if (window.kothaExportStatsCard) {
                    window.kothaExportStatsCard(dlBtn.statsPayload, 'download');
                } else {
                    showToast('Export module not loaded yet');
                }
            };
            dlBtn.addEventListener('click', handleDl);
            dlBtn.addEventListener('touchend', (e) => {
                e.stopPropagation();
                e.preventDefault();
                handleDl(e);
            }, { passive: false });
        }

        if (cpBtn && !cpBtn.hasListener) {
            cpBtn.hasListener = true;
            const handleCp = (e) => {
                e.stopPropagation();
                e.preventDefault();
                showToast('Copying stats card...');
                if (window.kothaExportStatsCard) {
                    window.kothaExportStatsCard(cpBtn.statsPayload, 'copy');
                } else {
                    showToast('Export module not loaded yet');
                }
            };
            cpBtn.addEventListener('click', handleCp);
            cpBtn.addEventListener('touchend', (e) => {
                e.stopPropagation();
                e.preventDefault();
                handleCp(e);
            }, { passive: false });
        }

        toggleSidebar(false);
        analyticsModal.classList.remove('hidden');
        void analyticsModal.offsetWidth;
        analyticsModal.classList.remove('opacity-0');
        analyticsModal.classList.add('opacity-100');
    };
    if (btnAnalytics) btnAnalytics.addEventListener('click', openAnalyticsModal);
    if (btnAnalytics2) btnAnalytics2.addEventListener('click', openAnalyticsModal);

    // Explicit Button-Triggered Search Logic
    const searchResultsContainer = document.getElementById('search-results');

    let _sidebarSearchDebounce = null;
    searchBox.addEventListener('input', (e) => {
        const rawVal = e.target.value;
        if (rawVal.trim().length > 0) {
            searchClearBtn.classList.remove('hidden');
        } else {
            searchClearBtn.classList.add('hidden');
        }
        clearTimeout(_sidebarSearchDebounce);
        _sidebarSearchDebounce = setTimeout(() => {
        const val = rawVal.trim();
        const normVal = normalizeSearchText(val);

        // Live filter chat list matching folder name, display name, contact name and participants
        let matchingChatCount = 0;
        if (loadedChats && loadedChats.length > 0) {
            const filteredChats = loadedChats.filter(c => matchesChatQuery(c, normVal));
            matchingChatCount = filteredChats.length;
            renderChatList(filteredChats, currentChat);
        }

        const globalSpaceSection = document.getElementById('global-space-section');
        const chatsListSection = document.getElementById('chats-list-section');
        const participantContainer = document.getElementById('participant-filters-container');

        if (!normVal) {
            if (searchResultsContainer) searchResultsContainer.classList.add('hidden');
            if (resultsList) resultsList.innerHTML = '';
            if (globalSpaceSection) globalSpaceSection.classList.remove('hidden');
            if (chatsListSection) chatsListSection.classList.remove('hidden');
            if (typeof window.kothaSyncChatDetails === 'function') window.kothaSyncChatDetails();
            if (loadedChats) {
                renderChatList(loadedChats, currentChat);
            }
            if (statsInfo && allMessages && allMessages.length > 0) {
                statsInfo.innerHTML = `Loaded <span class="font-bold kotha-accent-text">${allMessages.length.toLocaleString()}</span> messages dynamically.`;
            }
            return;
        }

        // Deep search in loaded messages while keeping matching chats visible if any match!
        if (globalSpaceSection) globalSpaceSection.classList.add('hidden');
        if (chatsListSection) chatsListSection.classList.toggle('hidden', matchingChatCount === 0);
        if (participantContainer) participantContainer.classList.add('hidden');
        if (searchResultsContainer) searchResultsContainer.classList.remove('hidden');

        const filteredMsgs = [];
        if (allMessages && allMessages.length > 0) {
            for (let i = 0; i < allMessages.length; i++) {
                const msg = allMessages[i];
                const textNorm = normalizeSearchText(msg.text);
                const senderNorm = normalizeSearchText(msg.sender);
                const attachNorm = normalizeSearchText(msg.attachment);
                if (textNorm.includes(normVal) || senderNorm.includes(normVal) || attachNorm.includes(normVal)) {
                    filteredMsgs.push(msg);
                }
            }
        }

        if (statsInfo) {
            statsInfo.innerHTML = `Found <span class="font-bold kotha-accent-text">${filteredMsgs.length.toLocaleString()}</span> message matches.`;
        }

        if (resultsList) {
            if (filteredMsgs.length === 0) {
                resultsList.innerHTML = `<div class="text-xs text-gray-400 py-4 text-center">No messages found matching "${escapeHTML(val)}"</div>`;
            } else {
                let resultsHtml = '';
                // Newest results first (reverse order) up to 100
                const limitRes = filteredMsgs.slice(-100).reverse();
                limitRes.forEach(msg => {
                    const highlightedText = highlightMatch(msg.text || msg.attachment || '', val);
                    const safeSender = escapeHTML(msg.sender || 'System');
                    const safeDate = escapeHTML(msg.date || '');
                    const safeTime = escapeHTML(msg.time || '');
                    resultsHtml += `
                        <div class="p-2 bg-white dark:bg-gray-800 hover:bg-zinc-100 dark:hover:bg-zinc-700/60 shadow-xs cursor-pointer border border-gray-100 dark:border-gray-700 transition-all rounded-xl mb-1.5 active:scale-[0.99]" onclick="jumpToMsg('${msg.id}')">
                            <div class="flex justify-between items-center mb-1">
                                <span class="text-[11px] font-bold uppercase tracking-wide truncate max-w-[65%]" style="color:${getStringColor(msg.sender || 'System')}">${safeSender}</span> 
                                <span class="text-[9.5px] text-gray-400 font-semibold shrink-0">${safeDate} ${safeTime}</span>
                            </div>
                            <p class="text-[12px] text-gray-700 dark:text-gray-200 font-medium line-clamp-2 leading-relaxed break-words">${highlightedText}</p>
                        </div>
                    `;
                });
                resultsList.innerHTML = resultsHtml;
            }
        }

        if (searchResultsContainer) {
            searchResultsContainer.classList.remove('hidden');
        }
        }, 140);
    });

    searchClearBtn.addEventListener('click', () => {
        searchBox.value = '';
        searchClearBtn.classList.add('hidden');
        
        const globalSpaceSection = document.getElementById('global-space-section');
        const chatsListSection = document.getElementById('chats-list-section');
        const participantContainer = document.getElementById('participant-filters-container');
        if (globalSpaceSection) globalSpaceSection.classList.remove('hidden');
        if (chatsListSection) chatsListSection.classList.remove('hidden');
        if (typeof window.kothaSyncChatDetails === 'function') window.kothaSyncChatDetails();

        if (loadedChats) {
            renderChatList(loadedChats, currentChat);
        }
        if (searchResultsContainer) searchResultsContainer.classList.add('hidden');
        if (resultsList) resultsList.innerHTML = '';
        if (statsInfo && allMessages && allMessages.length > 0) {
            statsInfo.innerHTML = `Loaded <span class="font-bold text-blue-600 dark:text-blue-400">${allMessages.length.toLocaleString()}</span> messages dynamically.`;
        }
    });

    // ── Dark Mode Toggle ──
    const darkBtn = document.getElementById('dark-mode-btn');
    const dmIcon = document.getElementById('dm-icon');
    function updateDmIcon() {
        const isDark = document.documentElement.classList.contains('dark');
        const svgContent = isDark
            ? '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>'
            : '<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>';
        
        if (dmIcon) dmIcon.innerHTML = svgContent;
        document.querySelectorAll('.dm-icon-svg').forEach(el => el.innerHTML = svgContent);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.content = isDark ? '#171416' : '#fff8ef';
    }

    function toggleTheme() {
        document.documentElement.classList.toggle('dark');
        const isDark = document.documentElement.classList.contains('dark');
        localStorage.setItem('kotha_dark', isDark ? '1' : '0');
        localStorage.setItem('kotha_theme', isDark ? 'dark' : 'light');
        updateDmIcon();
        window.dispatchEvent(new CustomEvent('kotha-theme-change', { detail: { dark: isDark } }));
    }
    window.kothaToggleTheme = toggleTheme;

    updateDmIcon(); // Set initial icon unconditionally
    if (darkBtn) {
        darkBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleTheme();
        });
    }

    window.jumpToMsg = (id) => {
        if ((currentFilterType && currentFilterType !== 'all') || currentFilterDate || activeSenderFilter) {
            if (typeof window.clearChatFilters === 'function') window.clearChatFilters({ skipRender: true });
        }
        displayedMessages = allMessages; // Make sure we are in main view
        const idx = displayedMessages.findIndex(m => String(m.id) === String(id));
        if (idx !== -1) {
            const halfWin = Math.max(80, CHUNK_SIZE);
            const start = Math.max(0, idx - halfWin);
            const end = Math.min(displayedMessages.length, idx + halfWin);
            _jumpLockUntil = Date.now() + 550;
            _jumpUserUnlockAfter = Date.now() + 120;
            clearTimeout(_jumpTimer1);
            clearTimeout(_jumpTimer2);
            renderChats(start, end, 'reset');

            toggleSidebar(false);
            if (typeof closeSearchModal === 'function') closeSearchModal();
            
            // Close mobile/inline overlays if open
            const mobOverlay = document.getElementById('mobile-popup-overlay');
            const searchMod = document.getElementById('mobile-search-modal');
            const filtMod = document.getElementById('mobile-filter-modal');
            if (mobOverlay) { mobOverlay.classList.add('hidden'); mobOverlay.style.display = 'none'; }
            if (searchMod) { searchMod.classList.add('hidden'); searchMod.style.display = 'none'; }
            if (filtMod) { filtMod.classList.add('hidden'); filtMod.style.display = 'none'; }
            const inlineSearchOverlay = document.getElementById('chat-inline-search-overlay');
            const inlineResults = document.getElementById('inline-search-results-container');
            if (inlineSearchOverlay) {
                inlineSearchOverlay.classList.add('hidden');
                inlineSearchOverlay.style.setProperty('display', 'none', 'important');
            }
            if (inlineResults) {
                inlineResults.classList.add('hidden');
                inlineResults.style.setProperty('display', 'none', 'important');
            }

            // Dismiss mobile virtual keyboard if open
            const mobInput = document.getElementById('inline-search-input');
            if (mobInput) mobInput.blur();

            const alignToMsg = () => {
                const el = document.getElementById(`msg-${id}`);
                if (!el || !scrollArea) return null;
                const elRect = el.getBoundingClientRect();
                const areaRect = scrollArea.getBoundingClientRect();
                const targetScrollTop = Math.max(0, scrollArea.scrollTop + (elRect.top - areaRect.top) - (areaRect.height / 2) + (elRect.height / 2));
                scrollArea.scrollTop = targetScrollTop;
                return el;
            };

            // Center synchronously on frame 0 so clamped bottom scrollTop NEVER triggers loadNewer()
            const targetEl = alignToMsg();
            if (targetEl) {
                const bubble = targetEl.firstElementChild;
                if (bubble) {
                    bubble.style.transition = 'all 0.4s cubic-bezier(0.16, 1, 0.3, 1)';
                    bubble.style.boxShadow = '0 0 0 3px var(--brand-accent, #0d6e52), 0 10px 24px -4px rgba(13, 110, 82, 0.28)';
                    bubble.style.transform = 'scale(1.025)';
                    bubble.classList.add('search-result-flash');

                    // Highlight search query inside the message (once)
                    const deskQuery = searchBox ? searchBox.value.trim() : '';
                    const mobQuery = mobInput ? mobInput.value.trim() : '';
                    const query = deskQuery || mobQuery;
                    if (query.length >= 1) {
                        const textEl = bubble.querySelector('p:not(.sender-name)') || bubble.querySelector('p');
                        if (textEl && normalizeSearchText(textEl.textContent).includes(normalizeSearchText(query))) {
                            const origHtml = textEl.innerHTML;
                            if (!textEl.querySelector('a')) {
                                textEl.innerHTML = highlightMatch(textEl.textContent, query);
                            }
                            setTimeout(() => {
                                if (textEl.isConnected && textEl.querySelector('mark')) {
                                    textEl.innerHTML = origHtml;
                                }
                            }, 5200);
                        }
                    }

                    setTimeout(() => {
                        bubble.style.boxShadow = '';
                        bubble.style.transform = '';
                        bubble.classList.remove('search-result-flash');
                    }, 2600);
                }
            }

            // Re-align after mobile keyboard dismissal / viewport resize without conflicting smooth scroll
            _jumpTimer1 = setTimeout(alignToMsg, 90);
            _jumpTimer2 = setTimeout(alignToMsg, 320);
        }
    };

    // Hotkey: Press '/' to focus `#bottom-ai-input` on PC/desktop
    document.addEventListener('keydown', (e) => {
        if (e.key === '/') {
            const activeEl = document.activeElement;
            if (activeEl && (
                activeEl.tagName === 'INPUT' ||
                activeEl.tagName === 'TEXTAREA' ||
                activeEl.isContentEditable
            )) {
                return;
            }
            if (bottomAiInput) {
                e.preventDefault();
                bottomAiInput.focus({ preventScroll: true });
            }
        }
    });

    // ─── Auto-focus input on any keypress (when no modal/overlay is open) ───
    document.addEventListener('keydown', (e) => {
        if (!currentChat) return;
        const activeOverlay = document.querySelector('#auth-modal[style*="flex"], #upgrade-modal:not(.hidden), #upload-modal:not(.hidden), #identity-modal:not(.hidden), #analytics-modal:not(.hidden), #wrapped-overlay:not(.hidden), #mobile-filter-modal:not(.hidden), #kotha-lang-modal-bg.open');
        if (activeOverlay) return;
        const inp = document.getElementById('bottom-ai-input');
        if (!inp) return;
        // Don't steal focus if already in an input/textarea/contenteditable
        const tag = (document.activeElement && document.activeElement.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (document.activeElement && document.activeElement.isContentEditable) return;
        // Skip modifier-combos (Ctrl+A, Cmd+K, etc.) — only printable + Enter/Space/Backspace
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        // Only act on printable keys (length 1) or Enter/Backspace
        const isPrintable = e.key.length === 1;
        const isEnter = e.key === 'Enter';
        const isBackspace = e.key === 'Backspace';
        if (!isPrintable && !isEnter && !isBackspace) return;
        // Focus the input — the keystroke itself will land in it
        inp.focus({ preventScroll: true });
    });

    // ─── macOS Window: Drag + Traffic Lights (md+ only) ───
    (function initMacFrame() {
        const frame = document.getElementById('mac-frame');
        const titlebar = document.getElementById('mac-titlebar');
        if (!frame || !titlebar) return;

        let inited = false;
        let userHasDragged = false;
        let userHasResized = false;

        function centerFrame() {
            if (frame.classList.contains('mac-fullscreen') || frame.classList.contains('mac-expanded') || isMobile()) return;
            const dockH = 72; // dock is 62px + 8px bottom + space
            const maxW = Math.max(380, Math.min(window.innerWidth - 30, 1100));
            const targetW = userHasResized && parseInt(frame.style.width)
                ? Math.min(parseInt(frame.style.width), maxW)
                : Math.max(480, Math.min(window.innerWidth * 0.86, 1040));

            const availableH = window.innerHeight - dockH;
            const maxH = Math.max(380, availableH - 14);
            const targetH = userHasResized && parseInt(frame.style.height)
                ? Math.min(parseInt(frame.style.height), maxH)
                : Math.max(400, Math.min(availableH - 18, 860));

            const left = Math.max(10, Math.round((window.innerWidth - targetW) / 2));
            const top = Math.max(8, Math.round((availableH - targetH) / 2));

            frame.style.position = 'absolute';
            frame.style.width = Math.round(targetW) + 'px';
            frame.style.height = Math.round(targetH) + 'px';
            frame.style.left = left + 'px';
            frame.style.top = top + 'px';
            frame.style.margin = '0';
            frame.style.maxWidth = 'none';
            frame.style.maxHeight = 'none';
            inited = true;
        }

        function clampFrameInViewport() {
            if (frame.classList.contains('mac-fullscreen') || frame.classList.contains('mac-expanded') || isMobile()) return;
            const dockH = 72;
            const r = frame.getBoundingClientRect();
            let w = parseInt(frame.style.width) || r.width;
            let h = parseInt(frame.style.height) || r.height;
            let l = parseInt(frame.style.left) || r.left;
            let t = parseInt(frame.style.top) || r.top;

            const availableH = window.innerHeight - dockH;

            if (!userHasResized) {
                w = Math.max(480, Math.min(window.innerWidth * 0.86, 1040));
                h = Math.max(400, Math.min(availableH - 18, 860));
            }

            if (w > window.innerWidth - 20) {
                w = Math.max(380, window.innerWidth - 20);
            }

            const maxAllowedH = Math.max(360, availableH - 10);
            if (h > maxAllowedH) {
                h = maxAllowedH;
            }
            if (l + w > window.innerWidth - 10) {
                l = Math.max(10, window.innerWidth - w - 10);
            }
            if (t + h > availableH - 4) {
                t = Math.max(8, availableH - h - 4);
            }
            if (l < 10) l = 10;
            if (t < 8) t = 8;

            frame.style.position = 'absolute';
            frame.style.width = Math.round(w) + 'px';
            frame.style.height = Math.round(h) + 'px';
            frame.style.left = Math.round(l) + 'px';
            frame.style.top = Math.round(t) + 'px';
            frame.style.margin = '0';
            frame.style.maxWidth = 'none';
            frame.style.maxHeight = 'none';
        }

        function initPosition() {
            if (inited) return;
            inited = true;
            const r = frame.getBoundingClientRect();
            frame.style.position = 'absolute';
            frame.style.left = (parseInt(frame.style.left) || r.left) + 'px';
            frame.style.top = (parseInt(frame.style.top) || r.top) + 'px';
            frame.style.width = (parseInt(frame.style.width) || r.width) + 'px';
            frame.style.height = (parseInt(frame.style.height) || r.height) + 'px';
            frame.style.margin = '0';
            frame.style.maxWidth = 'none';
            frame.style.maxHeight = 'none';
        }

        function resetPosition() {
            frame.style.position = '';
            frame.style.left = '';
            frame.style.top = '';
            frame.style.width = '';
            frame.style.height = '';
            frame.style.margin = '';
            frame.style.maxWidth = '';
            frame.style.maxHeight = '';
            frame.classList.remove('is-dragging');
            inited = false;
        }

        // Initialize desktop position
        if (!isMobile() && window.innerWidth >= 768) {
            centerFrame();
        }

        // --- Resize handles overlay ---
        const rhOverlay = document.createElement('div');
        rhOverlay.id = 'rh-overlay';
        const rhTpl = document.getElementById('resize-handles-tpl');
        if (rhTpl) rhOverlay.appendChild(rhTpl.content.cloneNode(true));
        document.body.appendChild(rhOverlay);

        function syncOverlay() {
            if (isMobile()) {
                if (inited) resetPosition();
                rhOverlay.style.display = 'none';
                return;
            }
            if (frame.classList.contains('mac-fullscreen') || frame.classList.contains('mac-expanded') || frame.classList.contains('mac-minimized')) {
                rhOverlay.style.display = 'none';
                return;
            }
            const r = frame.getBoundingClientRect();
            rhOverlay.style.display = 'block';
            rhOverlay.style.left = r.left + 'px';
            rhOverlay.style.top = r.top + 'px';
            rhOverlay.style.width = r.width + 'px';
            rhOverlay.style.height = r.height + 'px';
        }

        syncOverlay();

        window.addEventListener('resize', () => {
            if (dragging) {
                dragging = false;
                isActualDrag = false;
                frame.classList.remove('is-dragging');
            }
            if (isMobile()) {
                resetPosition();
                rhOverlay.style.display = 'none';
                return;
            }
            if (frame.classList.contains('mac-fullscreen') || frame.classList.contains('mac-expanded')) {
                rhOverlay.style.display = 'none';
                return;
            }
            // Keep window perfectly centered and auto-scaled
            if (!userHasDragged && !userHasResized) {
                centerFrame();
            } else {
                clampFrameInViewport();
            }
            syncOverlay();
            if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
        });

        // --- Compact (phone-like) mode based on the FRAME's own width ---
        const sidebarEl = document.getElementById('sidebar');
        function hasActiveChatOrPending() {
            if (window.currentChat) return true;
            if (typeof window.dmIsConvActive === 'function' && window.dmIsConvActive()) return true;
            if (window.location.hash && window.location.hash.startsWith('#chat-')) return true;

            const urlParams = new URLSearchParams(window.location.search);
            if (urlParams.get('chat')) return true;

            const savedChat = localStorage.getItem('kotha_active_chat');
            const isViewingDM = window.location.hash && window.location.hash.startsWith('#chat-');
            if (savedChat && !isViewingDM) return true;

            const dmView = localStorage.getItem('kotha_dm_view');
            const dmConv = localStorage.getItem('kotha_dm_active_conv');
            if (dmView === 'messages' && dmConv) return true;

            return false;
        }

        function updateCompact() {
            const compact = frame.getBoundingClientRect().width < 760;
            if (compact === !!window.kothaCompact) return;
            window.kothaCompact = compact;
            frame.classList.toggle('kompact', compact);
            if (compact) {
                // collapse sidebar into slide-in overlay, BUT open it automatically if no chat is active
                const hasActiveChat = hasActiveChatOrPending();
                if (!hasActiveChat) {
                    if (sidebarEl) {
                        sidebarEl.classList.remove('-translate-x-full');
                        sidebarEl.classList.add('translate-x-0');
                    }
                    const bd = document.getElementById('sidebar-backdrop');
                    if (bd) bd.classList.remove('hidden');
                } else {
                    if (sidebarEl) {
                        sidebarEl.classList.add('-translate-x-full');
                        sidebarEl.classList.remove('translate-x-0');
                    }
                    const bd = document.getElementById('sidebar-backdrop');
                    if (bd) bd.classList.add('hidden');
                }
            } else {
                if (sidebarEl) {
                    sidebarEl.classList.remove('-translate-x-full');
                    sidebarEl.classList.remove('translate-x-0');
                }
                const bd = document.getElementById('sidebar-backdrop');
                if (bd) bd.classList.add('hidden');
            }
        }
        if (window.ResizeObserver) {
            new ResizeObserver(updateCompact).observe(frame);
        }
        updateCompact();

        let dragging = false;
        let isActualDrag = false;
        let sx = 0, sy = 0, sl = 0, st = 0;

        titlebar.addEventListener('mousedown', (e) => {
            if (e.target.closest('button, a, input, select, label, #mac-traffic-lights, #mac-titlebar-admin-controls')) return;
            if (frame.classList.contains('mac-fullscreen') || frame.classList.contains('mac-expanded') || isMobile()) return;

            const rect = frame.getBoundingClientRect();
            frame.style.position = 'absolute';
            frame.style.margin = '0';
            frame.style.maxWidth = 'none';
            frame.style.maxHeight = 'none';
            if (!frame.style.width) frame.style.width = Math.round(rect.width) + 'px';
            if (!frame.style.height) frame.style.height = Math.round(rect.height) + 'px';
            frame.style.left = Math.round(rect.left) + 'px';
            frame.style.top = Math.round(rect.top) + 'px';

            dragging = true;
            isActualDrag = false;
            sx = e.clientX;
            sy = e.clientY;
            sl = rect.left;
            st = rect.top;

            frame.classList.add('is-dragging');
            document.body.classList.add('is-dragging');
            e.preventDefault();
        });

        document.addEventListener('mousemove', (e) => {
            if (!dragging) return;
            if (!isActualDrag) {
                if (Math.hypot(e.clientX - sx, e.clientY - sy) > 2) {
                    isActualDrag = true;
                    userHasDragged = true;
                } else {
                    return;
                }
            }
            const w = frame.offsetWidth || 800;
            const minL = -w + 80;
            const maxL = window.innerWidth - 80;
            const minT = 0;
            const maxT = Math.max(0, window.innerHeight - 45);

            const nextL = Math.max(minL, Math.min(maxL, sl + (e.clientX - sx)));
            const nextT = Math.max(minT, Math.min(maxT, st + (e.clientY - sy)));

            frame.style.left = Math.round(nextL) + 'px';
            frame.style.top = Math.round(nextT) + 'px';
            syncOverlay();
        });

        const stopDragging = () => {
            if (!dragging) return;
            dragging = false;
            isActualDrag = false;
            frame.classList.remove('is-dragging');
            document.body.classList.remove('is-dragging');
            syncOverlay();
        };

        document.addEventListener('mouseup', stopDragging);
        window.addEventListener('blur', stopDragging);

        // Double-click titlebar to toggle fullscreen / maximize
        titlebar.addEventListener('dblclick', (e) => {
            if (e.target.closest('button, a, input, select, label, #mac-traffic-lights, #mac-titlebar-admin-controls')) return;
            toggleExpand();
        });

        // --- Traffic light buttons ---
        const closeBtn = document.getElementById('mac-close');
        const minBtn = document.getElementById('mac-minimize');
        const fsBtn = document.getElementById('mac-fullscreen');
        const dock = document.getElementById('mac-dock');
        const dockIcon = document.getElementById('dock-kotha-icon');

        // Dynamic titlebar title updater
        window.updateMacTitle = function(title) {
            const el = document.getElementById('mac-titlebar-title');
            if (el) {
                el.textContent = title ? ('Kotha — ' + title) : 'OnlineKotha';
            }
        };

        // Ensure dock follows CSS (desktop flex, mobile hidden unless impersonating)
        if (dock) {
            dock.style.removeProperty('display');
        }

        let minimized = false;
        let isAnimating = false;

        const dockDot = document.getElementById('dock-dot');

        function genieMinimize() {
            if (minimized || isAnimating) return;
            isAnimating = true;
            minimized = true;
            rhOverlay.style.display = 'none';
            frame.classList.remove('genie-restore');
            frame.classList.add('genie-minimize');
            if (dockDot) dockDot.style.opacity = '0';
            if (dock) {
                dock.style.setProperty('display', 'flex', 'important');
            }
            setTimeout(() => {
                frame.classList.add('mac-minimized');
                frame.classList.remove('genie-minimize');
                isAnimating = false;
            }, 500);
        }

        function genieRestore() {
            if (!minimized || isAnimating) return;
            isAnimating = true;
            minimized = false;
            frame.classList.remove('mac-minimized', 'genie-minimize');
            frame.classList.add('genie-restore');
            if (dockDot) dockDot.style.opacity = '1';
            
            // Once restored, reset dock inline style so CSS media query manages visibility
            if (dock) {
                if (frame.classList.contains('mac-fullscreen') || frame.classList.contains('mac-expanded')) {
                    dock.style.setProperty('display', 'none', 'important');
                } else {
                    dock.style.removeProperty('display');
                }
            }

            if (dockIcon) {
                dockIcon.classList.add('dock-bounce');
                setTimeout(() => dockIcon.classList.remove('dock-bounce'), 600);
            }
            setTimeout(() => {
                frame.classList.remove('genie-restore');
                syncOverlay();
                isAnimating = false;
            }, 450);
        }

        let savedWindowState = null;

        function toggleExpand() {
            const isFs = frame.classList.toggle('mac-fullscreen');
            frame.classList.toggle('mac-expanded', isFs);
            document.body.classList.toggle('p-0', isFs);

            if (isFs) {
                savedWindowState = {
                    left: frame.style.left,
                    top: frame.style.top,
                    width: frame.style.width,
                    height: frame.style.height
                };
                resetPosition();
                if (dock) dock.style.setProperty('display', 'none', 'important');
            } else {
                if (dock) dock.style.removeProperty('display');
                if (savedWindowState && savedWindowState.width && parseInt(savedWindowState.width) > 300) {
                    frame.style.position = 'absolute';
                    frame.style.left = savedWindowState.left;
                    frame.style.top = savedWindowState.top;
                    frame.style.width = savedWindowState.width;
                    frame.style.height = savedWindowState.height;
                    frame.style.margin = '0';
                    clampFrameInViewport();
                } else {
                    userHasDragged = false;
                    userHasResized = false;
                    resetPosition();
                    centerFrame();
                }
            }
            requestAnimationFrame(syncOverlay);
        }

        if (closeBtn) closeBtn.addEventListener('click', () => {
            window.location.href = '/';
        });
        if (minBtn) minBtn.addEventListener('click', genieMinimize);
        if (fsBtn) fsBtn.addEventListener('click', toggleExpand);
        window.toggleMacExpand = toggleExpand;

        // Dock icon click toggles minimize/restore
        if (dockIcon) dockIcon.addEventListener('click', () => {
            if (minimized) genieRestore(); else genieMinimize();
        });

        // --- All-side resize handles (attached to the outside overlay) ---
        {
            const MIN_W = 380, MIN_H = 400;
            rhOverlay.querySelectorAll('.rh').forEach(handle => {
                const dir = handle.dataset.dir;
                handle.addEventListener('mousedown', (e) => {
                    if (frame.classList.contains('mac-fullscreen') || frame.classList.contains('mac-expanded') || isMobile()) return;
                    initPosition();
                    e.preventDefault();
                    e.stopPropagation();
                    userHasResized = true;

                    const startX = e.clientX, startY = e.clientY;
                    const rect = frame.getBoundingClientRect();
                    const startL = parseInt(frame.style.left) || rect.left;
                    const startT = parseInt(frame.style.top) || rect.top;
                    const startW = rect.width, startH = rect.height;

                    const SNAP = 20; // px — magnetic catch distance to screen edges
                    frame.classList.add('is-resizing');

                    function onMove(ev) {
                        const dx = ev.clientX - startX, dy = ev.clientY - startY;
                        let l = startL, t = startT, w = startW, h = startH;
                        const vw = window.innerWidth, vh = window.innerHeight;

                        if (dir.includes('e')) {
                            w = Math.max(MIN_W, startW + dx);
                            if (Math.abs((l + w) - vw) <= SNAP) w = vw - l; // snap right edge
                        }
                        if (dir.includes('w')) {
                            w = Math.max(MIN_W, startW - dx);
                            l = startL + startW - w;
                            if (Math.abs(l) <= SNAP) { w += l; l = 0; } // snap left edge
                            userHasDragged = true;
                        }
                        if (dir.includes('s')) {
                            h = Math.max(MIN_H, startH + dy);
                            if (Math.abs((t + h) - (vh - 95)) <= SNAP) h = vh - 95 - t; // snap bottom edge above dock
                            if (t + h > vh - 95) h = vh - 95 - t; // prevent overflowing into dock
                        }
                        if (dir.includes('n')) {
                            h = Math.max(MIN_H, startH - dy); 
                            t = startT + startH - h;
                            // Prevent dragging above top of screen
                            if (t < 10) {
                                t = 10;
                                h = startT + startH - 10; // Cap height to prevent jumping off screen
                            }
                            if (Math.abs(t - 10) <= SNAP) { h += (t - 10); t = 10; } // snap top edge
                            userHasDragged = true;
                        }

                        frame.style.left = Math.round(l) + 'px';
                        frame.style.top = Math.round(t) + 'px';
                        frame.style.width = Math.round(w) + 'px';
                        frame.style.height = Math.round(h) + 'px';
                        syncOverlay();
                    }
                    function onUp() {
                        frame.classList.remove('is-resizing');
                        document.removeEventListener('mousemove', onMove);
                        document.removeEventListener('mouseup', onUp);
                    }
                    document.addEventListener('mousemove', onMove);
                    document.addEventListener('mouseup', onUp);
                });
            });
        }
        window.centerMacFrame = centerFrame;
        window.clampMacFrame = clampFrameInViewport;
        window.syncMacOverlay = syncOverlay;
    })();

    // ── Mobile Quick Actions FAB Logic ──
    const fab = document.getElementById('quick-actions-fab');
    const menu = document.getElementById('quick-actions-menu');
    const iconGrid = document.getElementById('fab-icon-grid');
    const iconClose = document.getElementById('fab-icon-close');
    let isMenuOpen = false;

    if (fab && menu) {
        fab.addEventListener('click', (e) => {
            e.stopPropagation();
            isMenuOpen = !isMenuOpen;
            if (isMenuOpen) {
                menu.classList.remove('hidden');
                // Small delay to allow display block to apply before transition
                setTimeout(() => {
                    menu.classList.remove('scale-90', 'opacity-0');
                    menu.classList.add('scale-100', 'opacity-100');
                    iconGrid.classList.add('scale-50', 'opacity-0', 'rotate-90');
                    iconClose.classList.remove('scale-50', 'opacity-0');
                    iconClose.classList.add('scale-100', 'opacity-100', 'rotate-90');
                }, 10);
            } else {
                menu.classList.remove('scale-100', 'opacity-100');
                menu.classList.add('scale-90', 'opacity-0');
                iconGrid.classList.remove('scale-50', 'opacity-0', 'rotate-90');
                iconClose.classList.remove('scale-100', 'opacity-100', 'rotate-90');
                iconClose.classList.add('scale-50', 'opacity-0');
                setTimeout(() => {
                    menu.classList.add('hidden');
                }, 300);
            }
        });

        // Close when clicking outside
        document.addEventListener('click', (e) => {
            if (isMenuOpen && !menu.contains(e.target) && !fab.contains(e.target)) {
                fab.click();
            }
        });
    }

    // Map QA buttons to their desktop counterparts (works for both FAB menu and bottom nav)
    document.querySelectorAll('.qa-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const targetId = btn.getAttribute('data-target');

            if (targetId === 'btn-media') {
                if (!currentChat || currentChat === '__global__' || !allMessages.length) {
                    if (window.kothaToast) window.kothaToast('Open a chat first');
                    return;
                }
                if (typeof window.setChatFilter === 'function') {
                    window.setChatFilter(currentFilterType === 'media' ? 'all' : 'media');
                }
                if (fab && isMenuOpen) fab.click();
                return;
            }

            if (targetId === 'btn-filters-toggle') {
                if (typeof window.toggleChatFilterBar === 'function') {
                    window.toggleChatFilterBar();
                } else {
                    const bar = document.getElementById('chat-filter-bar');
                    if (bar) bar.classList.toggle('hidden');
                }
                if (fab && isMenuOpen) fab.click();
                return;
            }

            const targetEl = document.getElementById(targetId);
            if (targetEl) {
                targetEl.click();
            }
            // Close FAB menu if it's open
            if (fab && isMenuOpen) fab.click();
        });
    });

    // Global search result selector (jumps to message & closes search smoothly)
    window.selectSearchResult = (id) => {
        const inlineInput = document.getElementById('inline-search-input');
        if (inlineInput) inlineInput.blur(); // Dismiss mobile keyboard immediately

        const resultsContainer = document.getElementById('inline-search-results-container');
        if (resultsContainer) {
            resultsContainer.classList.add('hidden');
            resultsContainer.style.setProperty('display', 'none', 'important');
        }

        const overlay = document.getElementById('chat-inline-search-overlay');
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.style.setProperty('display', 'none', 'important');
        }

        if (typeof window.jumpToMsg === 'function') {
            window.jumpToMsg(id);
        }
    };

    window.openMobileFilterModal = function() {
        const overlay = document.getElementById('mobile-popup-overlay');
        const filterModal = document.getElementById('mobile-filter-modal');
        const filterContent = document.getElementById('mobile-filter-content');
        const smartFilters = document.getElementById('smart-filters-container');
        if (!overlay || !filterModal || !filterContent || !smartFilters) {
            const bar = document.getElementById('chat-filter-bar');
            if (bar) bar.classList.toggle('hidden');
            return;
        }
        if (typeof window.updateFilterCounts === 'function') window.updateFilterCounts();
        // Sync active button, sender, and reset pill state inside smartFilters cleanly before showing
        smartFilters.querySelectorAll('.sidebar-filter-btn').forEach(btn => {
            const bType = btn.getAttribute('data-type');
            btn.classList.toggle('active', bType === currentFilterType);
        });
        if (typeof window.kothaSyncSenderFilterUI === 'function') window.kothaSyncSenderFilterUI();
        const mobResetBtn = document.getElementById('mobile-filter-reset');
        if (mobResetBtn) {
            const hasActiveFilter = (currentFilterType !== 'all' || !!currentFilterDate || !!activeSenderFilter);
            mobResetBtn.classList.toggle('hidden', !hasActiveFilter);
        }
        smartFilters.classList.remove('hidden');
        smartFilters.style.display = 'block';
        filterContent.innerHTML = '';
        filterContent.appendChild(smartFilters);
        overlay.classList.remove('hidden');
        overlay.style.setProperty('display', 'flex', 'important');
        filterModal.classList.remove('hidden');
        filterModal.style.display = 'block';
    };

    // In-Chat Filter Bar Toggle (Header and Quick Action button)
    window.toggleChatFilterBar = (force) => {
        if (isMobile() && typeof window.openMobileFilterModal === 'function' && force !== false) {
            const fm = document.getElementById('mobile-filter-modal');
            const isOpen = fm && !fm.classList.contains('hidden') && fm.style.display !== 'none';
            if (isOpen) {
                if (typeof window.closeMobileFilterModal === 'function') window.closeMobileFilterModal();
            } else {
                window.openMobileFilterModal();
            }
            return;
        }
        const bar = document.getElementById('chat-filter-bar');
        const headerBtn = document.getElementById('header-filter-btn');
        const qaBtn = document.querySelector('.qa-btn[data-target="btn-filters-toggle"]');
        if (!bar) return;

        let shouldOpen;
        if (typeof force === 'boolean') {
            shouldOpen = force;
        } else {
            shouldOpen = bar.classList.contains('hidden');
        }

        if (shouldOpen) {
            bar.classList.remove('hidden');
            if (headerBtn) headerBtn.classList.add('text-amber-600', 'bg-amber-100', 'dark:bg-amber-900/40', 'dark:text-amber-400');
            if (qaBtn) qaBtn.classList.add('text-amber-600', 'dark:text-amber-400');
        } else {
            bar.classList.add('hidden');
            if (headerBtn) headerBtn.classList.remove('text-amber-600', 'bg-amber-100', 'dark:bg-amber-900/40', 'dark:text-amber-400');
            if (qaBtn) qaBtn.classList.remove('text-amber-600', 'dark:text-amber-400');
        }
    };

    const headerFilterBtn = document.getElementById('header-filter-btn');
    if (headerFilterBtn) {
        headerFilterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            window.toggleChatFilterBar();
        });
    }

    // Header search button — opens inline chat search overlay across all screen sizes
    const headerSearchBtn = document.getElementById('header-search-btn');
    const inlineSearchOverlay = document.getElementById('chat-inline-search-overlay');
    const closeInlineSearchBtn = document.getElementById('close-inline-search-btn');
    const clearInlineSearchBtn = document.getElementById('clear-inline-search-btn');
    const inlineSearchInput = document.getElementById('inline-search-input');
    const inlineSearchResultsContainer = document.getElementById('inline-search-results-container');
    const inlineResultsList = document.getElementById('inline-results-list');
    const inlineSearchCount = document.getElementById('inline-search-count');

    function performInlineChatSearch(val) {
        const resultsContainer = document.getElementById('inline-search-results-container');
        const resultsList = document.getElementById('inline-results-list');
        const countLabel = document.getElementById('inline-search-count');

        if (!resultsContainer || !resultsList) return;

        const trimmedVal = (val || '').trim();
        if (!trimmedVal) {
            resultsContainer.classList.add('hidden');
            resultsContainer.style.setProperty('display', 'none', 'important');
            resultsList.innerHTML = '';
            if (countLabel) {
                countLabel.textContent = '';
                countLabel.style.setProperty('display', 'none', 'important');
            }
            return;
        }

        // Force container visibility
        resultsContainer.classList.remove('hidden');
        resultsContainer.style.setProperty('display', 'block', 'important');

        const safeEscape = (s) => (typeof escapeHTML === 'function' ? escapeHTML(s) : String(s || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c])));

        try {
            const valLower = trimmedVal.toLowerCase();

            // 4-level message lookup
            let msgs = [];
            if (typeof allMessages !== 'undefined' && Array.isArray(allMessages) && allMessages.length > 0) {
                msgs = allMessages;
            } else if (typeof window.getAllMessages === 'function' && Array.isArray(window.getAllMessages()) && window.getAllMessages().length > 0) {
                msgs = window.getAllMessages();
            } else if (typeof currentChat !== 'undefined' && currentChat && window._chatMsgCache && Array.isArray(window._chatMsgCache[currentChat])) {
                msgs = window._chatMsgCache[currentChat];
            } else if (window.currentChat && window._chatMsgCache && Array.isArray(window._chatMsgCache[window.currentChat])) {
                msgs = window._chatMsgCache[window.currentChat];
            } else if (typeof displayedMessages !== 'undefined' && Array.isArray(displayedMessages) && displayedMessages.length > 0) {
                msgs = displayedMessages;
            }

            if (msgs.length === 0) {
                if (countLabel) {
                    countLabel.textContent = '0';
                    countLabel.style.setProperty('display', 'inline-block', 'important');
                }
                resultsList.innerHTML = `
                    <div style="padding: 48px 16px; text-align: center; color: #9ca3af;">
                        <div style="font-size: 14px; font-weight: 600; margin-bottom: 6px; color: var(--text-primary, #e5e7eb);">Loading chat messages...</div>
                        <div style="font-size: 12px;">Please wait a moment and try searching again.</div>
                    </div>`;
                return;
            }

            const filteredMsgs = [];
            for (let i = 0; i < msgs.length; i++) {
                const msg = msgs[i];
                if (!msg) continue;
                const text = msg.text ? String(msg.text).toLowerCase() : '';
                const sender = msg.sender ? String(msg.sender).toLowerCase() : '';
                const attach = msg.attachment ? String(msg.attachment).toLowerCase() : '';
                const date = msg.date ? String(msg.date).toLowerCase() : '';
                const time = msg.time ? String(msg.time).toLowerCase() : '';
                if (text.includes(valLower) || sender.includes(valLower) || attach.includes(valLower) || date.includes(valLower) || time.includes(valLower)) {
                    filteredMsgs.push(msg);
                }
            }

            if (countLabel) {
                countLabel.textContent = `${filteredMsgs.length.toLocaleString()} matches`;
                countLabel.style.setProperty('display', 'inline-block', 'important');
            }

            if (filteredMsgs.length === 0) {
                resultsList.innerHTML = `
                    <div style="padding: 48px 16px; text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                        <div style="width: 48px; height: 48px; border-radius: 16px; background: rgba(128,128,128,0.12); display: flex; align-items: center; justify-content: center; margin-bottom: 12px; color: #9ca3af;">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        </div>
                        <p style="font-size: 14px; font-weight: 600; color: #4b5563; margin: 0;" class="dark:text-gray-300">No messages found matching "${safeEscape(trimmedVal)}"</p>
                        <p style="font-size: 12px; color: #9ca3af; margin-top: 4px;">Try searching for different words, names, or dates</p>
                    </div>`;
            } else {
                let resultsHtml = '';
                const limitRes = filteredMsgs.slice(-80).reverse();
                limitRes.forEach(msg => {
                    const safeId = (msg.id !== undefined && msg.id !== null) ? String(msg.id) : '';
                    const highlightedText = (typeof highlightMatch === 'function') ? highlightMatch(msg.text || msg.attachment || '', trimmedVal) : safeEscape(msg.text || msg.attachment || '');
                    const safeSender = safeEscape(msg.sender || 'User');
                    const safeDate = safeEscape(msg.date || '');
                    const safeTime = safeEscape(msg.time || '');
                    const senderColor = (typeof getStringColor === 'function') ? getStringColor(msg.sender || 'User') : 'var(--brand-accent)';

                    resultsHtml += `
                        <div class="search-result-card" onclick="window.selectSearchResult('${safeId}')" style="cursor: pointer;">
                            <div class="search-result-header">
                                <span class="search-result-sender" style="color: ${senderColor}; font-weight: 700; font-size: 12px;">${safeSender}</span> 
                                <span class="search-result-time" style="font-size: 10.5px; color: #9ca3af; display: flex; align-items: center; gap: 4px;">
                                    ${safeDate} ${safeTime}
                                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
                                </span>
                            </div>
                            <p class="search-result-snippet" style="margin: 0; font-size: 13px; line-height: 1.45; word-break: break-word;">${highlightedText}</p>
                        </div>
                    `;
                });
                if (filteredMsgs.length > 80) {
                    resultsHtml += `<div style="text-align: center; padding: 12px; font-size: 11.5px; color: #9ca3af;">Showing 80 most recent of ${filteredMsgs.length.toLocaleString()} matches</div>`;
                }
                resultsList.innerHTML = resultsHtml;
            }
        } catch (err) {
            console.error('performInlineChatSearch error:', err);
            resultsList.innerHTML = `<div style="padding: 24px; text-align: center; color: #ef4444; font-size: 13px;">Search error: ${safeEscape(err.message)}</div>`;
        }
    }

    // Click outside to close inline search
    document.addEventListener('click', (e) => {
        if (inlineSearchOverlay && !inlineSearchOverlay.classList.contains('hidden') && inlineSearchOverlay.style.display !== 'none') {
            if (!inlineSearchOverlay.contains(e.target) && !inlineSearchResultsContainer.contains(e.target) && (!headerSearchBtn || !headerSearchBtn.contains(e.target))) {
                if (closeInlineSearchBtn) closeInlineSearchBtn.click();
            }
        }
    });

    if (headerSearchBtn && inlineSearchOverlay && inlineSearchInput) {
        headerSearchBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isCurrentlyHidden = inlineSearchOverlay.classList.contains('hidden') || inlineSearchOverlay.style.display === 'none';
            if (isCurrentlyHidden) {
                inlineSearchOverlay.classList.remove('hidden');
                inlineSearchOverlay.style.setProperty('display', 'flex', 'important');
                setTimeout(() => inlineSearchInput.focus({ preventScroll: true }), 60);
                if (inlineSearchInput.value.trim().length > 0) {
                    performInlineChatSearch(inlineSearchInput.value);
                }
            } else {
                inlineSearchOverlay.classList.add('hidden');
                inlineSearchOverlay.style.setProperty('display', 'none', 'important');
                if (inlineSearchResultsContainer) {
                    inlineSearchResultsContainer.classList.add('hidden');
                    inlineSearchResultsContainer.style.setProperty('display', 'none', 'important');
                }
                inlineSearchInput.blur();
            }
        });

        if (closeInlineSearchBtn) {
            closeInlineSearchBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                inlineSearchOverlay.classList.add('hidden');
                inlineSearchOverlay.style.setProperty('display', 'none', 'important');
                if (inlineSearchResultsContainer) {
                    inlineSearchResultsContainer.classList.add('hidden');
                    inlineSearchResultsContainer.style.setProperty('display', 'none', 'important');
                }
                inlineSearchInput.value = '';
                if (inlineResultsList) inlineResultsList.innerHTML = '';
                if (inlineSearchCount) {
                    inlineSearchCount.textContent = '';
                    inlineSearchCount.style.setProperty('display', 'none', 'important');
                }
                if (clearInlineSearchBtn) clearInlineSearchBtn.style.setProperty('display', 'none', 'important');
                inlineSearchInput.blur();
            });
        }

        if (clearInlineSearchBtn) {
            clearInlineSearchBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                inlineSearchInput.value = '';
                if (inlineSearchResultsContainer) {
                    inlineSearchResultsContainer.classList.add('hidden');
                    inlineSearchResultsContainer.style.setProperty('display', 'none', 'important');
                }
                if (inlineResultsList) inlineResultsList.innerHTML = '';
                if (inlineSearchCount) {
                    inlineSearchCount.textContent = '';
                    inlineSearchCount.style.setProperty('display', 'none', 'important');
                }
                clearInlineSearchBtn.style.setProperty('display', 'none', 'important');
                inlineSearchInput.focus({ preventScroll: true });
            });
        }

        inlineSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                if (closeInlineSearchBtn) closeInlineSearchBtn.click();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                const list = document.getElementById('inline-results-list');
                if (list && list.firstElementChild) {
                    const firstCard = list.querySelector('.search-result-card');
                    if (firstCard) firstCard.click();
                }
            }
        });

        inlineSearchInput.addEventListener('focus', () => {
            if (inlineSearchInput.value.trim().length >= 1) {
                performInlineChatSearch(inlineSearchInput.value);
            }
        });

        // Debounced search across large chats (140ms)
        let _inlineDebounce = null;
        inlineSearchInput.addEventListener('input', (e) => {
            const val = e.target.value;
            if (clearInlineSearchBtn) {
                if (val.trim().length > 0) {
                    clearInlineSearchBtn.style.setProperty('display', 'block', 'important');
                } else {
                    clearInlineSearchBtn.style.setProperty('display', 'none', 'important');
                }
            }
            clearTimeout(_inlineDebounce);
            _inlineDebounce = setTimeout(() => performInlineChatSearch(val), 140);
        });
    }

    // Keyboard shortcut: Cmd+F / Ctrl+F opens in-chat search
    document.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && (e.key === 'f' || e.key === 'F')) {
            const chatHeader = document.getElementById('chat-header-bar');
            if (chatHeader && chatHeader.offsetParent !== null) {
                e.preventDefault();
                if (headerSearchBtn) headerSearchBtn.click();
            }
        }
    });

    // --- Mobile Filter Modal Closing Logic ---
    window.closeMobileFilterModal = function() {
        const overlay = document.getElementById('mobile-popup-overlay');
        const filterModal = document.getElementById('mobile-filter-modal');
        const smartFilters = document.getElementById('smart-filters-container');
        const placeholder = document.getElementById('smart-filters-placeholder');
        
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.style.setProperty('display', 'none', 'important');
        }
        if (filterModal) {
            filterModal.classList.add('hidden');
            filterModal.style.display = 'none';
        }
        
        // Return smart filters to original location
        if (smartFilters && placeholder && placeholder.parentNode) {
            smartFilters.classList.add('hidden');
            smartFilters.style.display = '';
            placeholder.parentNode.insertBefore(smartFilters, placeholder.nextSibling);
        }
    };

    const closeMobileFilterBtn = document.getElementById('close-mobile-filter');
    if (closeMobileFilterBtn) {
        closeMobileFilterBtn.addEventListener('click', window.closeMobileFilterModal);
    }

    const mobOverlay = document.getElementById('mobile-popup-overlay');
    if (mobOverlay) {
        mobOverlay.addEventListener('click', (e) => {
            if (e.target === mobOverlay) {
                if (typeof window.closeMobileFilterModal === 'function') window.closeMobileFilterModal();
                if (typeof closeSearchModal === 'function') closeSearchModal();
            }
        });
    }
});



// Strict desktop window scroll lock — ensures viewport never scrolls when focused or zoomed
window.addEventListener('scroll', () => {
    if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
    }
}, { passive: false });
