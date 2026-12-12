// Runs before script.js. Gates the app to logged-in users and exposes shared auth promise.
window.__AUTH_READY__ = (async function () {
    let me;
    try {
        me = await (await fetch('/api/auth/me?_t=' + Date.now())).json();
    } catch {
        // A connectivity failure is not a sign-out.
        const offline = () => {
            const card = document.createElement('dialog');
            card.className = 'ok-access';
            card.innerHTML = '<h2>Connection interrupted</h2><p>We couldn’t check your account. Reconnect and try again.</p><button type="button">Retry</button>';
            card.querySelector('button').onclick = () => location.reload();
            card.oncancel = e => e.preventDefault();
            document.body.append(card);
            card.showModal();
        };
        if (document.body) offline(); else document.addEventListener('DOMContentLoaded', offline);
        return new Promise(() => {});
    }

    if (!me.user) {
        window.__IS_GUEST__ = true;
        window.__GUEST_STATUS__ = me.guest || {};
        window.__USER__ = null;
    } else {
        window.__USER__ = me.user;
        window.__IS_GUEST__ = false;
    }

    let currentProfileEditMode = false;

    window.openProfileModal = function (isEditMode = false) {
        const modal = document.getElementById('profile-modal');
        if (!modal) return;
        currentProfileEditMode = isEditMode;

        const titleEl = document.getElementById('profile-modal-title');
        const subEl = document.getElementById('profile-modal-sub');
        const nameInput = document.getElementById('profile-name-input');
        const phoneInput = document.getElementById('profile-phone-input');
        const phoneCode = document.getElementById('profile-phone-code');
        const skipBtn = document.getElementById('profile-skip-btn');
        const saveBtn = document.getElementById('profile-save-btn');
        const errEl = document.getElementById('profile-modal-error');

        if (errEl) errEl.classList.add('hidden');

        if (me && me.user) {
            if (nameInput) nameInput.value = me.user.display_name || '';
            if (phoneInput) phoneInput.value = me.user.phone || '';
            if (phoneCode && me.user.phone_country_code) phoneCode.value = me.user.phone_country_code;

            const profileAvatarImg = document.getElementById('profile-modal-avatar-img');
            const profileAvatarFallback = document.getElementById('profile-modal-avatar-fallback');
            if (me.user.avatar_url && profileAvatarImg) {
                profileAvatarImg.src = me.user.avatar_url;
                profileAvatarImg.classList.remove('hidden');
                if (profileAvatarFallback) profileAvatarFallback.classList.add('hidden');
            } else if (profileAvatarFallback) {
                profileAvatarFallback.classList.remove('hidden');
                if (profileAvatarImg) profileAvatarImg.classList.add('hidden');
                const chars = Array.from((me.user.display_name || me.user.email || '').trim());
                const initial = chars[0] ? chars[0].toUpperCase() : '✨';
                profileAvatarFallback.textContent = initial;
            }

            renderPlanBadge(me.user);
        if (typeof window.kothaUpdateAiQuota === 'function' && typeof me.user.ai_messages_remaining === 'number') {
            window.kothaUpdateAiQuota(me.user.ai_messages_remaining, me.user.ai_messages_limit || 12);
        }
        } else {
            renderPlanBadge({ plan: 'guest' });
        }

        if (isEditMode) {
            if (titleEl) titleEl.textContent = 'Edit Profile & Mobile';
            if (subEl) subEl.textContent = 'Update your display name and mobile number below.';
            if (skipBtn) skipBtn.textContent = 'Cancel';
            if (saveBtn) saveBtn.textContent = 'Save Changes';
        } else {
            if (titleEl) titleEl.textContent = 'Complete Your Profile';
            if (subEl) subEl.textContent = 'Add your name & phone number to personalize your experience. (Optional)';
            if (skipBtn) skipBtn.textContent = 'Skip for now →';
            if (saveBtn) saveBtn.textContent = 'Save & Continue';
        }

        const delAccBtn = document.getElementById('profile-delete-account-btn');
        if (delAccBtn) {
            delAccBtn.classList.toggle('hidden', !me || !me.user || me.user.plan === 'guest' || !!window.__IS_GUEST__);
        }

        modal.classList.remove('hidden');
        requestAnimationFrame(() => {
            modal.classList.remove('opacity-0');
            const card = modal.querySelector('div');
            if (card) {
                card.classList.remove('scale-95');
                card.classList.add('scale-100');
            }
        });
    };

    window.closeProfileModal = async function (isSkip = false) {
        const modal = document.getElementById('profile-modal');
        if (!modal) return;
        modal.classList.add('opacity-0');
        const card = modal.querySelector('div');
        if (card) {
            card.classList.remove('scale-100');
            card.classList.add('scale-95');
        }
        setTimeout(() => modal.classList.add('hidden'), 300);

        if (isSkip && !currentProfileEditMode && me && me.user && !me.user.phone_prompted) {
            try {
                await fetch('/api/user/profile/skip', { method: 'POST', credentials: 'same-origin' });
                me.user.phone_prompted = true;
            } catch {}
        }
    };

    window.handleDeleteAccount = async function () {
        if (!window.__USER__ || window.__IS_GUEST__) {
            if (typeof window.openAuthModal === 'function') window.openAuthModal('Sign in to manage your account.');
            return;
        }
        if (!confirm('Permanently delete your account, uploaded chats, media, and AI conversations? This cannot be undone.')) return;
        const btn = document.getElementById('profile-delete-account-btn');
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Deleting account...';
        }
        try {
            const resp = await fetch('/api/user/account', { method: 'DELETE', credentials: 'same-origin' });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok) throw new Error(data.error || 'Could not delete account');
            try {
                Object.keys(localStorage).forEach(k => {
                    if (k.startsWith('kotha_')) localStorage.removeItem(k);
                });
            } catch {}
            window.location.replace('/');
        } catch (err) {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Delete Account & All Data';
            }
            const errEl = document.getElementById('profile-modal-error');
            if (errEl) {
                errEl.textContent = err.message || 'Deletion failed';
                errEl.classList.remove('hidden');
            }
        }
    };

    window.handleProfileSubmit = async function (e) {
        e.preventDefault();
        const nameInput = document.getElementById('profile-name-input');
        const phoneInput = document.getElementById('profile-phone-input');
        const phoneCode = document.getElementById('profile-phone-code');
        const saveBtn = document.getElementById('profile-save-btn');
        const errEl = document.getElementById('profile-modal-error');

        const displayName = (nameInput?.value || '').trim();
        const phone = (phoneInput?.value || '').trim();
        const countryCode = (phoneCode?.value || '+91').trim();

        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<span class="inline-block animate-spin mr-1">⏳</span> Saving...';
        }

        try {
            const resp = await fetch('/api/user/profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    display_name: displayName,
                    phone: phone,
                    phone_country_code: countryCode,
                }),
            });
            const data = await resp.json();
            if (!data.ok) throw new Error(data.error || 'Failed to update profile');

            if (me && me.user) {
                me.user.display_name = data.user.display_name;
                me.user.phone = data.user.phone;
                me.user.phone_country_code = data.user.phone_country_code;
                me.user.phone_prompted = true;
            }

            // Update UI
            const sidebarDisplayName = document.getElementById('sidebar-user-display-name') || document.getElementById('sidebar-title');
            if (sidebarDisplayName && data.user.display_name) {
                sidebarDisplayName.textContent = data.user.display_name;
            }
            const info = document.getElementById('sidebar-user-info');
            if (info && data.user.display_name) {
                info.textContent = data.user.display_name;
            }
            const avatarInitials = document.getElementById('my-avatar-initials');
            if (avatarInitials && data.user.display_name) {
                avatarInitials.textContent = data.user.display_name.charAt(0).toUpperCase();
            }

            if (window.kothaToast) {
                window.kothaToast('✨ Profile updated successfully!');
            }

            window.closeProfileModal(false);
        } catch (err) {
            if (errEl) {
                errEl.textContent = err.message || 'Error saving profile';
                errEl.classList.remove('hidden');
            }
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.textContent = currentProfileEditMode ? 'Save Changes' : 'Save & Continue';
            }
        }
    };

    const initDOM = () => {
        if (window.__IS_GUEST__) {
            // Setup Guest Banner & Sign In Button
            const banner = document.getElementById('guest-preview-banner');
            if (banner) banner.classList.remove('hidden');

            const guestSigninBtn = document.getElementById('guest-signin-btn');
            if (guestSigninBtn) guestSigninBtn.classList.remove('hidden');

            const guestStatus = window.__GUEST_STATUS__ || {};
            const chatRem = document.getElementById('guest-chat-rem');
            const aiRem = document.getElementById('guest-ai-rem');
            if (chatRem) chatRem.textContent = guestStatus.chatsRemaining ?? 1;
            if (aiRem) aiRem.textContent = guestStatus.aiMsgsRemaining ?? 5;

            // Auto-open Auth Modal ONLY if requested via URL param (e.g. auth=google, auth=true, auth=1)
            const urlParams = new URLSearchParams(window.location.search);
            const authParam = urlParams.get('auth');
            if (authParam === 'google' || authParam === 'true' || authParam === '1' || authParam === 'signin' || authParam === 'login') {
                setTimeout(() => {
                    window.openAuthModal();
                }, 400);
            }

            const info = document.getElementById('sidebar-user-info');
            if (info) info.textContent = 'Guest User';

            const emailDisplay = document.getElementById('my-email-display');
            if (emailDisplay) {
                const remAi = guestStatus.aiMsgsRemaining ?? 5;
                emailDisplay.textContent = `${remAi}/5 Free Preview Replies`;
            }

            // Guest Global Chat indicator
            const globalOnlineCount = document.getElementById('global-online-count');
            if (globalOnlineCount) {
                globalOnlineCount.innerHTML = '<span class="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1">Sign in to join</span>';
            }

            const avatarInitials = document.getElementById('my-avatar-initials');
            if (avatarInitials) avatarInitials.textContent = 'G';

            const avatarWrap = document.getElementById('my-avatar-wrap');
            if (avatarWrap) {
                avatarWrap.title = 'Sign in or create an account';
                avatarWrap.onclick = () => window.openAuthModal();
            }

            const sidebarDisplayName = document.getElementById('sidebar-user-display-name') || document.getElementById('sidebar-title');
            if (sidebarDisplayName) sidebarDisplayName.textContent = 'Guest Preview';

            const logoutBtn = document.getElementById('logout-btn');
            if (logoutBtn) {
                logoutBtn.classList.add('hidden');
                logoutBtn.title = 'Sign in to save account';
                logoutBtn.onclick = () => window.openAuthModal();
            }
            renderPlanBadge({ plan: 'guest' });
            if (typeof window.kothaUpdateAiQuota === 'function') {
                window.kothaUpdateAiQuota(guestStatus.aiMsgsRemaining ?? 5, guestStatus.maxAiMsgs ?? 5);
            }
            return;
        }

        const info = document.getElementById('sidebar-user-info');
        if (info) info.textContent = me.user.display_name || me.user.email;

        // ── My avatar + email in sidebar header ──
        const emailDisplay = document.getElementById('my-email-display');
        if (emailDisplay) emailDisplay.textContent = me.user.email || '';

        const avatarInitials = document.getElementById('my-avatar-initials');
        const avatarImg      = document.getElementById('my-avatar-img');
        const avatarPhoto    = document.getElementById('my-avatar-photo');

        // Always set initials first (fallback if photo missing or fails to load)
        const myName = me.user.display_name || me.user.email || '?';
        if (avatarInitials) {
            const chars = Array.from(myName.trim());
            avatarInitials.textContent = (chars[0] || '?').toUpperCase();
        }

        if (me.user.avatar_url && avatarPhoto) {
            avatarPhoto.src = me.user.avatar_url;
            avatarImg?.classList.remove('hidden');
            avatarInitials?.classList.add('hidden');
        }

        const avatarWrap = document.getElementById('my-avatar-wrap');
        if (avatarWrap) {
            avatarWrap.title = me.user.is_impersonating ? 'Impersonating ' + (me.user.display_name || me.user.email) : 'Click to edit profile & phone number';
            if (!me.user.is_impersonating) {
                avatarWrap.onclick = () => window.openProfileModal(true);
            }
        }

        // Show display name below avatar
        const sidebarDisplayName = document.getElementById('sidebar-user-display-name') || document.getElementById('sidebar-title');
        if (sidebarDisplayName) {
            sidebarDisplayName.textContent = me.user.display_name || me.user.email?.split('@')[0] || 'My Account';
        }

        const guestSigninBtn = document.getElementById('guest-signin-btn');
        if (guestSigninBtn) {
            guestSigninBtn.classList.add('hidden');
        }

        const isAdminOrImpersonating = Boolean(
            me.user && (
                me.user.is_admin ||
                me.user.is_impersonating ||
                me.user.original_admin_id ||
                (document.cookie && document.cookie.includes('admin_impersonate_uid'))
            )
        );

        if (isAdminOrImpersonating) {
            const link = document.getElementById('admin-link');
            if (link) {
                link.classList.remove('hidden');
                link.style.display = 'flex';
                link.setAttribute('title', me.user.is_impersonating ? 'Stop Impersonating & Return to Admin' : 'Admin Panel');
                link.setAttribute('href', me.user.is_impersonating ? '/api/admin/impersonate/stop' : '/admin.html');
            }
        }

        const logoutBtn = document.getElementById('logout-btn');
        const logoutBtnMob = document.getElementById('logout-btn-mobile');
        const doLogout = async () => {
            try {
                await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
            } catch {}
            document.cookie = 'session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/;';
            document.cookie = 'admin_impersonate_uid=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/;';
            window.location.replace('/');
        };
        if (logoutBtn) logoutBtn.addEventListener('click', doLogout);
        if (logoutBtnMob) logoutBtnMob.addEventListener('click', doLogout);

        renderPlanBadge(me.user);
        if (typeof window.kothaUpdateAiQuota === 'function' && typeof me.user.ai_messages_remaining === 'number') {
            window.kothaUpdateAiQuota(me.user.ai_messages_remaining, me.user.ai_messages_limit || 12);
        }


        // Impersonation Indicator
        if (me.user.is_impersonating) {
            // Ensure admin-link settings button is clearly displayed in header
            const adminLink = document.getElementById('admin-link');
            if (adminLink) {
                adminLink.classList.remove('hidden');
                adminLink.style.display = 'flex';
                adminLink.setAttribute('title', 'Stop Impersonating & Return to Admin Panel');
                adminLink.setAttribute('href', '/api/admin/impersonate/stop');
            }
            const guestBadgeEl = document.getElementById('exit-impersonation-btn');
            if (guestBadgeEl) {
                guestBadgeEl.textContent = 'EXIT';
            }
            const exitBtn = document.getElementById('exit-impersonation-btn');
            if (exitBtn) exitBtn.classList.remove('hidden');

            // Add thin red line at the top of the body and CSS hook for mobile dock
            document.body.classList.add('border-t-4', 'border-red-500', 'impersonating-mobile-dock');

            // Titlebar admin controls (desktop titlebar)
            const titlebarControls = document.getElementById('mac-titlebar-admin-controls');
            if (titlebarControls && !document.getElementById('tb-admin-ai-controls')) {
                titlebarControls.classList.remove('hidden');
                titlebarControls.classList.add('flex');
                titlebarControls.innerHTML = `
                    <div id="tb-admin-ai-controls" class="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/5 text-[10px] font-bold">
                        <div id="tb-ai-status-dot" class="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]"></div>
                        <span id="tb-ai-status-text" class="text-slate-700 dark:text-slate-200 uppercase tracking-wide">AI ACTIVE</span>
                        <button id="tb-admin-pause-ai-btn" class="ml-1 px-1.5 py-0.5 rounded bg-red-500/10 text-red-500 dark:text-red-400 hover:bg-red-500/20 text-[9px] font-bold transition">PAUSE AI</button>
                    </div>
                    <div class="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/5 text-[10px] font-bold text-red-500 dark:text-red-400 cursor-pointer" id="tb-send-as-ai-container" style="display: none;">
                        <input type="checkbox" id="tb-admin-send-as-ai" class="w-3.5 h-3.5 accent-red-500 cursor-pointer">
                        <label for="tb-admin-send-as-ai" class="cursor-pointer text-[9px] select-none">SEND AS AI</label>
                    </div>
                    <a href="/api/admin/impersonate/stop" class="px-2 py-0.5 rounded bg-red-100 hover:bg-red-200 dark:bg-red-900/30 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 text-[10px] font-bold transition whitespace-nowrap" title="Exit Impersonation">EXIT</a>
                `;

                const tbPauseBtn = document.getElementById('tb-admin-pause-ai-btn');
                if (tbPauseBtn) {
                    tbPauseBtn.addEventListener('click', () => {
                        const pb = document.getElementById('admin-pause-ai-btn');
                        if (pb) pb.click();
                    });
                }

                const tbSendAsAi = document.getElementById('tb-admin-send-as-ai');
                if (tbSendAsAi) {
                    tbSendAsAi.addEventListener('change', (e) => {
                        const dockCb = document.getElementById('admin-send-as-ai');
                        if (dockCb) dockCb.checked = e.target.checked;
                    });
                }
            }

            // Inject "Send as AI" and "Pause AI" controls into Mac Dock
            const dockGlassBar = document.getElementById('dock-glass-bar');
            const macDock = document.getElementById('mac-dock');
            
            if (dockGlassBar && !document.getElementById('admin-ai-controls')) {
                // Ensure dock is visible for admins even on mobile
                if (macDock) {
                    macDock.classList.remove('hidden', 'md:flex');
                    macDock.classList.add('flex');
                }

                // Add separator line in dock
                const separator = document.createElement('div');
                separator.className = 'w-px h-10 bg-black/10 dark:bg-white/10 mx-1';
                dockGlassBar.appendChild(separator);

                const controlsContainer = document.createElement('div');
                controlsContainer.id = 'admin-ai-controls';
                controlsContainer.className = 'flex items-center gap-2 pl-1';
                controlsContainer.innerHTML = `
                    <div class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition cursor-default">
                        <div id="ai-status-dot" class="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]"></div>
                        <span id="ai-status-text" class="text-[10px] font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide hidden sm:block">AI ACTIVE</span>
                        <button id="admin-pause-ai-btn" class="ml-1 px-2 py-1 rounded-lg bg-red-500/10 text-red-500 dark:text-red-400 hover:bg-red-500/20 text-[10px] font-bold transition">PAUSE AI</button>
                    </div>
                    <div class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition cursor-pointer" id="send-as-ai-container" style="display: none;">
                        <input type="checkbox" id="admin-send-as-ai" class="w-3.5 h-3.5 accent-red-500 cursor-pointer">
                        <label for="admin-send-as-ai" class="text-[10px] font-bold text-red-500 dark:text-red-400 cursor-pointer select-none hidden sm:block">SEND AS AI</label>
                    </div>
                `;
                dockGlassBar.appendChild(controlsContainer);

                // Add event listener
                let isPaused = false;
                const pauseBtn = document.getElementById('admin-pause-ai-btn');
                const statusDot = document.getElementById('ai-status-dot');
                const statusText = document.getElementById('ai-status-text');
                const sendAsAiCont = document.getElementById('send-as-ai-container');
                const chatInput = document.getElementById('bottom-ai-input');
                const sendAsAiInput = document.getElementById('admin-send-as-ai');

                if (sendAsAiInput) {
                    sendAsAiInput.addEventListener('change', (e) => {
                        const tbCb = document.getElementById('tb-admin-send-as-ai');
                        if (tbCb) tbCb.checked = e.target.checked;
                    });
                }

                pauseBtn.addEventListener('click', async () => {
                    const convId = typeof window.kothaGetActiveConvId === 'function' ? window.kothaGetActiveConvId() : null;
                    if (!convId) {
                        if (window.kothaToast) window.kothaToast('Please send or load a message first to establish conversation.');
                        return;
                    }

                    isPaused = !isPaused;
                    
                    try {
                        await fetch('/api/admin/impersonate/toggle-ai', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ conversationId: convId, paused: isPaused })
                        });
                    } catch (e) {
                        console.error('Failed to toggle AI pause', e);
                    }

                    const tbDot = document.getElementById('tb-ai-status-dot');
                    const tbText = document.getElementById('tb-ai-status-text');
                    const tbPause = document.getElementById('tb-admin-pause-ai-btn');
                    const tbSendAsAi = document.getElementById('tb-send-as-ai-container');

                    if (isPaused) {
                        if (statusDot) {
                            statusDot.classList.replace('bg-emerald-500', 'bg-orange-500');
                            statusDot.classList.replace('shadow-[0_0_8px_rgba(16,185,129,0.8)]', 'shadow-[0_0_8px_rgba(249,115,22,0.8)]');
                        }
                        if (statusText) statusText.innerText = 'AI PAUSED';
                        if (pauseBtn) {
                            pauseBtn.innerText = 'RESUME AI';
                            pauseBtn.classList.remove('bg-red-500/10', 'text-red-500', 'dark:text-red-400', 'hover:bg-red-500/20');
                            pauseBtn.classList.add('bg-emerald-500/20', 'text-emerald-400', 'hover:bg-emerald-500/30');
                        }
                        if (sendAsAiCont) sendAsAiCont.style.display = 'flex';

                        if (tbDot) {
                            tbDot.classList.replace('bg-emerald-500', 'bg-orange-500');
                            tbDot.classList.replace('shadow-[0_0_8px_rgba(16,185,129,0.8)]', 'shadow-[0_0_8px_rgba(249,115,22,0.8)]');
                        }
                        if (tbText) tbText.innerText = 'AI PAUSED';
                        if (tbPause) {
                            tbPause.innerText = 'RESUME AI';
                            tbPause.classList.replace('bg-red-500/10', 'bg-emerald-500/20');
                            tbPause.classList.replace('text-red-500', 'text-emerald-400');
                            tbPause.classList.replace('hover:bg-red-500/20', 'hover:bg-emerald-500/40');
                        }
                        if (tbSendAsAi) tbSendAsAi.style.display = 'flex';

                        if (chatInput) chatInput.placeholder = 'Send manually...';
                    } else {
                        if (statusDot) {
                            statusDot.classList.replace('bg-orange-500', 'bg-emerald-500');
                            statusDot.classList.replace('shadow-[0_0_8px_rgba(249,115,22,0.8)]', 'shadow-[0_0_8px_rgba(16,185,129,0.8)]');
                        }
                        if (statusText) statusText.innerText = 'AI ACTIVE';
                        if (pauseBtn) {
                            pauseBtn.innerText = 'PAUSE AI';
                            pauseBtn.classList.replace('bg-emerald-500/20', 'bg-red-500/20');
                            pauseBtn.classList.replace('text-emerald-400', 'text-red-400');
                            pauseBtn.classList.replace('hover:bg-emerald-500/40', 'hover:bg-red-500/40');
                        }
                        if (sendAsAiCont) sendAsAiCont.style.display = 'none';

                        if (tbDot) {
                            tbDot.classList.replace('bg-orange-500', 'bg-emerald-500');
                            tbDot.classList.replace('shadow-[0_0_8px_rgba(249,115,22,0.8)]', 'shadow-[0_0_8px_rgba(16,185,129,0.8)]');
                        }
                        if (tbText) tbText.innerText = 'AI ACTIVE';
                        if (tbPause) {
                            tbPause.innerText = 'PAUSE AI';
                            tbPause.classList.replace('bg-emerald-500/20', 'bg-red-500/10');
                            tbPause.classList.replace('text-emerald-400', 'text-red-500');
                            tbPause.classList.replace('hover:bg-emerald-500/40', 'hover:bg-red-500/20');
                        }
                        if (tbSendAsAi) tbSendAsAi.style.display = 'none';

                        if (chatInput) chatInput.placeholder = 'Type your message...';
                    }
                });
            }
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initDOM);
    } else {
        initDOM();
    }

    // Auth can resolve before or after deferred scripts. Render again once
    // the DOM is ready so the initial quota never depends on network speed.
    function kothaUpdateUpgradeVisibility() {
        window.renderKothaPlans?.();
    }
    window.kothaUpdateUpgradeVisibility = kothaUpdateUpgradeVisibility;

    function renderPlanBadge(user) {
        const badge = document.getElementById('compact-plan-badge');
        if (!badge) return;

        badge.classList.remove('hidden');
        const plan = (user && (user.effective_plan || user.plan)) || 'free';
        const isPro = (plan === 'paid' || plan === 'pro');

        const profilePlanName = document.getElementById('profile-plan-name');
        const profileUpgradeBtn = document.getElementById('profile-upgrade-btn');

        if (isPro) {
            badge.className = 'px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase border-none shadow-sm shrink-0 bg-gradient-to-r from-emerald-400 to-teal-500 text-white shadow-emerald-500/20';
            badge.innerHTML = `PRO ✦`;
            badge.title = 'Kotha Pro Active';
            badge.onclick = (e) => { if (e) e.stopPropagation(); };

            if (profilePlanName) profilePlanName.textContent = 'Kotha Pro ✦ Active';
            if (profileUpgradeBtn) profileUpgradeBtn.classList.add('hidden');
        } else if (plan === 'trial') {
            const remainingMs = (user.trial_expires_at || 0) - Date.now();
            const days = Math.max(0, Math.ceil(remainingMs / (1000 * 60 * 60 * 24)));
            badge.className = 'px-1.5 py-0.5 rounded text-[9px] font-semibold border shrink-0 cursor-pointer transition bg-emerald-700 hover:bg-emerald-600 text-white';
            badge.innerHTML = days > 0 ? `TRIAL · ${days}d left` : `TRIAL`;
            badge.title = 'Click badge to upgrade to Kotha Pro';
            badge.onclick = (e) => {
                if (e) e.stopPropagation();
                window.openUpgradeModal();
            };

            if (profilePlanName) profilePlanName.textContent = days > 0 ? `Free Trial (${days}d remaining)` : `Free Trial (Ending soon)`;
            if (profileUpgradeBtn) profileUpgradeBtn.classList.remove('hidden');
        } else if (plan === 'guest') {
            badge.className = 'px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase border-none shadow-sm shrink-0 cursor-pointer transition hover:scale-105 active:scale-95 bg-amber-500 hover:bg-amber-600 text-white';
            badge.innerHTML = `GUEST`;
            badge.title = 'Click badge to sign in and upgrade to Pro';
            badge.onclick = (e) => {
                if (e) e.stopPropagation();
                if (window.openAuthModal) window.openAuthModal('Sign in to save your chats and unlock Kotha Pro!');
                else window.openUpgradeModal();
            };

            if (profilePlanName) profilePlanName.textContent = 'Guest Preview Mode';
            if (profileUpgradeBtn) profileUpgradeBtn.classList.remove('hidden');
        } else {
            const isExpired = user && user.plan === 'trial';
            badge.className = isExpired
                ? 'px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase border-none shadow-sm shrink-0 cursor-pointer transition hover:scale-105 active:scale-95 bg-rose-500 hover:bg-rose-600 text-white'
                : 'px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase border-none shadow-sm shrink-0 cursor-pointer transition hover:scale-105 active:scale-95 bg-gray-800 hover:bg-gray-700 text-white dark:bg-gray-200 dark:text-gray-900 dark:hover:bg-gray-100';
            badge.innerHTML = isExpired ? `EXPIRED` : `FREE`;
            badge.title = isExpired ? 'Trial expired — Click badge to upgrade to Kotha Pro' : 'Free Plan — Click badge to upgrade to Kotha Pro';
            badge.onclick = (e) => {
                if (e) e.stopPropagation();
                window.openUpgradeModal();
            };

            if (profilePlanName) profilePlanName.textContent = isExpired ? 'Trial Expired' : 'Free Plan';
            if (profileUpgradeBtn) profileUpgradeBtn.classList.remove('hidden');
        }

        kothaUpdateUpgradeVisibility();
    }
})();
