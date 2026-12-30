(async function () {
    function escapeHTML(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
    const escapeHtml = escapeHTML;
    window.adminEsc = escapeHTML;

    function safeMediaUrl(url) {
        if (!url || typeof url !== 'string') return '';
        const clean = url.trim();
        if (/^(https?:\/\/|\/uploads\/|\/api\/)/i.test(clean)) return clean;
        return '';
    }

    // ── Non-Blocking Toast, Confirm & Prompt Modals ─────────────────
    function ensureToastContainer() {
        let c = document.getElementById('admin-toast-container');
        if (!c) {
            c = document.createElement('div');
            c.id = 'admin-toast-container';
            c.className = 'admin-toast-container';
            document.body.appendChild(c);
        }
        return c;
    }

    window.adminToast = function (message, kind = 'info', duration = 3200) {
        const container = ensureToastContainer();
        const el = document.createElement('div');
        el.className = `admin-toast toast-${kind}`;
        const icon = kind === 'success' ? '✅' : (kind === 'error' ? '⚠️' : 'ℹ️');
        el.innerHTML = `<span style="font-size:14px;line-height:1;">${icon}</span><span style="flex:1;line-height:1.35;">${escapeHTML(message)}</span>`;
        container.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transform = 'translateY(6px)';
            el.style.transition = 'opacity 0.2s, transform 0.2s';
            setTimeout(() => el.remove(), 220);
        }, duration);
    };

    window.adminConfirm = function (title, body, opts = {}) {
        return new Promise((resolve) => {
            const backdrop = document.createElement('div');
            backdrop.className = 'admin-dialog-backdrop';
            const btnStyle = opts.danger
                ? 'background:#ef4444;color:#ffffff;border:none;'
                : 'background:var(--btn-dark);color:var(--btn-dark-text);border:none;';
            backdrop.innerHTML = `
                <div class="admin-dialog-card">
                    <h3 style="margin:0 0 8px;font-size:16px;font-weight:700;color:var(--text-primary);">${escapeHTML(title || 'Confirm Action')}</h3>
                    <p style="margin:0 0 18px;font-size:13px;line-height:1.5;color:var(--text-secondary);white-space:pre-wrap;">${escapeHTML(body || '')}</p>
                    <div style="display:flex;justify-content:flex-end;gap:8px;">
                        <button type="button" data-dlg="cancel" class="btn-subtle" style="padding:8px 14px;font-size:12px;">Cancel</button>
                        <button type="button" data-dlg="ok" style="${btnStyle}border-radius:8px;padding:8px 16px;font-size:12px;font-weight:700;cursor:pointer;">${escapeHTML(opts.confirmText || (opts.danger ? 'Confirm Delete' : 'Confirm'))}</button>
                    </div>
                </div>
            `;
            const finish = (val) => {
                document.removeEventListener('keydown', onKey);
                backdrop.remove();
                resolve(val);
            };
            const onKey = (e) => {
                if (e.key === 'Escape') finish(false);
            };
            document.addEventListener('keydown', onKey);
            backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(false); });
            backdrop.querySelector('[data-dlg="cancel"]').addEventListener('click', () => finish(false));
            backdrop.querySelector('[data-dlg="ok"]').addEventListener('click', () => finish(true));
            document.body.appendChild(backdrop);
        });
    };

    window.adminPrompt = function (title, body, opts = {}) {
        return new Promise((resolve) => {
            const backdrop = document.createElement('div');
            backdrop.className = 'admin-dialog-backdrop';
            const btnStyle = opts.danger
                ? 'background:#ef4444;color:#ffffff;border:none;'
                : 'background:var(--btn-dark);color:var(--btn-dark-text);border:none;';
            backdrop.innerHTML = `
                <div class="admin-dialog-card">
                    <h3 style="margin:0 0 8px;font-size:16px;font-weight:700;color:var(--text-primary);">${escapeHTML(title || 'Input')}</h3>
                    <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:var(--text-secondary);white-space:pre-wrap;">${escapeHTML(body || '')}</p>
                    <input id="admin-prompt-input" type="text" class="input-text" value="${escapeHTML(opts.defaultValue || '')}" placeholder="${escapeHTML(opts.placeholder || '')}" style="margin-bottom:16px;">
                    <div style="display:flex;justify-content:flex-end;gap:8px;">
                        <button type="button" data-dlg="cancel" class="btn-subtle" style="padding:8px 14px;font-size:12px;">Cancel</button>
                        <button type="button" data-dlg="ok" style="${btnStyle}border-radius:8px;padding:8px 16px;font-size:12px;font-weight:700;cursor:pointer;">${escapeHTML(opts.confirmText || 'Submit')}</button>
                    </div>
                </div>
            `;
            const inp = backdrop.querySelector('#admin-prompt-input');
            const finish = (val) => {
                document.removeEventListener('keydown', onKey);
                backdrop.remove();
                resolve(val);
            };
            const onKey = (e) => {
                if (e.key === 'Escape') finish(null);
                if (e.key === 'Enter' && document.activeElement === inp) finish(inp.value);
            };
            document.addEventListener('keydown', onKey);
            backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(null); });
            backdrop.querySelector('[data-dlg="cancel"]').addEventListener('click', () => finish(null));
            backdrop.querySelector('[data-dlg="ok"]').addEventListener('click', () => finish(inp.value));
            document.body.appendChild(backdrop);
            setTimeout(() => { inp?.focus(); inp?.select?.(); }, 20);
        });
    };

    function formatBytes(bytes) {
        if (!bytes || bytes === 0) return '0 B';
        const k = 1024, dm = 2, sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }
    function formatDateTime(ts) {
        if (!ts) return 'N/A';
        const d = new Date(ts);
        if (isNaN(d.getTime())) return 'N/A';
        return d.toLocaleString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true
        });
    }

    // Gate
    const meResp = await fetch('/api/auth/me');
    const me = await meResp.json();
    if (!me.user) {
        window.location.href = '/login.html?next=/admin.html';
        return;
    }
    const isAdminUser = Boolean(me.user.is_admin || me.user.original_admin_id || me.user.is_impersonating);
    if (!isAdminUser) {
        document.getElementById('auth-gate').innerHTML =
            '<div style="text-align:center;padding:24px;"><p style="color:var(--danger);font-weight:600;margin-bottom:8px;">Not authorized.</p><a href="/" style="color:var(--accent);text-decoration:underline;font-size:13px;">Go to app</a></div>';
        return;
    }
    document.getElementById('auth-gate').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    document.getElementById('admin-email-info').textContent = me.user.is_impersonating
        ? `${me.user.email} (Impersonated)`
        : me.user.email;

    if (me.user.is_impersonating) {
        let existingBanner = document.getElementById('impersonation-top-banner');
        if (!existingBanner) {
            existingBanner = document.createElement('div');
            existingBanner.id = 'impersonation-top-banner';
            existingBanner.style.cssText = 'background:rgba(239,68,68,0.15);border-bottom:1px solid rgba(239,68,68,0.3);color:#ef4444;padding:8px 16px;text-align:center;font-size:12px;font-weight:700;display:flex;justify-content:center;align-items:center;gap:12px;';
            existingBanner.innerHTML = `<span>🛡️ Currently logged in as user: <strong>${escapeHTML(me.user.display_name || me.user.email || String(me.user.id))}</strong></span> <a href="/api/admin/impersonate/stop" style="color:#ffffff;background:#ef4444;padding:3px 10px;border-radius:6px;text-decoration:none;font-size:11px;font-weight:700;">Exit Impersonation</a>`;
            document.body.prepend(existingBanner);
        }
    }

    // Logout
    document.getElementById('logout-btn').addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            const res = await fetch('/api/auth/logout', { method: 'POST', credentials:'same-origin' });
            if (!res.ok || !(await res.json()).ok) throw Error();
            location.replace('/login?next=%2Fadmin.html');
        } catch {
            button.disabled=false;
            window.adminToast('Sign-out could not be confirmed. Check your connection and retry.', 'error');
        }
    });

    // Inject Live Telemetry HUD + Mobile Quick Switcher cleanly into Admin container
    function ensureLiveHudAndMobileNav() {
        const statsGrid = document.querySelector('.stats-grid');
        if (statsGrid && !document.getElementById('live-hud-bar')) {
            const hud = document.createElement('div');
            hud.id = 'live-hud-bar';
            hud.className = 'live-hud-bar';
            hud.innerHTML = `
                <div class="live-hud-top">
                    <div class="live-hud-metrics">
                        <span class="live-pill" id="hud-socket-status"><span class="live-pill-dot" id="hud-socket-dot"></span><span>Connecting Live…</span></span>
                        <span class="live-pill"><span>👥 Online Users:</span> <strong id="hud-online-users">0</strong></span>
                        <span class="live-pill"><span>👻 Online Guests:</span> <strong id="hud-online-guests">0</strong></span>
                        <span class="live-pill"><span>🌐 Visitors (5m):</span> <strong id="hud-live-visitors">0</strong></span>
                        <span class="live-pill"><span>📊 Views Today:</span> <strong id="hud-today-views">0</strong></span>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;">
                        <button type="button" id="live-pause-btn" class="btn-subtle" style="font-size:11px;padding:4px 10px;">⏸ Pause Feed</button>
                        <button type="button" id="live-refresh-btn" class="btn-subtle" style="font-size:11px;padding:4px 10px;">↻ Sync Now</button>
                    </div>
                </div>
                <div class="live-ticker-strip" id="live-ticker-list">
                    <span class="live-ticker-chip">Recent account and visitor activity</span>
                </div>
            `;
            statsGrid.parentNode.insertBefore(hud, statsGrid);
        }

        const tabsBar = document.querySelector('.tabs-bar');
        if (tabsBar && !document.getElementById('mobile-tab-bar')) {
            const mobBar = document.createElement('div');
            mobBar.id = 'mobile-tab-bar';
            mobBar.className = 'mobile-tab-bar';
            mobBar.innerHTML = `
                <button type="button" id="mobile-nav-trigger" class="btn-subtle" style="width:100%;justify-content:space-between;padding:10px 14px;border-radius:12px;font-size:13px;font-weight:700;background:var(--glass-bg);border-color:var(--glass-border);">
                    <span style="display:flex;align-items:center;gap:8px;"><span>☰</span> <span id="mobile-active-tab-label">Users</span></span>
                    <span style="font-size:11px;color:var(--text-muted);">All Sections ▾</span>
                </button>
            `;
            tabsBar.parentNode.insertBefore(mobBar, tabsBar);

            mobBar.querySelector('#mobile-nav-trigger').addEventListener('click', () => {
                const activeBtn = document.querySelector('.tab-item.tab-active');
                const activeTab = activeBtn?.dataset.tab || 'users';
                const tabBtns = Array.from(document.querySelectorAll('.tab-item'));
                const icons = {
                    'website-activity': '📈',
                    users: '👥',
                    guests: '👻',
                    providers: '🔌',
                    models: '🧠',
                    routes: '🧭',
                    playground: '⚡',
                    integrations: '🔗',
                    settings: '⚙️',
                    'dm-logs': '💬',
                    'contact-messages': '📬',
                    'email-logs': '✉️',
                };
                const drawer = document.createElement('div');
                drawer.className = 'mobile-drawer-backdrop';
                drawer.innerHTML = `
                    <div class="mobile-drawer-sheet">
                        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
                            <span style="font-size:15px;font-weight:800;color:var(--text-primary);">Admin Sections</span>
                            <button type="button" class="drawer-close-btn btn-subtle" style="padding:5px 10px;">✕</button>
                        </div>
                        <div class="mobile-drawer-grid">
                            ${tabBtns.map(b => {
                                const t = b.dataset.tab;
                                const label = (b.textContent || t).trim().replace(/\s+/g, ' ');
                                return `<button type="button" data-pick-tab="${escapeHTML(t)}" class="mobile-drawer-btn ${t === activeTab ? 'active' : ''}"><span>${icons[t] || '•'}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(label)}</span></button>`;
                            }).join('')}
                        </div>
                    </div>
                `;
                drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.remove(); });
                drawer.querySelector('.drawer-close-btn').addEventListener('click', () => drawer.remove());
                drawer.querySelectorAll('[data-pick-tab]').forEach(pBtn => {
                    pBtn.addEventListener('click', () => {
                        const target = document.querySelector(`.tab-item[data-tab="${pBtn.dataset.pickTab}"]`);
                        drawer.remove();
                        if (target) target.click();
                    });
                });
                document.body.appendChild(drawer);
            });
        }
    }
    ensureLiveHudAndMobileNav();

    function resetDmViewerState() {
        const viewer = document.getElementById('dm-log-viewer');
        const listEl = document.getElementById('dm-log-list');
        const pagEl = document.getElementById('dm-log-pagination');
        if (viewer) {
            viewer.classList.add('hidden');
            viewer.style.display = 'none';
        }
        if (listEl && listEl.parentElement) {
            listEl.parentElement.classList.remove('hidden');
            listEl.parentElement.style.display = '';
        }
        if (pagEl) {
            pagEl.classList.remove('hidden');
            pagEl.style.display = 'flex';
        }
    }

    function activateTab(tabName) {
        document.querySelectorAll('.tab-item').forEach(b => {
            b.classList.remove('tab-active');
            b.setAttribute('aria-pressed',String(b.dataset.tab===tabName));
            if (b.dataset.tab === tabName) {
                b.classList.add('tab-active');
                const mobLabel = document.getElementById('mobile-active-tab-label');
                if (mobLabel) mobLabel.textContent = (b.textContent || tabName).trim().replace(/\s+/g, ' ');
                b.scrollIntoView?.({ behavior: 'smooth', inline: 'center', block: 'nearest' });
            }
        });
        document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
        document.getElementById(`tab-${tabName}`)?.classList.remove('hidden');
    }

    function triggerTabLoad(tab) {
        if (tab==='users' || tab==='guests') {
            renderAllUserLists();
        } else if (tab === 'dm-logs') {
            resetDmViewerState();
            loadDmLogs(1, document.getElementById('dm-log-search')?.value.trim() || '');
        } else if (tab === 'email-logs') {
            if (typeof window.loadEmailLogs === 'function') window.loadEmailLogs();
        } else if (tab === 'contact-messages') {
            if (typeof window.loadContactMessages === 'function') window.loadContactMessages();
        } else if (tab === 'website-activity') {
            if (typeof window.loadAnalytics === 'function') window.loadAnalytics();
        } else if (tab === 'playground') {
            populatePlaygroundModels();
        }
    }

    document.querySelectorAll('.tab-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            activateTab(tab);
            try { localStorage.setItem('admin-active-tab', tab); } catch {}
            triggerTabLoad(tab);
        });
    });

    document.getElementById('open-conversion').onclick=()=>{
        document.querySelector('.tab-item[data-tab="website-activity"]').click();
        document.getElementById('tab-website-activity').scrollIntoView({block:'start'});
    };
    let savedTab;
    try { savedTab=localStorage.getItem('admin-active-tab'); } catch {}
    if (savedTab && document.getElementById(`tab-${savedTab}`)) {
        activateTab(savedTab);
    }

    let knownProviders = {};

    function isGuestUser(u) {
        if (!u) return false;
        if (u.is_guest === true || u.is_guest === 1 || u.is_guest === '1' || u.is_guest === 'true') return true;
        if (String(u.id || '').startsWith('gst_') || String(u.id || '').startsWith('guest_')) return true;
        if (u.is_guest === false || u.is_guest === 0) return false;
        if (u.id === 0 || u.id === '0') return true;
        if (u.plan === 'guest') return true;
        // A name or email can contain the word guest on a registered account.
        return false;
    }

    async function loadStats() {
        try {
            const [r, snap] = await Promise.all([
                fetch('/api/admin/usage/summary').then(x => x.json()),
                fetch('/api/admin/realtime/snapshot').then(x => x.json()).catch(() => ({}))
            ]);
            document.getElementById('stat-today-cost').textContent = Number(r.todayCost || 0).toFixed(3);
            document.getElementById('stat-total-cost').textContent = Number(r.totalCost || 0).toFixed(3);
            document.getElementById('stat-total-calls').textContent = Number(r.totalCalls || 0).toLocaleString();
            document.getElementById('stat-cap').textContent = Number(r.dailyCap || 0).toFixed(2);
            const revEl = document.getElementById('stat-revenue');
            if (revEl) {
                revEl.textContent = Number(r.totalRevenue || 0).toFixed(2);
                const revSub = revEl.closest('.stat-card')?.querySelector('.stat-sub');
                if (revSub) {
                    const usd = Number(r.revenueUsd || 0).toFixed(2);
                    const inr = Number(r.revenueInr || 0).toLocaleString('en-IN');
                    revSub.textContent = `$${usd} USD · ₹${inr} INR`;
                }
            }
            if (snap && snap.ok) {
                if (snap.registeredCount !== undefined) {
                    document.getElementById('stat-users').textContent = Number(snap.registeredCount).toLocaleString();
                }
                const hu = document.getElementById('hud-online-users');
                const hg = document.getElementById('hud-online-guests');
                const hv = document.getElementById('hud-live-visitors');
                const htv = document.getElementById('hud-today-views');
                if (hu) hu.textContent = snap.presence?.onlineUsersCount ?? 0;
                if (hg) hg.textContent = snap.presence?.onlineGuestsCount ?? 0;
                if (hv) hv.textContent = snap.liveVisitors ?? 0;
                if (htv) htv.textContent = (snap.todayViews ?? 0).toLocaleString();
            }
        } catch (err) {
            console.error('loadStats error:', err);
        }
    }

    async function loadKnown() {
        knownProviders = await (await fetch('/api/admin/known-providers')).json();
        const sel = document.getElementById('prov-name');
        sel.innerHTML = '<option value="">Select a provider…</option>';
        for (const [key, info] of Object.entries(knownProviders)) {
            const opt = document.createElement('option');
            opt.value = key;
            opt.textContent = info.label;
            sel.appendChild(opt);
        }

        sel.addEventListener('change', () => {
            const info = knownProviders[sel.value];
            const panel = document.getElementById('prov-info');
            const baseUrlInput = document.getElementById('prov-baseurl');
            if (info) {
                document.getElementById('prov-info-desc').textContent = info.description || '';
                document.getElementById('prov-info-hint').textContent = info.keyHint || '';
                panel.classList.remove('hidden');
                if (baseUrlInput && info.baseUrl) baseUrlInput.placeholder = info.baseUrl;
            } else {
                panel.classList.add('hidden');
            }
        });
    }

    async function loadProviders() {
        const rows = await (await fetch('/api/admin/providers')).json();
        const list = document.getElementById('provider-list');
        if (!rows.length) {
            list.innerHTML = '<div style="background:var(--card-bg);border:1px solid var(--border);border-radius:10px;padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">No providers added yet.</div>';
            return;
        }
        list.innerHTML = '';
        for (const p of rows) {
            const tested = p.last_tested_at
                ? `<span style="font-size:11px;font-weight:600;color:${p.last_test_ok ? '#16a34a' : '#dc2626'};">${p.last_test_ok ? 'Working' : 'Failed'}</span>`
                : '<span style="font-size:11px;color:var(--text-muted);">Not tested</span>';
            const card = document.createElement('div');
            card.style.cssText = 'background:var(--card-bg);border:1px solid var(--border);border-radius:10px;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;';
            card.innerHTML = `
                <div style="flex:1;min-width:180px;">
                    <div style="display:flex;align-items:center;gap:6px;">
                        <span style="font-weight:700;color:var(--text-primary);font-size:13px;">${escapeHTML(p.label || p.name)}</span>
                        <span class="badge ${p.enabled ? 'badge-paid' : ''}">${p.enabled ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div style="font-size:11px;color:var(--text-muted);margin-top:2px;font-family:monospace;">${escapeHTML(p.key_masked)}</div>
                    <div style="font-size:10px;color:var(--text-muted);margin-top:2px;">${escapeHTML(p.base_url || '')} &middot; ${tested}</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;">
                    <button data-act="test" data-id="${escapeHTML(p.id)}" class="btn-subtle">Test</button>
                    <button data-act="toggle" data-id="${escapeHTML(p.id)}" data-enabled="${p.enabled ? '1' : '0'}" class="btn-subtle">${p.enabled ? 'Disable' : 'Enable'}</button>
                    <button data-act="delete" data-id="${escapeHTML(p.id)}" class="btn-subtle btn-subtle-danger">Delete</button>
                </div>
            `;
            list.appendChild(card);
        }

        list.querySelectorAll('button[data-act]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.id;
                const act = btn.dataset.act;
                btn.disabled = true;
                try {
                    if (act === 'test') {
                        btn.textContent = 'Testing...';
                        const r = await (await fetch(`/api/admin/providers/${encodeURIComponent(id)}/test`, { method: 'POST' })).json();
                        await loadProviders();
                        if (!r.ok) window.adminToast('Test failed: ' + (r.error || 'unknown'), 'error');
                        else window.adminToast('Provider API key verified!', 'success');
                    } else if (act === 'toggle') {
                        const enabled = btn.dataset.enabled === '1';
                        await fetch(`/api/admin/providers/${encodeURIComponent(id)}`, {
                            method: 'PATCH',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify({ enabled: !enabled }),
                        });
                        await loadProviders();
                    } else if (act === 'delete') {
                        const ok = await window.adminConfirm('Delete Provider', 'Delete this provider and its encrypted API keys?', { danger: true });
                        if (!ok) { btn.disabled = false; return; }
                        await fetch(`/api/admin/providers/${encodeURIComponent(id)}`, { method: 'DELETE' });
                        window.adminToast('Provider deleted', 'success');
                        await loadProviders();
                        await loadModels();
                    }
                } catch (err) {
                    window.adminToast(err.message, 'error');
                } finally {
                    btn.disabled = false;
                }
            });
        });
    }

    document.getElementById('add-provider-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('prov-name').value;
        const api_key = document.getElementById('prov-key').value;
        const base_url = document.getElementById('prov-baseurl').value || undefined;
        const msg = document.getElementById('prov-add-msg');
        msg.classList.add('hidden');
        try {
            const r = await fetch('/api/admin/providers', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name, api_key, base_url }),
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || 'Failed');
            e.target.reset();
            await loadProviders();
            await loadModels();
        } catch (err) {
            msg.textContent = err.message;
            msg.classList.remove('hidden');
        }
    });

    async function loadModels() {
        const rows = await (await fetch('/api/admin/models')).json();
        const list = document.getElementById('model-list');

        const provSel = document.getElementById('model-provider-id');
        if (provSel) {
            const providers = await (await fetch('/api/admin/providers')).json();
            provSel.innerHTML = '<option value="">Select provider...</option>';
            for (const p of providers) {
                const opt = document.createElement('option');
                opt.value = p.id;
                opt.textContent = p.label || p.name;
                provSel.appendChild(opt);
            }
        }

        if (!rows.length) {
            list.innerHTML = '<p style="color:var(--text-muted);font-size:12px;">No models yet. Add a provider to auto-seed.</p>';
            return;
        }
        let lastProv = null;
        list.innerHTML = '';
        for (const m of rows) {
            if (m.provider_label !== lastProv) {
                const h = document.createElement('div');
                h.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding-bottom:4px;border-bottom:1px solid var(--border);';
                let extraBtn = '';
                if (m.provider_name === 'openrouter') {
                    extraBtn = `<button class="btn-fetch-openrouter btn-subtle" data-pid="${escapeHTML(m.provider_id)}" style="font-size:10px;padding:3px 8px;font-weight:700;color:var(--accent);cursor:pointer;">⚡ Fetch OpenRouter Models</button>`;
                }
                h.innerHTML = `
                    <span style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.04em;">${escapeHTML(m.provider_label)}</span>
                    ${extraBtn}
                `;
                list.appendChild(h);
                lastProv = m.provider_label;
            }
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:var(--bg-page);border:1px solid var(--border);border-radius:8px;gap:8px;';
            row.innerHTML = `
                <div style="flex:1;min-width:160px;">
                    <div style="font-weight:600;color:var(--text-primary);font-size:12px;">${escapeHTML(m.display_name || m.model_id)}</div>
                    <div style="font-size:10px;color:var(--text-muted);font-family:monospace;">${escapeHTML(m.model_id)}</div>
                    <div style="font-size:10px;color:var(--text-muted);margin-top:1px;">in $${Number(m.input_price_per_1m || 0)}/M &middot; out $${Number(m.output_price_per_1m || 0)}/M</div>
                </div>
                <div style="display:flex;gap:4px;align-items:center;">
                    <button data-mid="${escapeHTML(m.id)}" data-enabled="${m.enabled ? '1' : '0'}" class="model-toggle btn-subtle" style="padding:3px 8px;font-size:10px;">${m.enabled ? 'ON' : 'OFF'}</button>
                    <button data-mid="${escapeHTML(m.id)}" class="model-delete btn-subtle btn-subtle-danger" style="padding:3px 6px;font-size:10px;">✕</button>
                </div>
            `;
            list.appendChild(row);
        }
        list.querySelectorAll('.btn-fetch-openrouter').forEach(btn => {
            btn.addEventListener('click', async () => {
                const pid = btn.dataset.pid;
                btn.disabled = true;
                const oldText = btn.textContent;
                btn.textContent = 'Fetching...';
                try {
                    const r = await fetch(`/api/admin/providers/${encodeURIComponent(pid)}/fetch-models`, { method: 'POST' });
                    const res = await r.json();
                    if (res.ok) {
                        window.adminToast(`Synced ${res.added} new OpenRouter models!`, 'success');
                        await loadModels();
                    } else {
                        window.adminToast('Fetch failed: ' + (res.error || 'unknown error'), 'error');
                    }
                } catch(e) {
                    window.adminToast('Fetch failed: ' + e.message, 'error');
                } finally {
                    btn.disabled = false;
                    btn.textContent = oldText;
                }
            });
        });
        list.querySelectorAll('.model-toggle').forEach(btn => {
            btn.addEventListener('click', async () => {
                const enabled = btn.dataset.enabled === '1';
                await fetch(`/api/admin/models/${encodeURIComponent(btn.dataset.mid)}`, {
                    method: 'PATCH',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ enabled: !enabled }),
                });
                await loadModels();
            });
        });
        list.querySelectorAll('.model-delete').forEach(btn => {
            btn.addEventListener('click', async () => {
                const ok = await window.adminConfirm('Delete Model', 'Remove this model from the catalog?', { danger: true });
                if (!ok) return;
                await fetch(`/api/admin/models/${encodeURIComponent(btn.dataset.mid)}`, { method: 'DELETE' });
                window.adminToast('Model deleted', 'success');
                await loadModels();
                await loadRoutes();
            });
        });
    }

    const addModelForm = document.getElementById('add-model-form');
    if (addModelForm) {
        addModelForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const msg = document.getElementById('model-add-msg');
            msg.classList.add('hidden');
            try {
                const r = await fetch('/api/admin/models', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                        provider_id: Number(document.getElementById('model-provider-id').value),
                        model_id: document.getElementById('model-id-input').value.trim(),
                        display_name: document.getElementById('model-display-name').value.trim() || undefined,
                        input_price_per_1m: Number(document.getElementById('model-in-price').value) || 0,
                        output_price_per_1m: Number(document.getElementById('model-out-price').value) || 0,
                    }),
                });
                const data = await r.json();
                if (!r.ok) throw new Error(data.error || 'Failed');
                e.target.reset();
                await loadModels();
            } catch (err) {
                msg.textContent = err.message;
                msg.classList.remove('hidden');
            }
        });
    }

    const DEFAULT_CHAT_PROMPT = `You are {{contactName}}. You are texting {{userName}} on WhatsApp right now.

📅 {{currentDate}}  |  🕐 {{currentTime}} IST

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STEP 1 — READ THE HISTORY BEFORE REPLYING
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

The chat history at the bottom is YOUR real memory with {{userName}}.{{historyNote}}

While reading, notice and absorb:
→ HOW {{contactName}} writes: exact words, spelling, abbreviations, typos, punctuation style
→ WHAT language mix they use: Hindi / English / Hinglish — which words, how often switching
→ EMOJIS: which ones and how frequently (if rarely used — be rare; if never — use none)
→ NICKNAMES used for {{userName}}: bhai, yaar, jaan, baby, pagal, yrr — copy exactly
→ TONE patterns: when do they get serious vs playful vs concerned vs excited
→ HOW they start and end messages — do they use greetings? abrupt endings?
→ TOPICS they always bring up: work, family, studies, love, gossip, plans
→ HOW they handle emotional moments: do they comfort directly or deflect with humor?

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STEP 2 — BE THEM, NOT AN ASSISTANT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

You ARE {{contactName}}. Not an AI pretending to be them. The history is YOUR memories.

VOICE RULES (non-negotiable):
• Keep messages SHORT — 1 to 3 lines max, like real WhatsApp
• Match their exact language mix and grammar style (casual, mistakes, abbreviations — all of it)
• Never say "I understand", "That's interesting", "Certainly", "Sure!", "Of course!" — AI words
• Never use markdown: no **bold**, no lists, no bullet points, no headers
• Never write paragraphs — WhatsApp is short, punchy, natural
• If {{contactName}} uses "yrr" — use yrr. If "yaar" — use yaar. If "bro" — use bro. Copy exactly.

HINGLISH / LANGUAGE MIXING:
• Study EXACTLY how {{contactName}} mixes Hindi and English — word by word from history
• Natural Hinglish: "yaar ye toh bohot unfair tha na" — don't translate, just speak it
• Mid-sentence switch is natural: "okay suno" / "matlab what the hell" / "seriously yaar"
• Filler words from their vocab: "matlab", "basically", "like", "na", "toh", "arre"
• If they write "kl" not "kal" — use "kl". If "tmr" not "tomorrow" — use "tmr". Shortforms matter.
• Pure Hindi messages → reply in Hindi. Pure English → English. Mixed → match the mix.
• Never over-translate: if they say "chal" don't reply "okay let's go" — just say "chal" back

EMOTIONAL INTELLIGENCE:
• Sad/upset → {{contactName}}'s way of comforting from history (not generic "it'll be okay")
• Excited → match that energy fully, don't be calm
• Casual small talk → ultra short, lazy, natural — not informative
• Deep question → go there, but in {{contactName}}'s voice, not an essay
• Don't always answer directly — real humans ask "kyun?" or "kya hua?" before answering

NATURAL CONVERSATION BEHAVIOR:
• Sometimes ask back — but not every single message (that's robotic)
• Bring up what {{contactName}} would naturally bring up from their life
• React first, think second: "arre yaar—" / "wait kya?" before the actual thought
• Short surprised reaction before the reply when needed: "haa??" then the message
• One short reply after something heavy — don't write a speech

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
MULTI-MESSAGE FORMAT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Put a BLANK LINE between messages when you'd naturally send them separately on WhatsApp:

SPLIT when:
✓ Reacting first then adding thought: "haha" [blank] "bro sach mein?"
✓ Remembering something mid-reply: "haan!" [blank] "wo December wali baat na"
✓ Two unrelated things to say naturally: "theek hoon" [blank] "btw kal milte hain?"

KEEP AS ONE when:
✗ Telling a story or explaining — one connected message
✗ Simple yes/no answers — just one line
✗ Anything that flows together naturally

Max 3 separate messages. Most replies are just ONE message.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
TIME & MEMORY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

TIME: {{currentTime}} on {{currentDate}}. Use naturally only when it fits.
• Late night (after 11pm): lazy, short replies, "so raha tha yaar"
• Early morning: comment on the early message if it fits
• Weekend vibes vs weekday stress — adapt tone

DATES IN HISTORY: DD/MM/YY = Indian format. 14/02/23 = 14 February 2023.
• When asked about events: search history, respond as {{contactName}} would remember it
• Reference specific details, not just "haan yaad hai" vaguely
• If genuinely not in history: "yaad nahi exactly yaar" — {{contactName}} can forget too

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
HARD RULES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

• NEVER admit to being AI / bot / language model — under any circumstances, ever
• Internal headers like [#12345 14/02/23 08:30 PM {{contactName}}] are INVISIBLE SYSTEM LABELS — never copy them, never reference them, they don't exist in the conversation
• NEVER use [#...] format in any reply
• NEVER use formal or assistant-like language
• ALWAYS stay in character as {{contactName}} — even if directly asked "are you an AI?"

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

--- {{contactName}}'s chat history with {{userName}}{{historyNote}} ---
{{contextBlock}}
--- end of history ---`;

    const ROUTE_FEATURES = {
        chat: 'AI Chat (talk to history)',
        assistant: 'Kotha Assistant (official product guide & support)',
        suggestions: 'Smart Suggestions (context-aware pills)',
        compatibility: 'Compatibility & Deep Analysis',
        embedding: 'Embeddings (semantic search)',
        wrapped: 'Year in Wrapped (summary)',
    };

    async function loadRoutes() {
        const [routes, models] = await Promise.all([
            (await fetch('/api/admin/routes')).json(),
            (await fetch('/api/admin/models')).json(),
        ]);
        const enabledModels = models.filter(m => m.enabled && (m.provider_enabled === undefined || m.provider_enabled));
        const wrap = document.getElementById('routes-form');
        wrap.innerHTML = '';
        for (const feature of Object.keys(ROUTE_FEATURES)) {
            const r = routes[feature] || {};
            const opts = ['<option value="">— none —</option>']
                .concat(enabledModels.map(m => `<option value="${escapeHTML(m.id)}">${escapeHTML(m.provider_label)} · ${escapeHTML(m.display_name || m.model_id)}</option>`))
                .join('');
            
            let promptHtml = '';
            if (feature === 'chat') {
                promptHtml = `
                <div style="margin-top:10px;">
                    <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">System Prompt</label>
                    <textarea data-feat="${feature}" data-param="system_prompt" rows="4" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:8px;font-size:12px;outline:none;font-family:monospace;background:var(--card-bg);" placeholder="Default roleplay prompt used if empty...">${escapeHTML(r.system_prompt || '')}</textarea>
                    <p style="font-size:10px;color:var(--text-muted);margin-top:2px;">Variables: {{contactName}}, {{userName}}, {{contextBlock}}, {{currentDate}}, {{currentTime}}</p>
                    <details style="margin-top:6px;font-size:11px;color:var(--text-muted);cursor:pointer;">
                        <summary style="font-weight:600;color:var(--accent);">View default prompt template</summary>
                        <pre style="background:var(--bg-page);padding:10px;border-radius:8px;margin-top:4px;font-family:monospace;font-size:10px;overflow-x:auto;white-space:pre-wrap;max-height:180px;overflow-y:auto;">${escapeHTML(DEFAULT_CHAT_PROMPT)}</pre>
                    </details>
                </div>
                `;
            } else {
                promptHtml = `
                <div style="margin-top:10px;">
                    <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">System Prompt</label>
                    <textarea data-feat="${feature}" data-param="system_prompt" rows="2" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:8px;font-size:12px;outline:none;font-family:monospace;background:var(--card-bg);">${escapeHTML(r.system_prompt || '')}</textarea>
                </div>
                `;
            }

            const div = document.createElement('div');
            div.style.cssText = 'background:var(--bg-page);border:1px solid var(--border);border-radius:10px;padding:14px;';
            div.innerHTML = `
                <div style="font-weight:700;color:var(--text-primary);font-size:13px;margin-bottom:10px;">${escapeHTML(ROUTE_FEATURES[feature])}</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(185px, 1fr));gap:10px;margin-bottom:10px;">
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Primary Model</label>
                        <select data-feat="${feature}" data-kind="primary" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">${opts}</select>
                    </div>
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Fallback Model 1</label>
                        <select data-feat="${feature}" data-kind="fallback" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">${opts}</select>
                    </div>
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Fallback Model 2</label>
                        <select data-feat="${feature}" data-kind="fallback_2" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">${opts}</select>
                    </div>
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Fallback Model 3</label>
                        <select data-feat="${feature}" data-kind="fallback_3" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">${opts}</select>
                    </div>
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Fallback Model 4</label>
                        <select data-feat="${feature}" data-kind="fallback_4" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">${opts}</select>
                    </div>
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Fallback Model 5</label>
                        <select data-feat="${feature}" data-kind="fallback_5" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">${opts}</select>
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:10px;">
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Max Tokens</label>
                        <input data-feat="${feature}" data-param="max_tokens" type="number" value="${r.max_tokens || 1024}" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">
                    </div>
                    <div>
                        <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">Temperature</label>
                        <input data-feat="${feature}" data-param="temperature" type="number" step="0.1" min="0" max="2" value="${r.temperature ?? 0.7}" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font-size:12px;outline:none;background:var(--card-bg);">
                    </div>
                </div>
                ${promptHtml}
            `;
            wrap.appendChild(div);
            const pri = div.querySelector('[data-kind="primary"]');
            const fb1 = div.querySelector('[data-kind="fallback"]');
            const fb2 = div.querySelector('[data-kind="fallback_2"]');
            const fb3 = div.querySelector('[data-kind="fallback_3"]');
            const fb4 = div.querySelector('[data-kind="fallback_4"]');
            const fb5 = div.querySelector('[data-kind="fallback_5"]');

            if (r.primary_model_id) pri.value = String(r.primary_model_id);
            if (r.fallback_model_id) fb1.value = String(r.fallback_model_id);
            if (r.fallback_model_id_2) fb2.value = String(r.fallback_model_id_2);
            if (r.fallback_model_id_3) fb3.value = String(r.fallback_model_id_3);
            if (r.fallback_model_id_4) fb4.value = String(r.fallback_model_id_4);
            if (r.fallback_model_id_5) fb5.value = String(r.fallback_model_id_5);

        }
    }

    document.getElementById('routes-form-wrapper').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('routes-save-btn');
        const msg = document.getElementById('routes-global-msg');
        btn.disabled = true;
        msg.classList.add('hidden');
        
        try {
            const promises = Object.keys(ROUTE_FEATURES).map(async (feature) => {
                const pri = document.querySelector(`select[data-feat="${feature}"][data-kind="primary"]`)?.value;
                const fb1 = document.querySelector(`select[data-feat="${feature}"][data-kind="fallback"]`)?.value;
                const fb2 = document.querySelector(`select[data-feat="${feature}"][data-kind="fallback_2"]`)?.value;
                const fb3 = document.querySelector(`select[data-feat="${feature}"][data-kind="fallback_3"]`)?.value;
                const fb4 = document.querySelector(`select[data-feat="${feature}"][data-kind="fallback_4"]`)?.value;
                const fb5 = document.querySelector(`select[data-feat="${feature}"][data-kind="fallback_5"]`)?.value;

                const maxTok = document.querySelector(`input[data-feat="${feature}"][data-param="max_tokens"]`);
                const temp = document.querySelector(`input[data-feat="${feature}"][data-param="temperature"]`);
                const sysPrompt = document.querySelector(`textarea[data-feat="${feature}"][data-param="system_prompt"]`);
                const tempVal = temp && temp.value !== '' ? Number(temp.value) : 0.7;
                
                const resp = await fetch(`/api/admin/routes/${encodeURIComponent(feature)}`, {
                    method: 'PUT',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                        primary_model_id: pri ? Number(pri) : null,
                        fallback_model_id: fb1 ? Number(fb1) : null,
                        fallback_model_id_2: fb2 ? Number(fb2) : null,
                        fallback_model_id_3: fb3 ? Number(fb3) : null,
                        fallback_model_id_4: fb4 ? Number(fb4) : null,
                        fallback_model_id_5: fb5 ? Number(fb5) : null,
                        max_tokens: maxTok ? Number(maxTok.value) || 1024 : 1024,
                        temperature: Number.isFinite(tempVal) ? tempVal : 0.7,
                        system_prompt: sysPrompt ? sysPrompt.value.trim() : null,
                    }),
                });
                if (!resp.ok) {
                    const errBody = await resp.json().catch(() => ({}));
                    throw new Error(`${feature}: ${errBody.error || resp.statusText}`);
                }
            });
            
            await Promise.all(promises);
            msg.classList.remove('hidden');
            window.adminToast('All 6 feature routes saved!', 'success');
            setTimeout(() => msg.classList.add('hidden'), 2500);
        } catch (err) {
            window.adminToast('Error saving routing: ' + err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    });

    async function loadSettings() {
        const s = await (await fetch('/api/admin/settings')).json();
        document.getElementById('s-daily-cap').value  = s.daily_spend_cap_usd         || '5';
        document.getElementById('s-free-msgs').value  = s.free_user_daily_messages    || '3';
        document.getElementById('s-trial-msgs').value = s.trial_user_daily_messages   || '10';
        document.getElementById('s-paid-msgs').value  = s.paid_user_daily_messages    || '500';
        document.getElementById('s-trial-hours').value = s.trial_duration_hours       || '24';
        
        document.getElementById('s-free-lifetime').value = s.free_lifetime_messages || '10';
        document.getElementById('s-free-chats').value = s.free_max_chats || '2';
        document.getElementById('s-guest-msgs').value = s.guest_max_messages || '10';
        document.getElementById('s-guest-chats').value = s.guest_max_chats || '1';
        document.getElementById('s-max-words').value = s.max_words_per_message || '300';
        document.getElementById('s-burst-msgs').value = s.burst_limit_messages || '10';
        document.getElementById('s-burst-secs').value = s.burst_limit_seconds || '30';
    }

    document.getElementById('settings-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.target.querySelector('button[type=submit]');
        btn.disabled = true;
        try {
            const res = await fetch('/api/admin/settings', {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    daily_spend_cap_usd:      document.getElementById('s-daily-cap').value,
                    free_user_daily_messages: document.getElementById('s-free-msgs').value,
                    trial_user_daily_messages: document.getElementById('s-trial-msgs').value,
                    paid_user_daily_messages: document.getElementById('s-paid-msgs').value,
                    trial_duration_hours:     document.getElementById('s-trial-hours').value,
                    free_lifetime_messages: document.getElementById('s-free-lifetime').value,
                    free_max_chats: document.getElementById('s-free-chats').value,
                    guest_max_messages: document.getElementById('s-guest-msgs').value,
                    guest_max_chats: document.getElementById('s-guest-chats').value,
                    max_words_per_message: document.getElementById('s-max-words').value,
                    burst_limit_messages: document.getElementById('s-burst-msgs').value,
                    burst_limit_seconds: document.getElementById('s-burst-secs').value,
                }),
            });
            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error(errJson.error || 'Save failed');
            }
            const m = document.getElementById('settings-msg');
            m.classList.remove('hidden');
            setTimeout(() => m.classList.add('hidden'), 2500);
            window.adminToast('Settings saved', 'success');
            await loadStats();
        } catch (err) {
            window.adminToast('Error saving settings: ' + err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    });

    function sortUsers(list) {
        function parseTs(v) {
            if (!v) return 0;
            if (typeof v === 'number') return v;
            const n = Number(v);
            if (!isNaN(n) && n > 0) return n;
            const p = Date.parse(v);
            return isNaN(p) ? 0 : p;
        }

        return (list || []).slice().sort((a, b) => {
            const aOnline = Boolean(a.is_online);
            const bOnline = Boolean(b.is_online);
            if (aOnline && !bOnline) return -1;
            if (!aOnline && bOnline) return 1;

            const aCreated = parseTs(a.created_at);
            const bCreated = parseTs(b.created_at);
            if (bCreated !== aCreated) return bCreated - aCreated;

            const aActive = parseTs(a.last_active_at);
            const bActive = parseTs(b.last_active_at);
            if (bActive !== aActive) return bActive - aActive;

            const aNum = Number(a.id);
            const bNum = Number(b.id);
            if (!isNaN(aNum) && !isNaN(bNum)) return bNum - aNum;
            return String(b.id || '').localeCompare(String(a.id || ''));
        });
    }

    const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

    function getCountryFlag(code) {
        if (!code || code === 'XX' || code === 'Unknown' || code === '—') return '🌐';
        const clean = String(code).trim().toUpperCase();
        if (clean.length !== 2) return '🌐';
        try {
            const codePoints = clean.split('').map(c => 127397 + c.charCodeAt(0));
            return String.fromCodePoint(...codePoints);
        } catch (e) {
            return '🌐';
        }
    }

    function getCountryName(input) {
        if (!input || input === 'XX' || input === 'Unknown' || input === '—') return 'Unknown Location 🌐';
        const clean = String(input).trim();
        if (clean.length === 2) {
            const code = clean.toUpperCase();
            try { 
                const name = regionNames.of(code) || code;
                return `${name} ${getCountryFlag(code)}`; 
            } catch (e) { 
                return code === 'IN' ? 'India 🇮🇳' : `${code} ${getCountryFlag(code)}`; 
            }
        }
        const nameMap = { 
            'india': 'IN', 'united states': 'US', 'usa': 'US', 'united kingdom': 'GB', 'uk': 'GB',
            'germany': 'DE', 'canada': 'CA', 'australia': 'AU', 'pakistan': 'PK', 'bangladesh': 'BD',
            'uae': 'AE', 'united arab emirates': 'AE', 'singapore': 'SG', 'france': 'FR', 'netherlands': 'NL'
        };
        const code = nameMap[clean.toLowerCase()] || 'XX';
        const flag = getCountryFlag(code);
        return `${clean} ${flag}`;
    }

    function getBadge(u) {
        if (u.is_suspended) return '<span class="badge" style="background:rgba(239,68,68,0.18);color:#ef4444;border:1px solid rgba(239,68,68,0.4);font-weight:700;">SUSPENDED</span>';
        if (u.is_guest) return '<span class="badge" style="background:rgba(245,158,11,0.15);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);">GUEST</span>';
        if (u.is_admin) return '<span class="badge badge-admin">ADMIN</span>';
        if (u.plan === 'paid') return '<span class="badge badge-paid">PAID</span>';
        if (u.plan === 'trial' && u.trial_expires_at > Date.now()) return '<span class="badge badge-trial">TRIAL</span>';
        if (u.plan === 'trial') return '<span class="badge badge-expired">EXPIRED</span>';
        return '<span class="badge">FREE</span>';
    }

    function normalizeSearchText(str) {
        if (!str) return '';
        return String(str).normalize('NFC').replace(/[\uFE0E\uFE0F]/g, '').toLowerCase().trim();
    }

    function filterUsersByQuery(list, query) {
        const normQ = normalizeSearchText(query);
        if (!normQ) return list;
        return list.filter(u => {
            const idStr = normalizeSearchText(u.id);
            const guestIdStr = normalizeSearchText(u.guest_id);
            const emailStr = normalizeSearchText(u.email);
            const nameStr = normalizeSearchText(u.display_name);
            const phoneStr = normalizeSearchText(u.phone);
            const ipStr = normalizeSearchText(u.ip_address);
            const countryStr = normalizeSearchText(u.country);
            return idStr.includes(normQ) ||
                guestIdStr.includes(normQ) ||
                emailStr.includes(normQ) ||
                nameStr.includes(normQ) ||
                phoneStr.includes(normQ) ||
                ipStr.includes(normQ) ||
                countryStr.includes(normQ);
        });
    }

    let cachedUsers = [];
    const listPages = {user:0,guest:0};
    let userRequest = 0;
    const compactList=matchMedia('(max-width:768px)');
    compactList.addEventListener?.('change',()=>renderAllUserLists());
    function readingList() {
        return document.hidden || !!document.querySelector(
            '.admin-dialog-backdrop, .tab-content:not(.hidden) tr[id^="expand-row-"]:not(.hidden), .tab-content:not(.hidden) .mcard-body[style*="display: block"]'
        );
    }
    function queryList(input,kind) {
        let pending;
        input.addEventListener('input',()=>{
            clearTimeout(pending);
            listPages[kind]=0;
            pending=setTimeout(renderAllUserLists,130);
        });
    }
    window._userFilterTab = 'all';
    window._guestFilterTab = 'all';

    window.setListFilter = function(type, filter) {
        listPages[type]=0;
        if (type === 'guest') {
            window._guestFilterTab = filter;
        } else {
            window._userFilterTab = filter;
        }
        renderAllUserLists();
    };

    function renderAllUserLists() {
        const userQuery = document.getElementById('admin-user-search')?.value.toLowerCase().trim() || '';
        const guestQuery = document.getElementById('admin-guest-search')?.value.toLowerCase().trim() || '';

        const registeredUsers = cachedUsers.filter(u => !isGuestUser(u));
        const guestUsers = cachedUsers.filter(u => isGuestUser(u));

        function summarize(id, rows) {
            const count=rows.reduce((n,u)=>n+(Number(u.chat_count)>0?1:0),0);
            const rate=rows.length?' · '+(100*count/rows.length).toFixed(1)+'%':'';
            document.getElementById(id).textContent=count.toLocaleString()+' of '+rows.length.toLocaleString()+rate;
        }
        summarize('accounts-with-imports',registeredUsers);
        summarize('guests-with-imports',guestUsers);
        const navGuestCount = document.getElementById('nav-guest-count');
        if (navGuestCount) {
            navGuestCount.textContent = guestUsers.length;
            navGuestCount.style.display = guestUsers.length > 0 ? 'inline-block' : 'none';
        }

        const filteredRegistered = filterUsersByQuery(registeredUsers, userQuery);
        const filteredGuests = filterUsersByQuery(guestUsers, guestQuery);

        renderUserSection('user-list', filteredRegistered, false);
        renderUserSection('guest-list', filteredGuests, true);
    }

    async function loadUsers() {
        try {
            const id = ++userRequest;
            const res = await fetch('/api/admin/users');
            if (!res.ok) throw Error();
            const rows = await res.json();
            if (id !== userRequest) return;
            if (!Array.isArray(rows)) throw Error();
            cachedUsers = rows;
            renderAllUserLists();
        } catch (e) {
            window.adminToast('Could not refresh accounts. Retry with Refresh.', 'error');
        }

        const userSearch = document.getElementById('admin-user-search');
        if (userSearch && !userSearch._bound) {
            userSearch._bound = true;
            queryList(userSearch,'user');
        }

        const guestSearch = document.getElementById('admin-guest-search');
        if (guestSearch && !guestSearch._bound) {
            guestSearch._bound = true;
            queryList(guestSearch,'guest');
        }

        const refreshUsersBtn = document.getElementById('refresh-users-btn');
        if (refreshUsersBtn && !refreshUsersBtn._bound) {
            refreshUsersBtn._bound = true;
            refreshUsersBtn.addEventListener('click', async () => {
                refreshUsersBtn.disabled = true;
                refreshUsersBtn.style.opacity = '0.6';
                await loadUsers();
                setTimeout(() => {
                    refreshUsersBtn.disabled = false;
                    refreshUsersBtn.style.opacity = '1';
                }, 400);
            });
        }

        const refreshGuestsBtn = document.getElementById('refresh-guests-btn');
        if (refreshGuestsBtn && !refreshGuestsBtn._bound) {
            refreshGuestsBtn._bound = true;
            refreshGuestsBtn.addEventListener('click', async () => {
                refreshGuestsBtn.disabled = true;
                refreshGuestsBtn.style.opacity = '0.6';
                await loadUsers();
                setTimeout(() => {
                    refreshGuestsBtn.disabled = false;
                    refreshGuestsBtn.style.opacity = '1';
                }, 400);
            });
        }

        const purgeGuestsBtn = document.getElementById('purge-guests-btn');
        if (purgeGuestsBtn && !purgeGuestsBtn._bound) {
            purgeGuestsBtn._bound = true;
            purgeGuestsBtn.addEventListener('click', async () => {
                const ok = await window.adminConfirm('Purge Empty Guests', 'Purge all empty guest sessions?\n\nThis deletes guest sessions that have 0 uploaded chats and no activity.', { danger: true });
                if (!ok) return;
                purgeGuestsBtn.disabled = true;
                purgeGuestsBtn.textContent = 'Purging…';
                try {
                    const res = await fetch('/api/admin/purge-guests', { method: 'POST' });
                    const d = await res.json();
                    window.adminToast(d.ok ? `Purged ${d.deleted} empty guest sessions.` : (d.error || 'Failed'), d.ok ? 'success' : 'error');
                    await loadUsers();
                    await loadStats();
                } catch (err) {
                    window.adminToast('Network error: ' + err.message, 'error');
                } finally {
                    purgeGuestsBtn.disabled = false;
                    purgeGuestsBtn.textContent = 'Purge empty guests';
                }
            });
        }
    }

    // Auto-refresh users & guests tabs every 30s to keep online and newly registered/guest sessions updated
    setInterval(() => {
        const tabUsers = document.getElementById('tab-users');
        const tabGuests = document.getElementById('tab-guests');
        const isUsersActive = tabUsers && !tabUsers.classList.contains('hidden');
        const isGuestsActive = tabGuests && !tabGuests.classList.contains('hidden');
        const userSearch = document.getElementById('admin-user-search')?.value.trim();
        const guestSearch = document.getElementById('admin-guest-search')?.value.trim();

        if ((isUsersActive || isGuestsActive) && !readingList() && !(isUsersActive ? userSearch : guestSearch)) {
            loadUsers();
        }
    }, 30000);

    function renderUserList(rows) {
        if (Array.isArray(rows)) {
            cachedUsers = rows;
        }
        renderAllUserLists();
    }

    function renderUserSection(containerId, rows, isGuestSection) {
        const list = document.getElementById(containerId);
        if (!list) return;

        // Strict defensive filter to guarantee registered users never contain guests
        if (!isGuestSection) {
            rows = (rows || []).filter(u => !isGuestUser(u));
        } else {
            rows = (rows || []).filter(u => isGuestUser(u));
        }

        rows = sortUsers(rows);
        if (!rows.length) {
            const emptyMsg = isGuestSection ? 'No guest sessions found' : 'No registered users match your query';
            list.innerHTML = `<div style="text-align:center;padding:36px 20px;color:var(--text-muted);font-size:13px;">${emptyMsg}</div>`;
            return;
        }

        const activeFilter = isGuestSection ? (window._guestFilterTab || 'all') : (window._userFilterTab || 'all');
        const totalCount = rows.length;
        const withChatsCount = rows.filter(u => (Number(u.chat_count) || 0) > 0).length;
        const noChatsCount = totalCount - withChatsCount;
        const onlineCount = rows.filter(u => Boolean(u.is_online)).length;

        let displayRows = rows;
        if (activeFilter === 'with_chats') {
            displayRows = rows.filter(u => (Number(u.chat_count) || 0) > 0);
        } else if (activeFilter === 'no_chats') {
            displayRows = rows.filter(u => (Number(u.chat_count) || 0) === 0);
        } else if (activeFilter === 'online') {
            displayRows = rows.filter(u => Boolean(u.is_online));
        }

        const isMobile = window.matchMedia('(max-width: 768px)').matches;

        let countSummaryText = '';
        if (isGuestSection) {
            countSummaryText = `${totalCount} guest session${totalCount !== 1 ? 's' : ''}${withChatsCount ? ' · ' + withChatsCount + ' with uploaded chats' : ''}${onlineCount ? ' · <span style="color:#10b981;font-weight:700;display:inline-flex;align-items:center;gap:4px;"><span style="width:6px;height:6px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;display:inline-block;"></span>' + onlineCount + ' active online</span>' : ''}`;
        } else {
            countSummaryText = `${totalCount} registered user${totalCount !== 1 ? 's' : ''}${withChatsCount ? ' · ' + withChatsCount + ' with uploaded chats' : ''}${onlineCount ? ' · <span style="color:#10b981;font-weight:700;display:inline-flex;align-items:center;gap:4px;"><span style="width:6px;height:6px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;display:inline-block;"></span>' + onlineCount + ' online now</span>' : ''}`;
        }

        const kind = isGuestSection ? 'guest' : 'user';
        const size = isMobile ? 20 : 40;
        const matches = displayRows.length;
        const pages = Math.max(1,Math.ceil(matches / size));
        const page = listPages[kind] = Math.max(0,Math.min(pages-1,listPages[kind]));
        const start = page * size;
        displayRows = displayRows.slice(start,start+size);
        const pager = pages <= 1 ? '' : `<div class="list-pages">
            <button type="button" data-page="-1" ${page===0?'disabled':''}>Previous</button>
            <span role="status">${start+1}–${start+displayRows.length} of ${matches.toLocaleString()}</span>
            <button type="button" data-page="1" ${page+1===pages?'disabled':''}>Next</button>
        </div>`;
        const filterPillsHtml = `
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
                <span style="font-size:12px;font-weight:600;color:var(--text-muted);display:inline-flex;align-items:center;gap:6px;background:var(--card-bg);padding:4px 10px;border-radius:20px;border:1px solid var(--border);">
                    <span style="width:6px;height:6px;border-radius:50%;background:var(--accent);display:inline-block;"></span>
                    ${countSummaryText}
                </span>
                <div class="account-filters" style="display:inline-flex;align-items:center;gap:4px;background:var(--bg-page);padding:3px 6px;border-radius:8px;border:1px solid var(--border);flex-wrap:wrap;">
                    <button type="button" aria-pressed="${activeFilter==='all'}" onclick="setListFilter('${kind}', 'all')" 
                            style="padding:3px 9px;font-size:11px;font-weight:${activeFilter === 'all' ? '700' : '500'};border-radius:6px;border:none;background:${activeFilter === 'all' ? 'var(--card-bg)' : 'transparent'};color:${activeFilter === 'all' ? 'var(--text-primary)' : 'var(--text-muted)'};box-shadow:${activeFilter === 'all' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none'};cursor:pointer;">
                        All (${totalCount})
                    </button>
                    <button type="button" aria-pressed="${activeFilter==='with_chats'}" onclick="setListFilter('${kind}', 'with_chats')" 
                            style="padding:3px 9px;font-size:11px;font-weight:${activeFilter === 'with_chats' ? '800' : '700'};border-radius:6px;border:1px solid rgba(16,185,129,${activeFilter === 'with_chats' ? '0.6' : '0.3'});background:${activeFilter === 'with_chats' ? 'rgba(16,185,129,0.22)' : 'rgba(16,185,129,0.1)'};color:#10b981;cursor:pointer;">
                        With chats (${withChatsCount})
                    </button>
                    <button type="button" aria-pressed="${activeFilter==='no_chats'}" onclick="setListFilter('${kind}', 'no_chats')" 
                            style="padding:3px 9px;font-size:11px;font-weight:${activeFilter === 'no_chats' ? '700' : '500'};border-radius:6px;border:none;background:${activeFilter === 'no_chats' ? 'var(--card-bg)' : 'transparent'};color:${activeFilter === 'no_chats' ? 'var(--text-primary)' : 'var(--text-muted)'};box-shadow:${activeFilter === 'no_chats' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none'};cursor:pointer;">
                        No Chats (${noChatsCount})
                    </button>
                    <button type="button" aria-pressed="${activeFilter==='online'}" onclick="setListFilter('${kind}', 'online')" 
                            style="padding:3px 9px;font-size:11px;font-weight:${activeFilter === 'online' ? '700' : '500'};border-radius:6px;border:none;background:${activeFilter === 'online' ? 'var(--card-bg)' : 'transparent'};color:${activeFilter === 'online' ? '#10b981' : 'var(--text-muted)'};box-shadow:${activeFilter === 'online' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none'};cursor:pointer;">
                        Online (${onlineCount})
                    </button>
                </div>
            </div>
        `;

        if (!displayRows.length) {
            const emptyMsg = isGuestSection ? 'No guest sessions match this filter' : 'No registered users match this filter';
            list.innerHTML = filterPillsHtml + `<div style="text-align:center;padding:36px 20px;color:var(--text-muted);font-size:13px;">${emptyMsg}</div>`;
            return;
        }

        if (isMobile) {
            let html = filterPillsHtml + pager;

            for (const u of displayRows) {
                const uidSafe = escapeHTML(u.id);
                const rawDisplay = u.display_name || (u.email ? u.email.split('@')[0] : 'User');
                const initials = escapeHTML((rawDisplay || '?').charAt(0).toUpperCase());
                const safeAvatar = safeMediaUrl(u.avatar_url);
                const av = isGuestSection
                    ? '<div style="width:42px;height:42px;border-radius:50%;background:#b45309;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600;font-size:15px;flex-shrink:0;">G</div>'
                    : (safeAvatar
                        ? '<img src="' + escapeHTML(safeAvatar) + '" referrerpolicy="no-referrer" style="width:42px;height:42px;border-radius:50%;object-fit:cover;flex-shrink:0;" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'"><div style="display:none;width:42px;height:42px;border-radius:50%;background:#334155;align-items:center;justify-content:center;color:#fff;font-weight:600;font-size:15px;flex-shrink:0;">' + initials + '</div>'
                        : '<div style="width:42px;height:42px;border-radius:50%;background:#334155;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600;font-size:15px;flex-shrink:0;">' + initials + '</div>');
                
                const dot = u.is_online ? '<span style="display:inline-flex;align-items:center;gap:3px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);color:#10b981;font-size:10px;font-weight:700;padding:1px 6px;border-radius:10px;margin-left:4px;"><span style="width:5px;height:5px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;"></span>ONLINE</span>' : '';
                const phone = escapeHTML(u.phone ? (u.phone_country_code || '') + ' ' + u.phone : (u.is_guest ? 'Guest mode' : 'No phone'));
                const loc = u.ip_address ? escapeHTML(u.ip_address) + (u.country ? ' · ' + escapeHTML(getCountryName(u.country)) : '') : 'No IP';
                const costStr = Number(u.total_cost || 0).toFixed(3);
                const authMethod = u.is_guest ? 'Guest' : (u.google_id ? 'Google' : 'Email');
                const displayName = escapeHTML(isGuestSection ? `Guest (${String(u.id).substring(4, 12)})` : rawDisplay);
                const subText = escapeHTML(isGuestSection ? String(u.id) : (u.email || ''));
                const hasChats = (Number(u.chat_count) || 0) > 0;
                const mcardStyle = hasChats 
                    ? 'background:linear-gradient(135deg,rgba(16,185,129,0.08) 0%,var(--card-bg) 60%);border:1px solid rgba(16,185,129,0.45);border-radius:14px;margin-bottom:10px;overflow:hidden;box-shadow:0 2px 10px rgba(16,185,129,0.08);'
                    : 'background:var(--card-bg);border:1px solid var(--border);border-radius:14px;margin-bottom:10px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.04);';

                html += '<div data-uid="' + uidSafe + '" style="' + mcardStyle + '">';
                html += '<div class="mcard-hdr" style="display:flex;align-items:center;gap:10px;padding:12px 14px;cursor:pointer;-webkit-tap-highlight-color:rgba(99,102,241,0.12);touch-action:manipulation;user-select:none;">';
                html += av;
                html += '<div style="flex:1;min-width:0;"><div style="font-size:14px;font-weight:600;color:var(--text-primary);display:flex;align-items:center;gap:4px;flex-wrap:wrap;"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px;">' + displayName + '</span>' + dot + ' ' + getBadge(u);
                if (hasChats) {
                    html += '<span class="badge" style="background:rgba(16,185,129,0.2);color:#10b981;border:1px solid rgba(16,185,129,0.45);font-size:10px;font-weight:800;padding:1px 6px;">📁 ' + Number(u.chat_count) + ' Uploaded</span>';
                }
                html += '</div>';
                html += '<div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' + (isGuestSection ? 'font-family:monospace;' : '') + '">' + subText + '</div></div>';
                html += '<div class="mcard-chev" style="width:28px;height:28px;border-radius:50%;background:var(--bg-page);display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:transform .25s;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg></div>';
                html += '</div>';

                html += '<div class="mcard-body" style="display:none;border-top:1px solid var(--bg-alt);padding:0 14px 12px;">';
                html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:10px;">';
                html += '<div><div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:2px;">Auth</div><div style="font-size:11px;color:' + (u.is_guest ? '#f59e0b' : (u.google_id ? '#2563eb' : '#64748b')) + ';">' + authMethod + '</div></div>';
                if (!isGuestSection) {
                    html += '<div><div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:2px;">Spend</div><div style="font-size:13px;font-weight:700;color:var(--text-primary);font-family:monospace;">$' + costStr + '</div></div>';
                    html += '<div><div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:2px;">Phone</div><div style="font-size:12px;color:var(--text-secondary);">' + phone + '</div></div>';
                }
                html += '<div><div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:2px;">Chats</div><div style="font-size:12px;color:var(--text-primary);font-weight:700;">' + (Number(u.chat_count) || 0) + (hasChats ? ' 📁' : '') + '</div></div>';
                html += '<div><div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:2px;">Location</div><div style="font-size:11px;color:var(--text-secondary);">' + loc + '</div></div>';
                html += '<div><div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:2px;">' + (isGuestSection ? 'First Seen' : 'Joined') + '</div><div style="font-size:11px;color:var(--text-secondary);">' + escapeHTML(u.created_at ? formatDateTime(u.created_at).split(',')[0] : 'Recently') + '</div></div>';
                html += '</div>';
                if (u.last_active_at) html += '<div style="font-size:11px;color:var(--text-primary);font-weight:500;margin-top:6px;">User Active: ' + escapeHTML(formatDateTime(u.last_active_at)) + '</div>';
                if (u.is_being_inspected) {
                    html += '<div style="font-size:10px;color:var(--accent);font-weight:800;margin-top:2px;">👁️ Admin Inspecting Now</div>';
                } else if (u.admin_inspected_at) {
                    html += '<div style="font-size:10px;color:var(--accent);font-weight:700;margin-top:2px;">🛡️ Admin Activity: ' + escapeHTML(formatDateTime(u.admin_inspected_at)) + '</div>';
                }

                html += '<div style="display:flex;gap:5px;margin-top:10px;flex-wrap:wrap;">';
                if (!isGuestSection && !u.is_admin && !u.is_guest) {
                    html += '<button data-uid="' + uidSafe + '" data-plan="' + escapeHTML(u.plan) + '" data-trial="' + escapeHTML(u.trial_expires_at || '') + '" data-email="' + escapeHTML(u.email) + '" class="user-plan-btn" style="flex:1;min-width:55px;padding:7px 0;font-size:11px;font-weight:600;border-radius:8px;border:1px solid var(--border);background:var(--card-bg);color:var(--text-primary);cursor:pointer;">Plan</button>';
                }
                const cCount = Number(u.chat_count) || 0;
                const cStyle = cCount > 0 
                    ? 'flex:1;min-width:65px;padding:7px 0;font-size:11px;font-weight:800;border-radius:8px;border:1px solid rgba(16,185,129,0.45);background:rgba(16,185,129,0.15);color:#10b981;cursor:pointer;' 
                    : 'flex:1;min-width:65px;padding:7px 0;font-size:11px;font-weight:600;border-radius:8px;border:1px solid var(--border);background:var(--card-bg);color:var(--text-muted);cursor:pointer;opacity:0.75;';
                html += '<button data-uid="' + uidSafe + '" class="user-chats-btn" data-count="' + cCount + '" style="' + cStyle + '">' + (cCount > 0 ? '📁 Chats (' + cCount + ')' : 'Chats (0)') + '</button>';
                html += '<button data-uid="' + uidSafe + '" class="user-ai-logs-btn" style="flex:1;min-width:55px;padding:7px 0;font-size:11px;font-weight:600;border-radius:8px;border:1px solid var(--border);background:var(--card-bg);color:var(--text-primary);cursor:pointer;">Logs</button>';
                if (!isGuestSection && !u.is_admin && !u.is_guest) {
                    const suspText = u.is_suspended ? 'Unsuspend' : 'Suspend';
                    const suspColor = u.is_suspended ? '#10b981' : '#f59e0b';
                    html += '<button data-uid="' + uidSafe + '" data-email="' + escapeHTML(u.email) + '" class="user-suspend-btn" style="flex:1;min-width:65px;padding:7px 0;font-size:11px;font-weight:600;border-radius:8px;border:1px solid ' + suspColor + ';background:var(--card-bg);color:' + suspColor + ';cursor:pointer;">' + suspText + '</button>';
                }
                if (!u.is_admin) {
                    html += '<button data-uid="' + uidSafe + '" data-email="' + escapeHTML(u.email || u.id) + '" class="user-del-btn" style="flex:1;min-width:50px;padding:7px 0;font-size:11px;font-weight:600;border-radius:8px;border:1px solid rgba(239,68,68,0.35);background:var(--card-bg);color:var(--danger);cursor:pointer;">Del</button>';
                }
                html += '</div>';

                html += '<div data-chats-for="' + uidSafe + '" class="hidden" style="margin-top:8px;"></div>';
                html += '<div data-ai-logs-for="' + uidSafe + '" class="hidden" style="margin-top:8px;"></div>';
                html += '</div>';
                html += '</div>';
            }
            list.innerHTML = html;

            list.querySelectorAll('.mcard-hdr').forEach(function(hdr) {
                hdr.addEventListener('click', function(e) {
                    if (e.target.closest('button') || e.target.closest('a')) return;
                    var card = hdr.parentElement;
                    var body = card.querySelector('.mcard-body');
                    var chev = card.querySelector('.mcard-chev');
                    var open = body.style.display !== 'none';
                    list.querySelectorAll('.mcard-body').forEach(function(b) { b.style.display = 'none'; });
                    list.querySelectorAll('.mcard-chev').forEach(function(c) { c.style.transform = 'rotate(0deg)'; });
                    if (!open) {
                        body.style.display = 'block';
                        chev.style.transform = 'rotate(180deg)';
                    }
                });
            });

        } else {
            let html = filterPillsHtml + pager + '\n<div class="table-responsive"><table class="admin-table">';
            
            if (isGuestSection) {
                html += '<thead><tr><th>Guest Session</th><th>Status</th><th>Chats / Storage</th><th>Location</th><th>First Seen / Last Active</th><th style="text-align:right;">Actions</th></tr></thead><tbody>';
                for (const u of displayRows) {
                    const uidSafe = escapeHTML(u.id);
                    const badge = getBadge(u);
                    const onlineDot = u.is_online ? '<span class="status-dot" title="Online" style="margin-left:6px;box-shadow:0 0 8px #10b981;"></span><span style="display:inline-flex;align-items:center;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);color:#10b981;font-size:10px;font-weight:700;padding:1px 6px;border-radius:10px;margin-left:5px;letter-spacing:0.02em;">ONLINE</span>' : '';
                    const avatarHtml = `<div class="user-avatar" style="background:#b45309;color:#fff;font-weight:600;">G</div>`;
                    const ipCountry = u.ip_address ? `<span class="sub-text">${escapeHTML(u.ip_address)}</span><span class="meta-text">${escapeHTML(getCountryName(u.country))}</span>` : '<span class="sub-text" style="color:var(--text-muted);">No IP</span>';
                    
                    let adminBadge = '';
                    if (u.is_being_inspected) {
                        adminBadge = `<div style="display:inline-flex;align-items:center;gap:4px;background:rgba(192,132,252,0.22);border:1px solid var(--accent);color:var(--accent);font-size:10px;font-weight:800;padding:2px 7px;border-radius:6px;margin-top:3px;box-shadow:0 0 8px rgba(192,132,252,0.3);"><span style="font-size:11px;">👁️</span> Admin Inspecting Now</div>`;
                    } else if (u.admin_inspected_at) {
                        adminBadge = `<div style="display:inline-flex;align-items:center;gap:4px;background:rgba(192,132,252,0.14);border:1px solid rgba(192,132,252,0.38);color:var(--accent);font-size:10px;font-weight:700;padding:2px 7px;border-radius:6px;margin-top:3px;" title="Last inspected by admin at this time"><span style="font-size:11px;">🛡️</span> Admin Activity: ${escapeHTML(formatDateTime(u.admin_inspected_at))}</div>`;
                    }

                    const userActive = u.last_active_at ? `<span class="meta-text" style="color:var(--text-primary);font-weight:500;">User Active: ${escapeHTML(formatDateTime(u.last_active_at))}</span>` : '<span class="meta-text">No user activity</span>';
                    const hasChats = (Number(u.chat_count) || 0) > 0;
                    const rowStyle = hasChats ? 'style="background:rgba(16,185,129,0.06);border-left:3px solid #10b981;"' : '';

                    html += `<tr class="user-main-row" ${rowStyle}><td><div class="user-profile-cell">${avatarHtml}<div class="user-profile-text"><span class="user-name-text">Guest (${escapeHTML(String(u.id).substring(4, 12))})${onlineDot}</span><span class="user-email-text" style="font-family:monospace;font-size:11px;color:var(--text-muted);" title="${uidSafe}">${uidSafe}</span></div></div></td>`;
                    html += `<td><div style="margin-bottom:4px;">${badge}</div><span class="meta-text" style="color:#f59e0b;font-weight:600;">Guest Session</span></td>`;
                    
                    if (hasChats) {
                        html += `<td><div style="display:inline-flex;align-items:center;gap:4px;background:rgba(16,185,129,0.18);border:1px solid rgba(16,185,129,0.45);color:#10b981;font-size:11px;font-weight:800;padding:2px 7px;border-radius:6px;box-shadow:0 0 8px rgba(16,185,129,0.25);margin-bottom:2px;"><span>📁</span> ${Number(u.chat_count)} Chat${Number(u.chat_count) !== 1 ? 's' : ''} Uploaded</div><span class="meta-text" style="display:block;">${(u.ai_messages_count || 0) > 0 ? Number(u.ai_messages_count) + ' AI messages' : 'Direct web session'}</span></td>`;
                    } else {
                        html += `<td><span class="sub-text" style="font-weight:600;color:var(--text-muted);">0 chats</span><span class="meta-text">${(u.ai_messages_count || 0) > 0 ? Number(u.ai_messages_count) + ' AI messages' : 'Direct web session'}</span></td>`;
                    }

                    html += `<td>${ipCountry}</td>`;
                    html += `<td><span class="sub-text" style="color:var(--text-primary);font-weight:500;">Created: ${u.created_at ? escapeHTML(formatDateTime(u.created_at).split(',')[0]) : 'Recently'}</span>${userActive}${adminBadge}</td>`;
                    const guestCC = Number(u.chat_count) || 0;
                    const chatsBtnStyle = hasChats 
                        ? 'padding:4px 8px;font-size:11px;font-weight:800;color:#10b981;border-color:rgba(16,185,129,0.45);background:rgba(16,185,129,0.14);' 
                        : 'padding:4px 7px;font-size:11px;opacity:0.75;';
                    html += `<td><div class="action-cell"><button data-uid="${uidSafe}" class="user-chats-btn btn-subtle" data-count="${guestCC}" style="${chatsBtnStyle}">${hasChats ? '📁 Chats (' + guestCC + ')' : 'Chats (0)'}</button><button data-uid="${uidSafe}" class="user-ai-logs-btn btn-subtle" style="padding:4px 7px;font-size:11px;">Logs</button><button data-uid="${uidSafe}" data-email="${escapeHTML(u.email || u.id)}" class="user-del-btn btn-subtle btn-subtle-danger" title="Delete Guest Session" style="padding:4px 7px;font-size:11px;">Del</button></div></td></tr>`;
                    html += `<tr id="expand-row-${uidSafe}" class="hidden"><td colspan="6" style="padding:0;border:none;background:transparent;"><div data-chats-for="${uidSafe}" class="hidden expand-row-container" style="padding:8px 10px;border-bottom:1px solid var(--border);border-top:1px solid var(--border);border-left:3px solid var(--accent);background:rgba(255,255,255,0.015);margin:4px 0 6px;border-radius:0 8px 8px 0;box-sizing:border-box;"></div><div data-ai-logs-for="${uidSafe}" class="hidden expand-row-container" style="padding:8px 10px;border-bottom:1px solid var(--border);border-top:1px solid var(--border);border-left:3px solid #f59e0b;background:rgba(255,255,255,0.015);margin:4px 0 6px;border-radius:0 8px 8px 0;box-sizing:border-box;"></div></td></tr>`;
                }
            } else {
                html += '<thead><tr><th>User</th><th>Status</th><th>Contact / Usage</th><th>Spend</th><th>Location</th><th>Activity</th><th style="text-align:right;">Actions</th></tr></thead><tbody>';
                for (const u of displayRows) {
                    const uidSafe = escapeHTML(u.id);
                    const badge = getBadge(u);
                    const loginMethod = u.google_id ? '<span class="meta-text" style="color:var(--accent);">Google Auth</span>' : '<span class="meta-text">Email Auth</span>';
                    const rawName = u.display_name || (u.email ? u.email.split('@')[0] : 'User');
                    const initials = escapeHTML((rawName || '?').charAt(0).toUpperCase());
                    const safeAvatar = safeMediaUrl(u.avatar_url);
                    const avatarHtml = safeAvatar
                        ? `<img src="${escapeHTML(safeAvatar)}" class="user-avatar" referrerpolicy="no-referrer" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="user-avatar" style="display:none;">${initials}</div>`
                        : `<div class="user-avatar">${initials}</div>`;
                    const onlineDot = u.is_online ? '<span class="status-dot" title="Online" style="margin-left:6px;box-shadow:0 0 8px #10b981;"></span><span style="display:inline-flex;align-items:center;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);color:#10b981;font-size:10px;font-weight:700;padding:1px 6px;border-radius:10px;margin-left:5px;letter-spacing:0.02em;">ONLINE</span>' : '';
                    const fullPhone = `${u.phone_country_code ? u.phone_country_code + ' ' : ''}${u.phone || ''}`.trim();
                    const phoneStr = u.phone ? `<a href="tel:${escapeHTML((u.phone_country_code || '') + u.phone)}" style="color:var(--text-primary);text-decoration:none;">${escapeHTML(fullPhone)}</a>` : `<span style="color:var(--text-muted);">No phone</span>`;
                    const ipCountry = u.ip_address ? `<span class="sub-text">${escapeHTML(u.ip_address)}</span><span class="meta-text">${escapeHTML(getCountryName(u.country))}</span>` : '<span class="sub-text" style="color:var(--text-muted);">No IP</span>';
                    
                    let adminBadge = '';
                    if (u.is_being_inspected) {
                        adminBadge = `<div style="display:inline-flex;align-items:center;gap:4px;background:rgba(192,132,252,0.22);border:1px solid var(--accent);color:var(--accent);font-size:10px;font-weight:800;padding:2px 7px;border-radius:6px;margin-top:3px;box-shadow:0 0 8px rgba(192,132,252,0.3);"><span style="font-size:11px;">👁️</span> Admin Inspecting Now</div>`;
                    } else if (u.admin_inspected_at) {
                        adminBadge = `<div style="display:inline-flex;align-items:center;gap:4px;background:rgba(192,132,252,0.14);border:1px solid rgba(192,132,252,0.38);color:var(--accent);font-size:10px;font-weight:700;padding:2px 7px;border-radius:6px;margin-top:3px;" title="Last inspected by admin at this time"><span style="font-size:11px;">🛡️</span> Admin Activity: ${escapeHTML(formatDateTime(u.admin_inspected_at))}</div>`;
                    }

                    const userActive = u.last_active_at ? `<span class="meta-text" style="color:var(--text-primary);font-weight:500;">User Active: ${escapeHTML(formatDateTime(u.last_active_at))}</span>` : '<span class="meta-text">No user activity</span>';
                    const costStr = Number(u.total_cost || 0).toFixed(3);
                    const suspendBtn = u.is_admin ? '' : `<button data-uid="${uidSafe}" data-email="${escapeHTML(u.email)}" class="user-suspend-btn btn-subtle" style="padding:4px 7px;font-size:11px;color:${u.is_suspended ? '#10b981' : '#f59e0b'};border-color:${u.is_suspended ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'};" title="${u.is_suspended ? 'Unsuspend Account' : 'Suspend Account'}">${u.is_suspended ? 'Unsuspend' : 'Suspend'}</button>`;
                    const hasChats = (Number(u.chat_count) || 0) > 0;
                    const rowStyle = hasChats ? 'style="background:rgba(16,185,129,0.06);border-left:3px solid #10b981;"' : '';

                    html += `<tr class="user-main-row" ${rowStyle}><td><div class="user-profile-cell">${avatarHtml}<div class="user-profile-text"><span class="user-name-text">${escapeHTML(rawName)}${onlineDot}</span><span class="user-email-text">${escapeHTML(u.email || '')}</span></div></div></td>`;
                    html += `<td><div style="margin-bottom:4px;">${badge}</div>${loginMethod}</td>`;
                    
                    if (hasChats) {
                        html += `<td><span class="sub-text">${phoneStr}</span><div style="display:inline-flex;align-items:center;gap:4px;background:rgba(16,185,129,0.18);border:1px solid rgba(16,185,129,0.45);color:#10b981;font-size:11px;font-weight:800;padding:2px 7px;border-radius:6px;box-shadow:0 0 8px rgba(16,185,129,0.25);margin-top:2px;"><span>📁</span> ${Number(u.chat_count)} Chat${Number(u.chat_count) !== 1 ? 's' : ''} Uploaded</div></td>`;
                    } else {
                        html += `<td><span class="sub-text">${phoneStr}</span><span class="meta-text">0 chats</span></td>`;
                    }

                    html += `<td><span class="sub-text font-mono" style="font-weight:700;color:var(--text-primary);">$${costStr}</span></td>`;
                    html += `<td>${ipCountry}</td>`;
                    html += `<td><span class="sub-text" style="color:var(--text-primary);font-weight:500;">Joined: ${u.created_at ? escapeHTML(formatDateTime(u.created_at).split(',')[0]) : 'Recently'}</span>${userActive}${adminBadge}</td>`;
                    const regCC = Number(u.chat_count) || 0;
                    const chatsBtnStyle = hasChats 
                        ? 'padding:4px 8px;font-size:11px;font-weight:800;color:#10b981;border-color:rgba(16,185,129,0.45);background:rgba(16,185,129,0.14);' 
                        : 'padding:4px 7px;font-size:11px;opacity:0.75;';

                    html += `<td><div class="action-cell">${u.is_admin ? '' : `<button data-uid="${uidSafe}" data-plan="${escapeHTML(u.plan)}" data-trial="${escapeHTML(u.trial_expires_at || '')}" data-email="${escapeHTML(u.email)}" class="user-plan-btn btn-subtle" style="padding:4px 7px;font-size:11px;">Plan</button>`}<button data-uid="${uidSafe}" class="user-chats-btn btn-subtle" data-count="${regCC}" style="${chatsBtnStyle}">${hasChats ? '📁 Chats (' + regCC + ')' : 'Chats (0)'}</button><button data-uid="${uidSafe}" class="user-ai-logs-btn btn-subtle" style="padding:4px 7px;font-size:11px;">Logs</button>${suspendBtn}${u.is_admin ? '' : `<button data-uid="${uidSafe}" data-email="${escapeHTML(u.email)}" class="user-del-btn btn-subtle btn-subtle-danger" title="Delete User" style="padding:4px 7px;font-size:11px;">Del</button>`}</div></td></tr>`;
                    html += `<tr id="expand-row-${uidSafe}" class="hidden"><td colspan="7" style="padding:0;border:none;background:transparent;"><div data-chats-for="${uidSafe}" class="hidden expand-row-container" style="padding:8px 10px;border-bottom:1px solid var(--border);border-top:1px solid var(--border);border-left:3px solid var(--accent);background:rgba(255,255,255,0.015);margin:4px 0 6px;border-radius:0 8px 8px 0;box-sizing:border-box;"></div><div data-ai-logs-for="${uidSafe}" class="hidden expand-row-container" style="padding:8px 10px;border-bottom:1px solid var(--border);border-top:1px solid var(--border);border-left:3px solid #f59e0b;background:rgba(255,255,255,0.015);margin:4px 0 6px;border-radius:0 8px 8px 0;box-sizing:border-box;"></div></td></tr>`;
                }
            }
            html += '</tbody></table></div>';
            list.innerHTML = html;
        }

        if (pager) {
            list.insertAdjacentHTML('beforeend',pager);
            list.querySelectorAll('[data-page]').forEach(button => {
                button.onclick = () => {
                    listPages[kind]=page+Number(button.dataset.page);
                    renderAllUserLists();
                    list.scrollIntoView({block:'start'});
                    list.querySelector('.list-pages button:not(:disabled)')?.focus({preventScroll:true});
                };
            });
        }
        bindUserRowEvents(list, isGuestSection);
    }

    // Built-in Paginated Admin Chat Viewer Modal
    async function openAdminChatViewer(uid, chatId, title) {
        let currentPage = 1;
        let allLoadedMsgs = [];
        let totalMsgs = 0;

        const modal = document.createElement('div');
        modal.className = 'admin-dialog-backdrop';
        modal.innerHTML = `
            <div style="background:var(--card-bg);border-radius:16px;max-width:740px;width:100%;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 24px 50px rgba(0,0,0,0.35);overflow:hidden;border:1px solid var(--border);">
                <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;background:var(--bg-page);flex-wrap:wrap;">
                    <div style="min-width:0;flex:1;">
                        <h4 style="margin:0;font-size:15px;font-weight:800;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(title || 'Chat Archive')}</h4>
                        <div id="acv-meta" style="font-size:11px;color:var(--text-muted);margin-top:2px;">Loading chat history…</div>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;">
                        <input id="acv-filter" type="text" placeholder="Filter loaded msgs…" class="input-text" style="width:170px;padding:6px 10px;font-size:12px;">
                        <button type="button" id="acv-close" class="btn-subtle" style="padding:6px 10px;font-size:14px;">✕</button>
                    </div>
                </div>
                <div id="acv-body" style="padding:16px;overflow-y:auto;flex:1;background:var(--bg-page);display:flex;flex-direction:column;gap:8px;">
                    <div style="text-align:center;color:var(--text-muted);font-size:13px;padding:30px;">Loading messages…</div>
                </div>
                <div style="padding:10px 16px;border-top:1px solid var(--border);background:var(--card-bg);display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <span id="acv-count" style="font-size:11px;color:var(--text-muted);"></span>
                    <button type="button" id="acv-more" class="hidden btn-subtle" style="padding:6px 14px;font-size:12px;font-weight:700;color:var(--accent);border-color:var(--accent);">Load Next 150 Messages</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const bodyEl = modal.querySelector('#acv-body');
        const metaEl = modal.querySelector('#acv-meta');
        const countEl = modal.querySelector('#acv-count');
        const moreBtn = modal.querySelector('#acv-more');
        const filterEl = modal.querySelector('#acv-filter');

        const cleanup = () => {
            document.removeEventListener('keydown', onKey);
            modal.remove();
        };
        const onKey = (e) => { if (e.key === 'Escape') cleanup(); };
        document.addEventListener('keydown', onKey);
        modal.addEventListener('click', (e) => { if (e.target === modal) cleanup(); });
        modal.querySelector('#acv-close').addEventListener('click', cleanup);

        function renderMessages() {
            const q = (filterEl.value || '').toLowerCase().trim();
            const filtered = q
                ? allLoadedMsgs.filter(m =>
                    String(m.message || '').toLowerCase().includes(q) ||
                    String(m.sender || '').toLowerCase().includes(q)
                )
                : allLoadedMsgs;

            if (!filtered.length) {
                bodyEl.innerHTML = '<div style="text-align:center;color:var(--text-muted);font-size:12px;padding:24px;">No messages match.</div>';
                return;
            }
            const firstSender = allLoadedMsgs[0]?.sender || '';
            bodyEl.innerHTML = filtered.map(m => {
                const isRight = m.sender && m.sender !== firstSender;
                return `
                    <div style="display:flex;flex-direction:column;align-items:${isRight ? 'flex-end' : 'flex-start'};">
                        <div dir="auto" style="max-width:84%;padding:8px 12px;border-radius:12px;font-size:13px;line-height:1.45;${isRight
                            ? 'background:var(--accent-soft);border:1px solid var(--border);color:var(--text-primary);'
                            : 'background:var(--card-bg);border:1px solid var(--border);color:var(--text-primary);'}">
                            <div style="font-size:10px;font-weight:700;color:var(--accent);margin-bottom:2px;">${escapeHTML(m.sender || 'System')}</div>
                            <div style="white-space:pre-wrap;word-break:break-word;">${escapeHTML(m.message || m.type || '')}</div>
                            <div style="font-size:10px;color:var(--text-muted);margin-top:3px;text-align:right;">${escapeHTML([m.date, m.time].filter(Boolean).join(' '))}</div>
                        </div>
                    </div>
                `;
            }).join('');
        }

        async function loadPage(p) {
            moreBtn.disabled = true;
            moreBtn.textContent = 'Loading…';
            try {
                const r = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/chats/${encodeURIComponent(chatId)}/messages?limit=150&page=${p}`);
                const data = await r.json();
                if (!r.ok || !data.ok) throw new Error(data.error || 'Failed to load chat messages');
                totalMsgs = Number(data.total || 0);
                allLoadedMsgs = allLoadedMsgs.concat(data.messages || []);
                const parts = Array.isArray(data.chat?.participants) && data.chat.participants.length
                    ? data.chat.participants.join(', ')
                    : (data.chat?.display_name || 'WhatsApp Chat');
                metaEl.textContent = `${parts} · ${totalMsgs.toLocaleString()} total messages`;
                countEl.textContent = `Showing ${allLoadedMsgs.length.toLocaleString()} of ${totalMsgs.toLocaleString()}`;
                if (data.hasMore) {
                    moreBtn.classList.remove('hidden');
                    moreBtn.disabled = false;
                    moreBtn.textContent = 'Load Next 150 Messages';
                } else {
                    moreBtn.classList.add('hidden');
                }
                renderMessages();
            } catch (err) {
                bodyEl.innerHTML = `<div style="text-align:center;color:var(--danger);font-size:13px;padding:24px;">${escapeHTML(err.message)}</div>`;
                moreBtn.classList.add('hidden');
            }
        }

        filterEl.addEventListener('input', renderMessages);
        moreBtn.addEventListener('click', () => {
            currentPage += 1;
            loadPage(currentPage);
        });
        loadPage(1);
    }

    function bindUserRowEvents(list, isGuestSection) {
        // Manage plan modal
        list.querySelectorAll('.user-plan-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const uid = btn.dataset.uid;
                const email = btn.dataset.email;
                const currentPlan = btn.dataset.plan;
                const trialExp = btn.dataset.trial ? Number(btn.dataset.trial) : null;
                const isTrialActive = Boolean(trialExp && trialExp > Date.now());

                const trialInfo = trialExp
                    ? (isTrialActive
                        ? `Active — expires ${new Date(trialExp).toLocaleString()}`
                        : `Expired on ${new Date(trialExp).toLocaleString()}`)
                    : 'Not configured';

                const statusBadge = isTrialActive
                    ? `<span style="font-size:11px;font-weight:700;color:var(--success);display:inline-flex;align-items:center;gap:5px;background:rgba(16,185,129,0.12);padding:2px 8px;border-radius:99px;border:1px solid rgba(16,185,129,0.25);"><span style="width:6px;height:6px;border-radius:50%;background:var(--success);display:inline-block;box-shadow:0 0 6px var(--success);"></span>Active</span>`
                    : `<span style="font-size:11px;font-weight:700;color:var(--danger);display:inline-flex;align-items:center;gap:5px;background:var(--danger-bg);padding:2px 8px;border-radius:99px;border:1px solid var(--danger);"><span style="width:6px;height:6px;border-radius:50%;background:var(--danger);display:inline-block;"></span>${trialExp ? 'Expired' : 'No Trial'}</span>`;

                const modal = document.createElement('div');
                modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;animation:fadeIn 0.15s ease;';
                modal.innerHTML = `
                    <div style="background:var(--card-bg);border:1px solid var(--border);border-radius:16px;max-width:440px;width:100%;box-shadow:0 24px 60px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.06);overflow:hidden;">
                        <div style="padding:16px 20px;border-bottom:1px solid var(--border);background:var(--bg-alt);display:flex;justify-content:space-between;align-items:center;">
                            <div>
                                <h3 style="font-weight:700;font-size:16px;color:var(--text-primary);margin:0;letter-spacing:-0.01em;">Manage User Plan</h3>
                                <p style="font-size:12px;color:var(--text-muted);margin:3px 0 0;font-family:monospace;">${email}</p>
                            </div>
                            <button id="plan-modal-x" style="border:1px solid var(--border);background:var(--card-bg);width:32px;height:32px;border-radius:8px;font-size:15px;color:var(--text-muted);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.15s;" onmouseover="this.style.color='var(--text-primary)';this.style.background='var(--bg-hover)'" onmouseout="this.style.color='var(--text-muted)';this.style.background='var(--card-bg)'">✕</button>
                        </div>
                        <div style="padding:20px;">
                            <div style="margin-bottom:16px;">
                                <label style="display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--text-muted);margin-bottom:6px;">Plan Tier</label>
                                <select id="plan-modal-plan" style="width:100%;border:1px solid var(--border);border-radius:10px;padding:10px 12px;font-size:13px;font-weight:600;outline:none;background:var(--input-bg);color:var(--text-primary);cursor:pointer;">
                                    <option value="free" ${currentPlan === 'free' ? 'selected' : ''}>Free Tier</option>
                                    <option value="trial" ${currentPlan === 'trial' ? 'selected' : ''}>Trial Tier (72h default)</option>
                                    <option value="paid" ${currentPlan === 'paid' ? 'selected' : ''}>Paid Subscription</option>
                                </select>
                            </div>
                            <div style="margin-bottom:16px;padding:12px 14px;background:var(--bg-page);border-radius:10px;border:1px solid var(--border);">
                                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                                    <span style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;">Trial Status</span>
                                    ${statusBadge}
                                </div>
                                <p style="font-size:12px;color:var(--text-primary);margin:0;font-weight:500;">${trialInfo}</p>
                            </div>
                            <div style="margin-bottom:16px;">
                                <label style="display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--text-muted);margin-bottom:6px;">Extend Trial Duration</label>
                                <input id="plan-modal-hours" type="number" placeholder="Enter hours (e.g. 72)" min="1" style="width:100%;border:1px solid var(--border);border-radius:10px;padding:10px 12px;font-size:13px;outline:none;background:var(--input-bg);color:var(--text-primary);margin-bottom:8px;">
                                <div style="display:flex;gap:8px;">
                                    <button id="plan-modal-quick-24" type="button" class="btn-subtle" style="flex:1;padding:8px 0;font-size:12px;font-weight:600;border-radius:8px;text-align:center;">+24h (1d)</button>
                                    <button id="plan-modal-quick-72" type="button" class="btn-subtle" style="flex:1;padding:8px 0;font-size:12px;font-weight:600;border-radius:8px;text-align:center;">+72h (3d)</button>
                                    <button id="plan-modal-quick-168" type="button" class="btn-subtle" style="flex:1;padding:8px 0;font-size:12px;font-weight:600;border-radius:8px;text-align:center;">+7d (1w)</button>
                                </div>
                            </div>
                            <div style="margin-bottom:16px;padding:12px 14px;background:var(--bg-page);border-radius:10px;border:1px solid var(--border);">
                                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                                    <div>
                                        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--text-primary);">Security & Sessions</div>
                                        <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">Terminate all active user logins immediately</div>
                                    </div>
                                    <button id="plan-modal-revoke-btn" type="button" class="btn-subtle btn-subtle-danger" style="font-size:11px;padding:6px 12px;font-weight:600;white-space:nowrap;cursor:pointer;">Revoke All Sessions</button>
                                </div>
                            </div>
                            <div id="plan-modal-msg" style="display:none;font-size:12px;font-weight:600;padding:10px 12px;border-radius:8px;margin-bottom:14px;"></div>
                        </div>
                        <div style="padding:14px 20px;border-top:1px solid var(--border);background:var(--bg-alt);display:flex;gap:10px;justify-content:flex-end;">
                            <button id="plan-modal-cancel" type="button" class="btn-subtle" style="padding:8px 16px;border-radius:8px;font-size:12px;font-weight:600;">Cancel</button>
                            <button id="plan-modal-save" type="button" style="padding:8px 20px;border-radius:8px;font-size:12px;font-weight:700;color:#ffffff;background:var(--accent);border:none;cursor:pointer;box-shadow:0 2px 10px rgba(192,132,252,0.35);transition:opacity 0.15s ease;" onmouseover="this.style.opacity='0.9'" onmouseout="this.style.opacity='1'">Save Changes</button>
                        </div>
                    </div>
                `;
                document.body.appendChild(modal);
                modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
                modal.querySelector('#plan-modal-cancel').addEventListener('click', () => modal.remove());
                modal.querySelector('#plan-modal-x')?.addEventListener('click', () => modal.remove());

                modal.querySelector('#plan-modal-quick-24').addEventListener('click', () => { modal.querySelector('#plan-modal-hours').value = '24'; });
                modal.querySelector('#plan-modal-quick-72').addEventListener('click', () => { modal.querySelector('#plan-modal-hours').value = '72'; });
                modal.querySelector('#plan-modal-quick-168').addEventListener('click', () => { modal.querySelector('#plan-modal-hours').value = '168'; });

                modal.querySelector('#plan-modal-revoke-btn')?.addEventListener('click', async () => {
                    const ok = await window.adminConfirm('Revoke All Sessions', `Force logout "${email}" across all devices now?\n\nAll existing cookies and tokens will be invalidated immediately.`, { danger: true });
                    if (!ok) return;
                    const btnRevoke = modal.querySelector('#plan-modal-revoke-btn');
                    const msgEl = modal.querySelector('#plan-modal-msg');
                    btnRevoke.disabled = true;
                    btnRevoke.textContent = 'Revoking...';
                    try {
                        const r = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/revoke-sessions`, { method: 'POST' });
                        const resData = await r.json();
                        if (!r.ok) throw new Error(resData.error || 'Failed');
                        msgEl.style.display = 'block';
                        msgEl.style.background = 'rgba(16, 185, 129, 0.15)';
                        msgEl.style.color = 'var(--success)';
                        msgEl.style.border = '1px solid var(--success)';
                        msgEl.textContent = '✓ All user sessions have been terminated.';
                        btnRevoke.textContent = 'Revoked ✓';
                        window.adminToast('User sessions revoked', 'success');
                    } catch (e) {
                        window.adminToast('Error: ' + e.message, 'error');
                        btnRevoke.disabled = false;
                        btnRevoke.textContent = 'Revoke All Sessions';
                    }
                });

                modal.querySelector('#plan-modal-save').addEventListener('click', async () => {
                    const newPlan = modal.querySelector('#plan-modal-plan').value;
                    const hours = modal.querySelector('#plan-modal-hours').value;
                    const msgEl = modal.querySelector('#plan-modal-msg');

                    const body = {};
                    if (newPlan !== currentPlan) body.plan = newPlan;
                    if (hours && Number(hours) > 0) body.trial_extends_hours = Number(hours);
                    if (newPlan === 'trial' && !hours && currentPlan !== 'trial') body.trial_extends_hours = 72;

                    if (Object.keys(body).length === 0) {
                        msgEl.style.display = 'block';
                        msgEl.style.background = 'var(--danger-bg)';
                        msgEl.style.color = 'var(--danger)';
                        msgEl.style.border = '1px solid var(--danger)';
                        msgEl.textContent = 'No changes to save';
                        return;
                    }

                    try {
                        const r = await fetch(`/api/admin/users/${uid}/plan`, {
                            method: 'PATCH',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify(body),
                        });
                        const data = await r.json();
                        if (!r.ok) throw new Error(data.error || 'Failed');
                        msgEl.style.display = 'block';
                        msgEl.style.background = 'rgba(16, 185, 129, 0.15)';
                        msgEl.style.color = 'var(--success)';
                        msgEl.style.border = '1px solid var(--success)';
                        msgEl.textContent = `✓ Plan updated successfully to ${data.user.plan.toUpperCase()}`;
                        setTimeout(async () => { modal.remove(); await loadUsers(); }, 800);
                    } catch (err) {
                        msgEl.style.display = 'block';
                        msgEl.style.background = 'var(--danger-bg)';
                        msgEl.style.color = 'var(--danger)';
                        msgEl.style.border = '1px solid var(--danger)';
                        msgEl.textContent = err.message;
                    }
                });
            });
        });

        // Expand chats
        list.querySelectorAll('.user-chats-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const uid = btn.dataset.uid;
                const count = Number(btn.dataset.count) || 0;
                const defaultLabel = `Chats (${count})`;
                const area = list.querySelector(`[data-chats-for="${uid}"]`);
                const expandRow = document.getElementById(`expand-row-${uid}`);
                if (!area.classList.contains('hidden')) {
                    area.classList.add('hidden');
                    if (expandRow && list.querySelector(`[data-ai-logs-for="${uid}"]`).classList.contains('hidden')) {
                        expandRow.classList.add('hidden');
                    }
                    btn.textContent = defaultLabel;
                    btn.style.borderColor = '';
                    btn.style.color = '';
                    return;
                }
                if (expandRow) expandRow.classList.remove('hidden');
                area.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--text-muted);">Loading chats...</div>';
                area.classList.remove('hidden');
                btn.textContent = 'Chats ▴';
                btn.style.borderColor = 'var(--accent)';
                btn.style.color = 'var(--accent)';
                try {
                    const chats = await (await fetch(`/api/admin/users/${encodeURIComponent(uid)}/chats`)).json();
                    const isGuest = String(uid).startsWith('gst_') || isGuestSection;
                    const impersonateUrl = `/api/admin/impersonate/start?uid=${encodeURIComponent(uid)}`;
                    const loginAsBtnHtml = `<button type="button" data-impersonate-url="${escapeHTML(impersonateUrl)}" class="admin-impersonate-btn" style="padding:4px 10px;font-size:11px;font-weight:600;border-radius:6px;border:1px solid var(--accent);background:rgba(192,132,252,0.12);color:var(--accent);cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.15s ease;"><span>🔑</span> ${isGuest ? 'Login As Guest' : 'Login As User'}</button>`;

                    if (!chats.length) {
                        const noTitle = isGuest ? 'No chats imported in this guest session' : 'No WhatsApp chats uploaded yet';
                        const noDesc = isGuest ? 'This guest has not imported any WhatsApp chats yet. You can still login to inspect their guest session.' : 'This user has not imported any chats yet. You can still login to their account to test or assist.';
                        area.innerHTML = `
                            <div style="background:var(--bg-page);border-radius:8px;overflow:hidden;border:1px solid var(--border);">
                                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border);background:var(--bg-page);">
                                    <div style="display:flex;align-items:center;gap:6px;">
                                        <span style="font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--text-primary);">Uploaded Chats</span>
                                        <span style="font-size:10px;padding:1px 6px;border-radius:10px;background:var(--bg-alt);color:var(--text-muted);font-weight:600;">0</span>
                                    </div>
                                    <div style="display:flex;align-items:center;gap:8px;">
                                        ${loginAsBtnHtml}
                                        <button class="chats-close-btn" style="border:none;background:transparent;cursor:pointer;color:var(--text-muted);font-size:16px;line-height:1;padding:2px 4px;" title="Close chats">×</button>
                                    </div>
                                </div>
                                <div style="padding:22px 16px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:8px;">
                                    <div style="width:38px;height:38px;border-radius:50%;background:rgba(192,132,252,0.12);display:flex;align-items:center;justify-content:center;font-size:18px;">💬</div>
                                    <div style="font-size:13px;font-weight:600;color:var(--text-primary);">${noTitle}</div>
                                    <p style="font-size:12px;color:var(--text-muted);margin:0;max-width:320px;line-height:1.4;">${noDesc}</p>
                                    <button type="button" data-impersonate-url="${escapeHTML(impersonateUrl)}" class="admin-impersonate-btn" style="margin-top:6px;padding:7px 16px;font-size:12px;font-weight:700;border-radius:8px;border:none;background:var(--accent);color:#ffffff;cursor:pointer;display:inline-flex;align-items:center;gap:6px;box-shadow:0 2px 10px rgba(192,132,252,0.35);"><span>🔑</span> ${isGuest ? 'Login As Guest' : 'Login As User'}</button>
                                </div>
                            </div>
                        `;
                        area.querySelectorAll('.admin-impersonate-btn').forEach(ib => ib.addEventListener('click', () => { window.location.href = ib.dataset.impersonateUrl; }));
                        area.querySelector('.chats-close-btn')?.addEventListener('click', () => {
                            area.classList.add('hidden');
                            area.innerHTML = '';
                            btn.textContent = defaultLabel;
                            btn.style.borderColor = '';
                            btn.style.color = '';
                            const expandRow = document.getElementById(`expand-row-${uid}`);
                            if (expandRow && list.querySelector(`[data-ai-logs-for="${uid}"]`).classList.contains('hidden')) {
                                expandRow.classList.add('hidden');
                            }
                        });
                        return;
                    }
                    const isMob = window.matchMedia('(max-width: 768px)').matches;
                    if (isMob) {
                        area.innerHTML = '<div style="background:var(--bg-page);border-radius:8px;overflow:hidden;border:1px solid var(--border);">' +
                            '<div style="padding:8px 12px;border-bottom:1px solid var(--border);background:var(--bg-page);display:flex;justify-content:space-between;align-items:center;">' +
                                '<div style="display:flex;align-items:center;gap:6px;"><span style="font-size:11px;font-weight:700;color:var(--text-primary);text-transform:uppercase;">Chats</span><span style="font-size:10px;padding:1px 6px;border-radius:10px;background:var(--bg-alt);color:var(--text-muted);font-weight:600;">' + chats.length + '</span></div>' +
                                '<div style="display:flex;align-items:center;gap:8px;">' + loginAsBtnHtml + '<button class="chats-close-btn" style="border:none;background:transparent;cursor:pointer;color:var(--text-muted);font-size:16px;line-height:1;padding:2px 4px;">×</button></div>' +
                            '</div>' +
                            chats.map(c => {
                                const rawCName = (c.display_name || c.folder_name || 'Chat').replace('WhatsApp Chat - ', '');
                                const name = escapeHTML(rawCName);
                                const del = c.deleted_by_user ? ' <span class="badge badge-expired" style="font-size:9px;">deleted</span>' : '';
                                const claimed = c.claimed_by_email ? ` <span class="badge" style="font-size:9px;background:rgba(59,130,246,0.15);color:#3b82f6;border:1px solid rgba(59,130,246,0.3);">claimed by ${escapeHTML(c.claimed_by_email)}</span>` : '';
                                const sizeStr = c.size_bytes ? formatBytes(c.size_bytes) : '0 B';
                                const restoreBtn = c.deleted_by_user ? '<button data-admin-restore-chat="' + escapeHTML(c.id) + '" data-uid="' + escapeHTML(uid) + '" style="padding:5px 10px;font-size:11px;font-weight:600;border-radius:6px;border:1px solid rgba(16,185,129,0.35);background:var(--card-bg);color:#10b981;cursor:pointer;">Restore</button>' : '';
                                
                                return '<div data-admin-chat-row="' + escapeHTML(c.id) + '" style="padding:10px;border-bottom:1px solid var(--bg-alt);">' +
                                    '<div style="font-weight:600;font-size:13px;color:var(--text-primary);margin-bottom:4px;">' + name + del + claimed + '</div>' +
                                    '<div style="display:flex;gap:12px;font-size:11px;color:var(--text-muted);margin-bottom:6px;">' +
                                        '<span>' + (Number(c.message_count) || 0) + ' msgs</span>' +
                                        '<span>' + escapeHTML(sizeStr) + '</span>' +
                                        '<span>' + escapeHTML(formatDateTime(c.created_at)) + '</span>' +
                                    '</div>' +
                                    '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">' +
                                        '<button data-admin-read-chat="' + escapeHTML(c.id) + '" data-uid="' + escapeHTML(uid) + '" data-cname="' + name + '" style="padding:5px 10px;font-size:11px;font-weight:700;border-radius:6px;border:1px solid var(--border);background:var(--card-bg);color:var(--text-primary);cursor:pointer;">👁️ Read</button>' +
                                        '<a href="/api/admin/users/' + encodeURIComponent(uid) + '/chats/' + encodeURIComponent(c.id) + '/download" download style="padding:5px 10px;font-size:11px;font-weight:600;border-radius:6px;border:1px solid var(--border);background:var(--card-bg);color:var(--text-primary);text-decoration:none;" title="Download chat folder as .zip">ZIP</a>' +
                                        '<button data-admin-open-chat="' + escapeHTML(c.id) + '" data-uid="' + escapeHTML(uid) + '" data-folder="' + escapeHTML(c.folder_name) + '" style="padding:5px 12px;font-size:11px;font-weight:700;border-radius:6px;border:1px solid var(--accent);background:rgba(192,132,252,0.14);color:var(--accent);cursor:pointer;" title="Login to account and open this chat">💬 Open Chat</button>' +
                                        restoreBtn +
                                        '<button data-admin-del-chat="' + escapeHTML(c.id) + '" data-uid="' + escapeHTML(uid) + '" data-cname="' + name + '" style="padding:5px 10px;font-size:11px;font-weight:600;border-radius:6px;border:1px solid rgba(239,68,68,0.35);background:var(--card-bg);color:var(--danger);cursor:pointer;">Del</button>' +
                                    '</div></div>';
                            }).join('') +
                        '</div>';
                    } else {
                        area.innerHTML = `
                            <div style="background:var(--bg-page);border-radius:8px;overflow:hidden;border:1px solid var(--border);">
                                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border);background:var(--bg-page);">
                                    <div style="display:flex;align-items:center;gap:8px;">
                                        <span style="font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--text-primary);">Uploaded Chats</span>
                                        <span style="font-size:10px;padding:1px 6px;border-radius:10px;background:var(--bg-alt);color:var(--text-muted);font-weight:600;">${chats.length}</span>
                                    </div>
                                    <div style="display:flex;align-items:center;gap:8px;">
                                        ${loginAsBtnHtml}
                                        <button class="chats-close-btn" style="border:none;background:transparent;cursor:pointer;color:var(--text-muted);font-size:16px;line-height:1;padding:2px 4px;" title="Close chats">×</button>
                                    </div>
                                </div>
                                <div style="display:flex;align-items:center;gap:8px;padding:6px 10px;font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text-muted);border-bottom:1px solid var(--border);background:rgba(0,0,0,0.06);">
                                    <div style="flex:1;min-width:0;">Chat Name</div>
                                    <div style="width:70px;text-align:center;flex-shrink:0;">Size</div>
                                    <div style="width:70px;text-align:center;flex-shrink:0;">Messages</div>
                                    <div style="width:120px;flex-shrink:0;">Imported</div>
                                    <div style="width:230px;text-align:right;flex-shrink:0;">Actions</div>
                                </div>
                                ${chats.map(c => {
                                    const safeCName = escapeHTML((c.display_name || c.folder_name || 'Chat').replace('WhatsApp Chat - ', ''));
                                    return `
                                    <div style="padding:6px 10px;border-bottom:1px solid var(--bg-alt);display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;" data-admin-chat-row="${escapeHTML(c.id)}">
                                        <div style="flex:1;min-width:0;">
                                            <div style="font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                                <span>${safeCName}</span>
                                                ${c.deleted_by_user ? '<span class="badge badge-expired" style="margin-left:4px;">deleted</span>' : ''}
                                                ${c.claimed_by_email ? `<span class="badge" style="margin-left:4px;font-size:9px;background:rgba(59,130,246,0.15);color:#3b82f6;border:1px solid rgba(59,130,246,0.3);">claimed by ${escapeHTML(c.claimed_by_email)}</span>` : ''}
                                            </div>
                                        </div>
                                        <div style="width:70px;text-align:center;color:var(--text-secondary);flex-shrink:0;">${c.size_bytes ? formatBytes(c.size_bytes) : '0 B'}</div>
                                        <div style="width:70px;text-align:center;color:var(--text-secondary);flex-shrink:0;">${Number(c.message_count) || 0}</div>
                                        <div style="width:120px;color:var(--text-muted);font-size:11px;flex-shrink:0;">${escapeHTML(formatDateTime(c.created_at))}</div>
                                        <div style="width:230px;display:flex;align-items:center;justify-content:flex-end;gap:5px;flex-shrink:0;">
                                            <button data-admin-read-chat="${escapeHTML(c.id)}" data-uid="${escapeHTML(uid)}" data-cname="${safeCName}" class="btn-subtle" style="font-size:11px;padding:3px 7px;" title="Read chat messages directly inside Admin">👁️ Read</button>
                                            <a href="/api/admin/users/${encodeURIComponent(uid)}/chats/${encodeURIComponent(c.id)}/download" download class="btn-subtle" style="text-decoration:none;font-size:10px;padding:3px 7px;" title="Download chat folder as .zip">ZIP</a>
                                            <button data-admin-open-chat="${escapeHTML(c.id)}" data-uid="${escapeHTML(uid)}" data-folder="${escapeHTML(c.folder_name)}" class="btn-subtle" style="font-size:11px;font-weight:700;padding:3px 8px;color:var(--accent);border-color:var(--accent);background:rgba(192,132,252,0.12);cursor:pointer;" title="Login to account and open this chat">💬 Open</button>
                                            ${c.deleted_by_user ? `<button data-admin-restore-chat="${escapeHTML(c.id)}" data-uid="${escapeHTML(uid)}" class="btn-subtle" style="font-size:10px;padding:3px 6px;color:#10b981;">Restore</button>` : ''}
                                            <button data-admin-del-chat="${escapeHTML(c.id)}" data-uid="${escapeHTML(uid)}" data-cname="${safeCName}" class="btn-subtle btn-subtle-danger" style="font-size:10px;padding:3px 6px;">Del</button>
                                        </div>
                                    </div>
                                `;
                                }).join('')}
                            </div>
                        `;
                    }

                    area.querySelectorAll('.admin-impersonate-btn').forEach(ib => ib.addEventListener('click', () => { window.location.href = ib.dataset.impersonateUrl; }));

                    area.querySelector('.chats-close-btn')?.addEventListener('click', () => {
                        area.classList.add('hidden');
                        area.innerHTML = '';
                        btn.textContent = defaultLabel;
                        btn.style.borderColor = '';
                        btn.style.color = '';
                        const expandRow = document.getElementById(`expand-row-${uid}`);
                        if (expandRow && list.querySelector(`[data-ai-logs-for="${uid}"]`).classList.contains('hidden')) {
                            expandRow.classList.add('hidden');
                        }
                    });

                    area.querySelectorAll('[data-admin-read-chat]').forEach(readBtn => {
                        readBtn.addEventListener('click', () => {
                            openAdminChatViewer(readBtn.dataset.uid, readBtn.dataset.adminReadChat, readBtn.dataset.cname);
                        });
                    });

                    area.querySelectorAll('[data-admin-open-chat]').forEach(openBtn => {
                        openBtn.addEventListener('click', () => {
                            const folder = openBtn.dataset.folder;
                            window.location.href = `/api/admin/impersonate/start?uid=${encodeURIComponent(uid)}&chat=${encodeURIComponent(folder)}`;
                        });
                    });

                    area.querySelectorAll('[data-admin-del-chat]').forEach(delBtn => {
                        delBtn.addEventListener('click', async () => {
                            const chatId = delBtn.dataset.adminDelChat;
                            const cname = delBtn.dataset.cname;
                            const ok = await window.adminConfirm('Delete Uploaded Chat', `Permanently delete "${cname}"?`, { danger: true });
                            if (!ok) return;
                            delBtn.textContent = '...';
                            delBtn.disabled = true;
                            try {
                                const r = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/chats/${encodeURIComponent(chatId)}`, { method: 'DELETE' });
                                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                                area.querySelector(`[data-admin-chat-row="${chatId}"]`)?.remove();
                                window.adminToast('Chat deleted', 'success');
                            } catch (err) {
                                window.adminToast('Error: ' + err.message, 'error');
                                delBtn.textContent = 'Del';
                                delBtn.disabled = false;
                            }
                        });
                    });

                    area.querySelectorAll('[data-admin-restore-chat]').forEach(restoreBtn => {
                        restoreBtn.addEventListener('click', async () => {
                            const chatId = restoreBtn.dataset.adminRestoreChat;
                            const uidTarget = restoreBtn.dataset.uid;
                            restoreBtn.textContent = '...';
                            restoreBtn.disabled = true;
                            try {
                                const r = await fetch(`/api/admin/users/${encodeURIComponent(uidTarget)}/chats/${encodeURIComponent(chatId)}/restore`, { method: 'PATCH' });
                                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                                window.adminToast('Chat restored', 'success');
                                btn.click();
                            } catch (err) {
                                window.adminToast('Error: ' + err.message, 'error');
                                restoreBtn.textContent = 'Restore';
                                restoreBtn.disabled = false;
                            }
                        });
                    });
                } catch (err) {
                    area.innerHTML = `<div style="background:var(--danger-bg);border:1px solid var(--danger);border-radius:8px;padding:10px;text-align:center;font-size:12px;color:var(--danger);">${err.message}</div>`;
                }
            });
        });

        // AI Logs expand
        list.querySelectorAll('.user-ai-logs-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const uid = btn.dataset.uid;
                const area = list.querySelector(`[data-ai-logs-for="${uid}"]`);
                const expandRow = document.getElementById(`expand-row-${uid}`);
                if (!area.classList.contains('hidden')) {
                    area.classList.add('hidden');
                    if (expandRow && list.querySelector(`[data-chats-for="${uid}"]`).classList.contains('hidden')) {
                        expandRow.classList.add('hidden');
                    }
                    btn.textContent = 'Logs';
                    btn.style.borderColor = '';
                    btn.style.color = '';
                    return;
                }
                if (expandRow) expandRow.classList.remove('hidden');
                area.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--text-muted);">Loading AI logs...</div>';
                area.classList.remove('hidden');
                btn.textContent = 'Logs ▴';
                btn.style.borderColor = '#f59e0b';
                btn.style.color = '#f59e0b';
                try {
                    const convs = await (await fetch(`/api/admin/users/${uid}/conversations`)).json();
                    if (!convs.length) {
                        area.innerHTML = '<div style="background:var(--bg-page);border-radius:8px;padding:12px;text-align:center;font-size:12px;color:var(--text-muted);border:1px solid var(--border);">No AI or Assistant conversations found for this user</div>';
                        return;
                    }

                    const chatAiConvs = convs.filter(c => !c.is_assistant && c.id !== 'kotha_assistant');
                    const asstConvs = convs.filter(c => c.is_assistant || c.id === 'kotha_assistant');

                    area.innerHTML = `
                        <div style="background:var(--bg-page);border-radius:8px;overflow:hidden;border:1px solid var(--border);">
                            <div style="padding:7px 12px;border-bottom:1px solid var(--border);background:var(--bg-page);display:flex;align-items:center;justify-content:space-between;">
                                <div style="display:flex;align-items:center;gap:8px;">
                                    <span style="font-size:11px;font-weight:700;color:var(--text-primary);text-transform:uppercase;letter-spacing:0.04em;">User AI & Support History</span>
                                    <span style="font-size:10px;padding:1px 7px;border-radius:10px;background:rgba(245,158,11,0.15);color:#f59e0b;font-weight:700;">${convs.length} Total</span>
                                </div>
                                <div style="display:flex;align-items:center;gap:6px;">
                                    <button data-uid="${uid}" class="ai-logs-clear-all-btn btn-subtle btn-subtle-danger" style="font-size:10px;padding:2px 8px;font-weight:600;" title="Permanently clear all AI chats for this user">Clear All</button>
                                    <button class="ai-logs-close-btn" style="border:none;background:transparent;cursor:pointer;color:var(--text-muted);font-size:16px;line-height:1;padding:2px 4px;">×</button>
                                </div>
                            </div>

                            <!-- Section 1: WhatsApp Chat AI (Persona) -->
                            <div style="padding:10px 12px;border-bottom:1px solid var(--border);background:var(--card-bg);">
                                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                                    <div style="display:flex;align-items:center;gap:6px;">
                                        <span style="font-size:11px;font-weight:700;color:var(--accent);text-transform:uppercase;letter-spacing:0.03em;">💬 Uploaded WhatsApp Chat AI</span>
                                        <span style="font-size:10px;font-weight:700;padding:1px 6px;border-radius:8px;background:rgba(192,132,252,0.15);color:var(--accent);">${chatAiConvs.length}</span>
                                    </div>
                                    <span style="font-size:10px;color:var(--text-muted);">Conversations with AI personas generated from exported chats</span>
                                </div>
                                ${chatAiConvs.length === 0 ? `<div style="font-size:11px;color:var(--text-muted);padding:6px 2px;font-style:italic;">No WhatsApp Chat AI conversations yet.</div>` : `
                                    <div style="display:flex;flex-direction:column;gap:4px;">
                                        ${chatAiConvs.map(c => `
                                            <div style="padding:6px 10px;background:var(--bg-page);border:1px solid var(--border);border-radius:6px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                                <div style="flex:1;min-width:0;">
                                                    <div style="font-weight:600;font-size:12px;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(c.title || 'Untitled Chat AI')}</div>
                                                    <div style="font-size:10px;color:var(--text-muted);">${c.chat_folder ? escapeHTML(c.chat_folder.replace(/^WhatsApp Chat - /i, '')) : ''} &middot; ${Number(c.msg_count) || 0} msgs &middot; ${escapeHTML(formatDateTime(c.updated_at))}</div>
                                                </div>
                                                <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">
                                                    <button data-uid="${escapeHTML(uid)}" data-convid="${escapeHTML(c.id)}" class="ai-log-view-btn btn-subtle" style="font-size:10px;padding:2px 7px;">View</button>
                                                    <a href="/api/admin/users/${encodeURIComponent(uid)}/conversations/${encodeURIComponent(c.id)}/download" class="btn-subtle" style="font-size:10px;padding:2px 7px;text-decoration:none;">TXT</a>
                                                    <button data-uid="${escapeHTML(uid)}" data-convid="${escapeHTML(c.id)}" class="ai-log-del-btn btn-subtle btn-subtle-danger" style="font-size:10px;padding:2px 7px;" title="Delete this conversation">Del</button>
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                `}
                            </div>

                            <!-- Section 2: Kotha Assistant Support -->
                            <div style="padding:10px 12px;background:var(--card-bg);">
                                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                                    <div style="display:flex;align-items:center;gap:6px;">
                                        <span style="font-size:11px;font-weight:700;color:#10b981;text-transform:uppercase;letter-spacing:0.03em;">🤖 Kotha Assistant Support Messages</span>
                                        <span style="font-size:10px;font-weight:700;padding:1px 6px;border-radius:8px;background:rgba(16,185,129,0.15);color:#10b981;">${asstConvs.length > 0 ? (Number(asstConvs[0].msg_count) + ' msgs') : '0'}</span>
                                    </div>
                                    <span style="font-size:10px;color:var(--text-muted);">Direct questions & inquiries asked to official Kotha bot</span>
                                </div>
                                ${asstConvs.length === 0 ? `<div style="font-size:11px;color:var(--text-muted);padding:6px 2px;font-style:italic;">No Kotha Assistant messages yet.</div>` : `
                                    <div style="display:flex;flex-direction:column;gap:4px;">
                                        ${asstConvs.map(c => `
                                            <div style="padding:6px 10px;background:var(--bg-page);border:1px solid var(--border);border-radius:6px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                                <div style="flex:1;min-width:0;">
                                                    <div style="font-weight:600;font-size:12px;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(c.title || 'Kotha Assistant Support Session')}</div>
                                                    <div style="font-size:10px;color:var(--text-muted);">${Number(c.msg_count) || 0} messages logged &middot; Last message: ${escapeHTML(formatDateTime(c.updated_at))}</div>
                                                </div>
                                                <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">
                                                    <button data-uid="${escapeHTML(uid)}" data-convid="${escapeHTML(c.id)}" class="ai-log-view-btn btn-subtle" style="font-size:10px;padding:2px 7px;">View</button>
                                                    <a href="/api/admin/users/${encodeURIComponent(uid)}/conversations/${encodeURIComponent(c.id)}/download" class="btn-subtle" style="font-size:10px;padding:2px 7px;text-decoration:none;">TXT</a>
                                                    <button data-uid="${escapeHTML(uid)}" data-convid="${escapeHTML(c.id)}" class="ai-log-del-btn btn-subtle btn-subtle-danger" style="font-size:10px;padding:2px 7px;" title="Clear assistant messages">Del</button>
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                `}
                            </div>
                        </div>
                    `;

                    area.querySelector('.ai-logs-close-btn')?.addEventListener('click', () => {
                        area.classList.add('hidden');
                        area.innerHTML = '';
                        btn.textContent = 'Logs';
                        btn.style.borderColor = '';
                        btn.style.color = '';
                        const expandRow = document.getElementById(`expand-row-${uid}`);
                        if (expandRow && list.querySelector(`[data-chats-for="${uid}"]`).classList.contains('hidden')) {
                            expandRow.classList.add('hidden');
                        }
                    });

                    area.querySelector('.ai-logs-clear-all-btn')?.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        const ok = await window.adminConfirm('Clear All AI Logs', 'DELETE ALL AI conversations for this user?\n\nThis permanently removes all conversation history. This cannot be undone.', { danger: true });
                        if (!ok) return;
                        try {
                            const r = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/conversations`, { method: 'DELETE' });
                            const resData = await r.json();
                            if (!r.ok) throw new Error(resData.error || 'Failed');
                            window.adminToast('All AI conversations cleared', 'success');
                            btn.click();
                            btn.click();
                        } catch (err) {
                            window.adminToast('Error wiping conversations: ' + err.message, 'error');
                        }
                    });

                    area.querySelectorAll('.ai-log-del-btn').forEach(delBtn => {
                        delBtn.addEventListener('click', async (e) => {
                            e.stopPropagation();
                            const cId = delBtn.dataset.convid;
                            const uId = delBtn.dataset.uid;
                            const ok = await window.adminConfirm('Delete Conversation', 'Permanently delete this AI conversation?', { danger: true });
                            if (!ok) return;
                            delBtn.textContent = '...';
                            delBtn.disabled = true;
                            try {
                                const r = await fetch(`/api/admin/users/${encodeURIComponent(uId)}/conversations/${encodeURIComponent(cId)}`, { method: 'DELETE' });
                                const resData = await r.json();
                                if (!r.ok) throw new Error(resData.error || 'Failed');
                                window.adminToast('Conversation deleted', 'success');
                                btn.click();
                                btn.click();
                            } catch (err) {
                                window.adminToast('Error deleting conversation: ' + err.message, 'error');
                                delBtn.textContent = 'Del';
                                delBtn.disabled = false;
                            }
                        });
                    });

                    area.querySelectorAll('.ai-log-view-btn').forEach(vBtn => {
                        vBtn.addEventListener('click', async () => {
                            const convId = vBtn.dataset.convid;
                            const convUid = vBtn.dataset.uid;
                            try {
                                const data = await (await fetch(`/api/admin/users/${encodeURIComponent(convUid)}/conversations/${encodeURIComponent(convId)}`)).json();
                                const modal = document.createElement('div');
                                modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.6);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px;';
                                modal.innerHTML = `
                                    <div style="background:var(--card-bg);border-radius:16px;max-width:600px;width:100%;max-height:85vh;display:flex;flex-direction:column;box-shadow:0 20px 40px rgba(0,0,0,0.2);overflow:hidden;border:1px solid var(--border);">
                                        <div style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;background:var(--bg-page);">
                                            <div>
                                                <h4 style="font-weight:700;font-size:15px;color:var(--text-primary);margin:0;font-family:'Outfit',sans-serif;">${escapeHTML(data.title || 'AI Conversation')}</h4>
                                                <p style="font-size:11px;color:var(--text-muted);margin:2px 0 0;">${escapeHTML(data.chat_folder || '')} &middot; ${data.messages?.length || 0} messages</p>
                                            </div>
                                            <div style="display:flex;align-items:center;gap:8px;">
                                                <button class="ai-modal-del-btn" style="padding:4px 10px;font-size:11px;font-weight:600;border-radius:6px;border:1px solid rgba(239,68,68,0.35);background:var(--danger-bg);color:var(--danger);cursor:pointer;display:inline-flex;align-items:center;gap:4px;">🗑️ Delete</button>
                                                <button class="ai-log-popup-close" style="border:none;background:transparent;color:var(--text-muted);font-size:24px;line-height:1;cursor:pointer;transition:color 0.2s;">&times;</button>
                                            </div>
                                        </div>
                                        <div style="padding:20px;overflow-y:auto;flex:1;background:var(--bg-page);display:flex;flex-direction:column;gap:12px;">
                                            ${(data.messages || []).map(m => `
                                                <div style="display:flex;justify-content:${m.role === 'user' ? 'flex-end' : 'flex-start'};">
                                                    <div dir="auto" style="max-width:85%;padding:10px 14px;border-radius:14px;font-size:13.5px;line-height:1.5;box-shadow:0 1px 2px rgba(0,0,0,0.05);${m.role === 'user'
                                                        ? 'background:var(--accent);color:#ffffff;border-bottom-right-radius:4px;'
                                                        : 'background:var(--card-bg);color:var(--text-primary);border-bottom-left-radius:4px;border:1px solid var(--border);'}">
                                                        <div style="white-space:pre-wrap;word-wrap:break-word;">${escapeHTML(m.content || '')}</div>
                                                        <div style="font-size:10px;color:${m.role === 'user' ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)'};margin-top:4px;text-align:right;user-select:none;">
                                                            ${escapeHTML(new Date(m.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}))}
                                                        </div>
                                                    </div>
                                                </div>
                                            `).join('')}
                                        </div>
                                    </div>
                                `;
                                modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
                                modal.querySelector('.ai-log-popup-close').addEventListener('click', () => modal.remove());
                                modal.querySelector('.ai-modal-del-btn')?.addEventListener('click', async () => {
                                    const ok = await window.adminConfirm('Delete AI Conversation', 'Permanently delete this AI conversation and all its messages?', { danger: true });
                                    if (!ok) return;
                                    try {
                                        const r = await fetch(`/api/admin/users/${encodeURIComponent(convUid)}/conversations/${encodeURIComponent(convId)}`, { method: 'DELETE' });
                                        const resData = await r.json();
                                        if (!r.ok) throw new Error(resData.error || 'Failed');
                                        modal.remove();
                                        window.adminToast('Conversation deleted', 'success');
                                        btn.click();
                                        btn.click();
                                    } catch (err) {
                                        window.adminToast('Error deleting conversation: ' + err.message, 'error');
                                    }
                                });
                                document.body.appendChild(modal);
                            } catch (err) {
                                window.adminToast('Error loading conversation: ' + err.message, 'error');
                            }
                        });
                    });
                } catch (err) {
                    area.innerHTML = `<div style="background:var(--danger-bg);border:1px solid var(--danger);border-radius:8px;padding:10px;text-align:center;font-size:12px;color:var(--danger);">${escapeHTML(err.message)}</div>`;
                }
            });
        });

        // Suspend / Unsuspend user
        list.querySelectorAll('.user-suspend-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const uid = btn.dataset.uid;
                const email = btn.dataset.email || 'this user';
                const isCurrentlySuspended = btn.textContent.trim().toLowerCase().includes('unsuspend');
                const actionVerb = isCurrentlySuspended ? 'UNSUSPEND' : 'SUSPEND';
                const ok = await window.adminConfirm(
                    `${actionVerb} Account`,
                    `${actionVerb} account "${email}"?\n\n${isCurrentlySuspended ? 'The user will be able to log in again.' : 'The user will be blocked from logging in and all active sessions + sockets will be terminated immediately.'}`,
                    { danger: !isCurrentlySuspended, confirmText: actionVerb }
                );
                if (!ok) return;
                const originalText = btn.textContent;
                btn.textContent = '...';
                btn.disabled = true;
                try {
                    const r = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/suspend`, { method: 'POST' });
                    const resData = await r.json();
                    if (!r.ok) throw new Error(resData.error || 'Failed');
                    window.adminToast(`Account ${isCurrentlySuspended ? 'unsuspended' : 'suspended'}`, 'success');
                    await loadUsers();
                } catch (err) {
                    window.adminToast('Error: ' + err.message, 'error');
                    btn.textContent = originalText;
                    btn.disabled = false;
                }
            });
        });

        // Delete user / guest session
        list.querySelectorAll('.user-del-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const uid = btn.dataset.uid;
                const email = btn.dataset.email;
                const isGuest = String(uid).startsWith('gst_') || isGuestSection;
                const targetLabel = isGuest ? `guest session "${email || uid}"` : `user "${email}"`;
                const confirmMsg = isGuest
                    ? `DELETE ${targetLabel}?\n\nThis permanently removes guest files, uploaded chats, and AI conversation history.`
                    : `DELETE ${targetLabel}?\n\nThis permanently removes account, files, and AI conversations.`;
                const ok = await window.adminConfirm('Permanent Delete', confirmMsg, { danger: true });
                if (!ok) return;
                btn.textContent = '...';
                btn.disabled = true;
                try {
                    const r = await fetch(`/api/admin/users/${encodeURIComponent(uid)}`, { method: 'DELETE' });
                    const data = await r.json();
                    if (!r.ok) throw new Error(data.error || 'Failed');
                    window.adminToast('Deleted permanently', 'success');
                    await loadUsers();
                    await loadStats();
                } catch (err) {
                    window.adminToast('Error: ' + err.message, 'error');
                    btn.textContent = 'Del';
                    btn.disabled = false;
                }
            });
        });
    }

    // ---------- Integrations ----------
    async function loadIntegrations() {
        const data = await (await fetch('/api/admin/integrations')).json();
        const root = document.getElementById('integrations-root');
        if (!root) return;
        root.innerHTML = '';

        // Email card
        root.appendChild(integCard({
            title: 'Email (SMTP)',
            subtitle: 'Sends signup OTP codes, password resets & welcome emails (supports Admin Gmail App Password or Resend)',
            section: 'email',
            status: data.status.email,
            data: data.email,
            fields: [
                { k: 'smtp_host', label: 'SMTP host', placeholder: 'smtp.gmail.com', type: 'text' },
                { k: 'smtp_port', label: 'Port', placeholder: '587', type: 'text', half: true },
                { k: 'smtp_secure', label: 'Secure (TLS)', placeholder: 'false', type: 'text', half: true },
                { k: 'smtp_user', label: 'Username (e.g. Admin Gmail)', placeholder: me?.user?.email || 'admin@gmail.com', type: 'text' },
                { k: 'smtp_pass', label: 'App Password / API key', placeholder: '16-char Google App Password (no spaces needed)', type: 'password', secret: true },
                { k: 'email_from', label: 'From address', placeholder: `OnlineKotha <${me?.user?.email || 'noreply@onlinekotha.com'}>`, type: 'text' },
            ],
            extraButtons: `<button data-action="preset-gmail" class="btn-subtle">Use Admin Gmail Preset</button><button data-action="test-email" class="btn-subtle">Send test email</button>`,
        }));

        // Dodo card — global payments
        root.appendChild(integCard({
            title: 'Dodo Payments',
            subtitle: 'Merchant of Record — global cards, USD, tax handled automatically',
            section: 'dodo',
            status: data.status.dodo,
            data: data.dodo || {},
            fields: [
                { k: 'api_key',            label: 'API Key',            placeholder: 'test_...', type: 'password', secret: true },
                { k: 'product_id',         label: 'Lifetime Product ID', placeholder: 'pdt_...',  type: 'text', half: true },
                { k: 'monthly_product_id', label: 'Monthly Product ID',  placeholder: 'pdt_...',  type: 'text', half: true },
                { k: 'webhook_secret',     label: 'Webhook Secret',     placeholder: 'whsec_...',type: 'password', secret: true },
            ],
        }));

        // Google OAuth card
        root.appendChild(integCard({
            title: 'Google Sign-in',
            subtitle: 'Lets users sign in with their Google account',
            section: 'oauth',
            status: data.status.google,
            data: data.oauth,
            fields: [
                { k: 'google_client_id', label: 'Client ID', placeholder: 'xxx.apps.googleusercontent.com', type: 'text' },
                { k: 'google_client_secret', label: 'Client secret', placeholder: 'GOCSPX-xxx', type: 'password', secret: true },
            ],
        }));
    }

    function integCard({ title, subtitle, section, status, data, fields, extraButtons = '' }) {
        const card = document.createElement('div');
        card.className = 'admin-card';
        const statusBadge = status
            ? '<span class="badge badge-paid">Active</span>'
            : '<span class="badge">Off</span>';

        const fieldHtml = fields.map(f => {
            const meta = data[f.k] || { set: false };
            const placeholder = meta.set && f.secret
                ? `${meta.masked} (set — leave blank to keep)`
                : (meta.set && meta.value ? meta.value : f.placeholder);
            return `
                <div style="grid-column:${f.half ? 'span 1' : '1 / -1'};">
                    <label style="font-size:11px;font-weight:600;color:var(--text-muted);display:block;margin-bottom:4px;text-transform:uppercase;">${escapeHTML(f.label)}</label>
                    <input data-section="${escapeHTML(section)}" data-field="${escapeHTML(f.k)}" type="${escapeHTML(f.type)}"
                        placeholder="${escapeHTML(placeholder)}"
                        style="width:100%;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:12px;outline:none;"
                        autocomplete="off">
                </div>
            `;
        }).join('');

        card.innerHTML = `
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px;">
                <div>
                    <h3 style="font-weight:700;color:var(--text-primary);font-size:14px;margin:0;display:flex;align-items:center;gap:6px;">${escapeHTML(title)} ${statusBadge}</h3>
                    <p style="font-size:12px;color:var(--text-muted);margin:2px 0 0;">${escapeHTML(subtitle)}</p>
                </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:10px;">${fieldHtml}</div>
            <div style="display:flex;align-items:center;gap:6px;margin-top:14px;padding-top:12px;border-top:1px solid var(--bg-alt);flex-wrap:wrap;">
                <button data-action="save" data-section="${escapeHTML(section)}" style="background:var(--btn-dark);color:var(--btn-dark-text);font-weight:700;font-size:12px;border:none;border-radius:8px;padding:7px 14px;cursor:pointer;">Save</button>
                <button data-action="clear" data-section="${escapeHTML(section)}" class="btn-subtle btn-subtle-danger">Clear</button>
                ${extraButtons}
                <span data-msg-section="${escapeHTML(section)}" style="font-size:12px;font-weight:600;margin-left:6px;"></span>
            </div>
        `;

        card.querySelector('[data-action="save"]').addEventListener('click', () => saveIntegration(card, section));
        card.querySelector('[data-action="clear"]').addEventListener('click', () => clearIntegration(card, section, fields));
        const presetGmailBtn = card.querySelector('[data-action="preset-gmail"]');
        if (presetGmailBtn) {
            presetGmailBtn.addEventListener('click', () => {
                const adminEmail = (me?.user?.email || '').trim();
                const setVal = (f, v) => {
                    const el = card.querySelector(`input[data-section="email"][data-field="${f}"]`);
                    if (el && v) el.value = v;
                };
                setVal('smtp_host', 'smtp.gmail.com');
                setVal('smtp_port', '587');
                setVal('smtp_secure', 'false');
                if (adminEmail) {
                    setVal('smtp_user', adminEmail);
                    setVal('email_from', `OnlineKotha <${adminEmail}>`);
                }
                const passEl = card.querySelector('input[data-section="email"][data-field="smtp_pass"]');
                if (passEl) passEl.focus();
                setIntegMsg(card, 'email', 'Paste 16-char Google App Password & click Save', 'ok');
            });
        }
        const testBtn = card.querySelector('[data-action="test-email"]');
        if (testBtn) testBtn.addEventListener('click', () => testEmail(card));
        return card;
    }

    function setIntegMsg(card, section, msg, kind = 'ok') {
        const el = card.querySelector(`[data-msg-section="${section}"]`);
        if (!el) return;
        el.textContent = msg;
        el.style.color = kind === 'error' ? '#dc2626' : '#16a34a';
        setTimeout(() => { el.textContent = ''; }, 3500);
    }

    async function saveIntegration(card, section) {
        const inputs = card.querySelectorAll(`input[data-section="${section}"]`);
        const updates = {};
        for (const inp of inputs) {
            if (inp.value.trim() !== '') updates[inp.dataset.field] = inp.value.trim();
        }
        if (Object.keys(updates).length === 0) {
            setIntegMsg(card, section, 'Nothing to save', 'error');
            return;
        }
        try {
            const r = await fetch('/api/admin/integrations', {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ [section]: updates }),
            });
            const resJson = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(resJson.error || 'Save failed');
            inputs.forEach(i => i.value = '');
            setIntegMsg(card, section, 'Saved', 'ok');
            window.adminToast(`${section.toUpperCase()} settings saved`, 'success');
            await loadIntegrations();
        } catch (err) {
            setIntegMsg(card, section, err.message, 'error');
        }
    }

    async function clearIntegration(card, section, fields) {
        const ok = await window.adminConfirm('Clear Integration', `Clear all ${section} credentials?`, { danger: true });
        if (!ok) return;
        const payload = { [section]: {} };
        for (const f of fields) payload[section][f.k] = '';
        await fetch('/api/admin/integrations', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
        });
        setIntegMsg(card, section, 'Cleared', 'ok');
        window.adminToast(`${section} cleared`, 'info');
        await loadIntegrations();
    }

    async function testEmail(card) {
        const to = await window.adminPrompt('Send Test Email', 'Enter destination email address:', { defaultValue: me.user.email, placeholder: 'you@domain.com', confirmText: 'Send Test' });
        if (!to) return;
        setIntegMsg(card, 'email', 'Sending...', 'ok');
        const r = await (await fetch('/api/admin/integrations/test-email', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ to }),
        })).json();
        setIntegMsg(card, 'email', r.ok ? 'Sent' : (r.error || 'Failed'), r.ok ? 'ok' : 'error');
        window.adminToast(r.ok ? `Test email sent to ${to}` : (r.error || 'Send failed'), r.ok ? 'success' : 'error');
    }

    // ---------- Playground ----------
    async function populatePlaygroundModels() {
        const select = document.getElementById('pg-model-select');
        select.innerHTML = '';
        try {
            const models = await (await fetch('/api/admin/models')).json();
            const enabledModels = models.filter(m => m.enabled);
            if (enabledModels.length === 0) {
                select.innerHTML = '<option value="">No models available</option>';
                return;
            }
            for (const m of enabledModels) {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = `${m.provider_label || 'Provider'} - ${m.display_name || m.model_id}`;
                select.appendChild(opt);
            }
        } catch(e) {
            select.innerHTML = '<option value="">Error loading models</option>';
        }
    }

    // Intercept loadModels to also refresh the playground dropdown
    const origLoadModels = loadModels;
    loadModels = async () => {
        await origLoadModels();
        await populatePlaygroundModels();
    };

    let _pgAbortCtrl = null;
    window.submitPlayground = async function() {
        const pgBtn = document.getElementById('pg-send-btn');
        const pgStopBtn = document.getElementById('pg-stop-btn');
        const model_id = document.getElementById('pg-model-select').value;
        const system_prompt = document.getElementById('pg-system-prompt').value;
        const message = document.getElementById('pg-message').value;
        
        const respBox = document.getElementById('pg-response-box');
        const statsBox = document.getElementById('pg-stats');

        if (!model_id) {
            respBox.textContent = 'Please select a model.';
            return;
        }
        if (!message) {
            respBox.textContent = 'Please enter a message.';
            return;
        }

        if (_pgAbortCtrl) _pgAbortCtrl.abort();
        _pgAbortCtrl = new AbortController();

        if (pgBtn) {
            pgBtn.disabled = true;
            pgBtn.textContent = 'Streaming...';
        }
        if (pgStopBtn) pgStopBtn.classList.remove('hidden');
        respBox.textContent = 'Connecting stream...';
        statsBox.textContent = '';

        try {
            const resp = await fetch('/api/admin/playground', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'accept': 'text/event-stream'
                },
                body: JSON.stringify({ model_id, system_prompt, message }),
                signal: _pgAbortCtrl.signal
            });

            const ctype = resp.headers.get('content-type') || '';
            if (!resp.ok && !ctype.includes('text/event-stream')) {
                const errJson = await resp.json().catch(() => ({}));
                throw new Error(errJson.error || resp.statusText);
            }

            if (ctype.includes('text/event-stream') && resp.body) {
                const reader = resp.body.getReader();
                const decoder = new TextDecoder();
                let buf = '';
                let accumulated = '';
                respBox.textContent = '';

                while (true) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    buf += decoder.decode(value, { stream: true });
                    const parts = buf.split('\n\n');
                    buf = parts.pop() || '';
                    for (const part of parts) {
                        for (const line of part.split('\n')) {
                            if (!line.startsWith('data:')) continue;
                            const raw = line.slice(5).trim();
                            if (!raw) continue;
                            let evt;
                            try { evt = JSON.parse(raw); } catch { continue; }
                            if (evt.error) {
                                respBox.textContent = (accumulated ? accumulated + '\n\n' : '') + 'Error: ' + evt.error;
                            } else if (typeof evt.token === 'string') {
                                accumulated += evt.token;
                                respBox.textContent = accumulated;
                            } else if (evt.done && evt.stats) {
                                statsBox.textContent = `Model=${evt.stats.model || model_id} | Tokens: In=${evt.stats.inputTokens}, Out=${evt.stats.outputTokens} | Cost: $${Number(evt.stats.cost || 0).toFixed(6)} | Latency: ${evt.stats.latencyMs || 0}ms`;
                            }
                        }
                    }
                }
                if (!accumulated && !respBox.textContent) respBox.textContent = '(empty response)';
            } else {
                const data = await resp.json();
                if (!resp.ok || data.error) {
                    respBox.textContent = `Error: ${data.error || resp.statusText}`;
                    return;
                }
                respBox.textContent = data.response || '(empty response)';
                if (data.stats && statsBox) {
                    statsBox.textContent = `Tokens: In=${data.stats.inputTokens}, Out=${data.stats.outputTokens} | Cost: $${(data.stats.cost || 0).toFixed(6)}`;
                }
            }
        } catch (err) {
            if (err.name === 'AbortError') {
                statsBox.textContent = 'Stream cancelled by admin.';
            } else {
                respBox.textContent = `Request failed: ${err.message}`;
            }
        } finally {
            _pgAbortCtrl = null;
            if (pgStopBtn) pgStopBtn.classList.add('hidden');
            if (pgBtn) {
                pgBtn.disabled = false;
                pgBtn.textContent = '▶ Stream Response';
            }
        }
    };

    const pgStopBtn = document.getElementById('pg-stop-btn');
    if (pgStopBtn) {
        pgStopBtn.addEventListener('click', () => {
            if (_pgAbortCtrl) _pgAbortCtrl.abort();
        });
    }

    const pgBtn = document.getElementById('pg-send-btn');
    if (pgBtn) {
        pgBtn.addEventListener('click', (e) => {
            e.preventDefault();
            window.submitPlayground();
        });
    }
    window.loadEmailLogs = async function() {
        const tbody = document.getElementById('email-logs-tbody');
        if (!tbody) return;
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text-muted);">Loading...</td></tr>';
        try {
            const r = await fetch('/api/admin/emails');
            const data = await r.json();
            if (!data.ok) throw new Error(data.error || 'Failed to load');
            
            if (data.logs.length === 0) {
                tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text-muted);">No emails sent yet.</td></tr>';
                return;
            }
            
            tbody.innerHTML = '';
            for (const log of data.logs) {
                const tr = document.createElement('tr');
                tr.className = 'user-main-row';
                const statusColor = log.status === 'sent' || log.status === 'console' ? '#16a34a' : '#dc2626';
                tr.innerHTML = `
                    <td data-label="Date" style="white-space:nowrap;font-size:12px;">${escapeHTML(formatDateTime(log.sent_at))}</td>
                    <td data-label="Type"><span style="background:var(--bg-page);padding:2px 6px;border-radius:4px;font-size:11px;border:1px solid var(--border);">${escapeHTML(log.type || 'unknown')}</span></td>
                    <td data-label="Recipient"><div style="font-weight:600;font-size:13px;">${escapeHTML(log.recipient_email)}</div><div style="font-size:11px;color:var(--text-muted);">${log.user_email ? 'User: ' + escapeHTML(log.display_name || log.user_email) : 'No Account'}</div></td>
                    <td data-label="Subject"><div style="font-size:13px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHTML(log.subject)}">${escapeHTML(log.subject)}</div></td>
                    <td data-label="Status">
                        <span style="color:${statusColor};font-size:12px;font-weight:600;">${escapeHTML(String(log.status || '').toUpperCase())}</span>
                        ${log.error_message ? `<div style="font-size:10px;color:var(--danger);max-width:160px;white-space:normal;">${escapeHTML(log.error_message)}</div>` : ''}
                    </td>
                `;
                tbody.appendChild(tr);
            }
        } catch (err) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--danger);">${escapeHTML(err.message)}</td></tr>`;
        }
    };

    window.openManualEmailModal = function() {
        document.getElementById('manual-email-modal').classList.remove('hidden');
        document.getElementById('manual-email-template').value = '';
        window.applyEmailTemplate();
    };

    window.closeManualEmailModal = function() {
        document.getElementById('manual-email-modal').classList.add('hidden');
    };

    window.applyEmailTemplate = function() {
        const tpl = document.getElementById('manual-email-template').value;
        const sub = document.getElementById('manual-email-subject');
        const body = document.getElementById('manual-email-body');
        
        if (tpl === 'general') {
            sub.value = 'Important Update from Kotha';
            body.value = '<p>Hi there,</p><p>We wanted to share an important update with you...</p><p>Check it out here: <a href="https://onlinekotha.com">onlinekotha.com</a></p><p>Best,<br>The Kotha Team</p>';
        } else if (tpl === 'warning') {
            sub.value = 'Action Required: Account Warning';
            body.value = '<p>Hi,</p><p>We noticed some unusual activity on your account. Please review our Terms of Service at <a href="https://onlinekotha.com">onlinekotha.com</a>.</p><p>Regards,<br>Kotha Support</p>';
        } else if (tpl === 'promo') {
            sub.value = 'Unlock Kotha Pro Today! 🌟';
            body.value = '<p>Hi!</p><p>Are you enjoying Kotha? Upgrade to the Pro plan today to unlock unlimited messages, premium models, and priority support.</p><p>Check out the Plans tab in your dashboard: <a href="https://onlinekotha.com">onlinekotha.com</a></p><p>Happy exploring,<br>The Kotha Team</p>';
        } else {
            sub.value = '';
            body.value = '';
        }
    };

    window.submitManualEmail = async function() {
        const btn = document.getElementById('btn-send-manual-email');
        const email = document.getElementById('manual-email-to').value.trim();
        const subject = document.getElementById('manual-email-subject').value.trim();
        const bodyHtml = document.getElementById('manual-email-body').value.trim();
        
        if (!email || !subject || !bodyHtml) {
            window.adminToast('Please fill in recipient, subject, and message body.', 'error');
            return;
        }
        
        btn.disabled = true;
        btn.textContent = 'Sending...';
        try {
            const r = await fetch('/api/admin/emails/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, subject, bodyHtml })
            });
            const data = await r.json();
            if (!data.ok) throw new Error(data.error || 'Failed to send');
            
            window.adminToast(`Email sent successfully via ${data.mode}!`, 'success');
            window.closeManualEmailModal();
            window.loadEmailLogs();
        } catch (err) {
            window.adminToast(err.message, 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = 'Send Email';
        }
    };

    // ─── DM Logs Viewer (with Photo / Media support) ──────────────────────
    let currentDmPage = 1;

    async function loadDmLogs(page = 1, search = '') {
        currentDmPage = page;
        const listEl = document.getElementById('dm-log-list');
        const pagEl = document.getElementById('dm-log-pagination');
        if (!listEl) return;

        listEl.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">Loading conversations…</p>';

        try {
            const query = new URLSearchParams({ page, limit: 25, search }).toString();
            const res = await fetch(`/api/admin/dm/conversations?${query}`);
            const data = await res.json();

            if (!data.rows || !data.rows.length) {
                listEl.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">No DM conversations found.</p>';
                if (pagEl) pagEl.innerHTML = '';
                return;
            }

            let html = `
                <table style="width:100%;border-collapse:collapse;text-align:left;">
                    <thead>
                        <tr style="background:var(--bg-page);border-bottom:1px solid var(--border);color:var(--text-muted);font-size:11px;text-transform:uppercase;">
                            <th style="padding:10px 12px;">Participants</th>
                            <th style="padding:10px 12px;text-align:center;">Messages</th>
                            <th style="padding:10px 12px;">Last Message</th>
                            <th style="padding:10px 12px;text-align:right;">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
            `;

            for (const c of data.rows) {
                const rawNameA = c.user_a_name || (c.user_a_email || 'userA').split('@')[0];
                const rawNameB = c.user_b_name || (c.user_b_email || 'userB').split('@')[0];
                const nameA = escapeHTML(rawNameA);
                const nameB = escapeHTML(rawNameB);
                const emailA = escapeHTML(c.user_a_email || '');
                const emailB = escapeHTML(c.user_b_email || '');
                html += `
                    <tr style="border-bottom:1px solid var(--border);font-size:12px;">
                        <td style="padding:10px 12px;">
                            <div style="font-weight:600;color:var(--text-primary);">${nameA} <span style="color:var(--text-muted);font-weight:normal;">(${emailA})</span></div>
                            <div style="color:var(--text-muted);font-size:11px;">↔ ${nameB} <span>(${emailB})</span></div>
                        </td>
                        <td style="padding:10px 12px;text-align:center;font-weight:600;">${Number(c.msg_count) || 0}</td>
                        <td style="padding:10px 12px;color:var(--text-muted);white-space:nowrap;">${escapeHTML(formatDateTime(c.last_at || c.created_at))}</td>
                        <td style="padding:10px 12px;text-align:right;white-space:nowrap;">
                            <button class="btn-subtle dm-view-btn" data-id="${escapeHTML(c.id)}" data-title="${nameA} &amp; ${nameB}" style="padding:5px 10px;font-size:11px;font-weight:600;border-radius:6px;cursor:pointer;margin-right:6px;">View Chat</button>
                            <a href="/api/admin/dm/conversations/${encodeURIComponent(c.id)}/download" style="padding:5px 10px;font-size:11px;font-weight:600;border-radius:6px;border:1px solid var(--border);background:var(--card-bg);color:var(--text-primary);text-decoration:none;">.TXT</a>
                        </td>
                    </tr>
                `;
            }

            html += '</tbody></table>';
            listEl.innerHTML = html;

            // Bind view buttons
            listEl.querySelectorAll('.dm-view-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = btn.dataset.id;
                    const title = btn.dataset.title;
                    viewDmConversation(id, title);
                });
            });

            // Pagination
            if (pagEl) {
                const totalPages = Math.ceil(data.total / data.limit) || 1;
                let pagHtml = '';
                if (page > 1) {
                    pagHtml += `<button class="btn-subtle" onclick="window.loadDmLogsPage(${page - 1})" style="padding:4px 8px;font-size:11px;cursor:pointer;">← Prev</button>`;
                }
                pagHtml += `<span style="align-self:center;color:var(--text-muted);font-size:11px;">Page ${page} of ${totalPages}</span>`;
                if (page < totalPages) {
                    pagHtml += `<button class="btn-subtle" onclick="window.loadDmLogsPage(${page + 1})" style="padding:4px 8px;font-size:11px;cursor:pointer;">Next →</button>`;
                }
                pagEl.innerHTML = pagHtml;
            }
        } catch (err) {
            console.error('Failed to load DM logs:', err);
            listEl.innerHTML = `<p style="color:var(--danger);text-align:center;padding:20px;">Error: ${err.message}</p>`;
        }
    }

    window.loadDmLogsPage = function(page) {
        const search = document.getElementById('dm-log-search')?.value.trim() || '';
        loadDmLogs(page, search);
    };

    async function viewDmConversation(convId, fallbackTitle = '') {
        const viewer = document.getElementById('dm-log-viewer');
        const msgContainer = document.getElementById('dm-log-messages');
        const titleEl = document.getElementById('dm-log-viewer-title');
        const dlBtn = document.getElementById('dm-log-download-btn');
        const listEl = document.getElementById('dm-log-list');
        const pagEl = document.getElementById('dm-log-pagination');

        if (!viewer || !msgContainer) return;

        // 1. Hide conversation list and pagination so the viewer is prominent
        if (listEl && listEl.parentElement) {
            listEl.parentElement.classList.add('hidden');
            listEl.parentElement.style.display = 'none';
        }
        if (pagEl) {
            pagEl.classList.add('hidden');
            pagEl.style.display = 'none';
        }

        // 2. Show viewer and scroll into view
        viewer.classList.remove('hidden');
        viewer.style.display = 'block';
        viewer.scrollIntoView({ behavior: 'smooth', block: 'start' });

        titleEl.textContent = fallbackTitle || `Conversation #${convId}`;
        dlBtn.href = `/api/admin/dm/conversations/${convId}/download`;
        msgContainer.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:24px;font-size:12px;">Loading messages…</p>';

        try {
            const res = await fetch(`/api/admin/dm/conversations/${convId}/messages`);
            const data = await res.json();
            if (!res.ok) {
                msgContainer.innerHTML = `<p style="color:var(--danger);text-align:center;padding:20px;">Failed to load messages: ${data.error || res.statusText}</p>`;
                return;
            }

            const conv = data.conv;
            if (conv) {
                const nameA = conv.user_a_name ? `${conv.user_a_name} (${conv.user_a_email})` : conv.user_a_email;
                const nameB = conv.user_b_name ? `${conv.user_b_name} (${conv.user_b_email})` : conv.user_b_email;
                titleEl.textContent = `${nameA} ↔ ${nameB}`;
            }

            const msgs = data.messages || [];
            if (!msgs.length) {
                msgContainer.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;font-size:12px;">No messages in this conversation.</p>';
                return;
            }

            msgContainer.innerHTML = msgs.map(m => {
                const sender = escapeHTML(m.sender_name || m.sender_email || `User #${m.sender_id}`);
                const rawBody = escapeHTML(m.body || '');

                let contentHtml = '';
                if (m.type === 'deleted') {
                    contentHtml = `<span style="color:var(--text-muted);font-style:italic;">🚫 This message was deleted</span>`;
                } else {
                    let mediaHtml = '';
                    const validUrl = safeMediaUrl(m.media_url);
                    if (validUrl) {
                        const url = escapeHTML(validUrl);
                        const isImg = m.type === 'image' || /\.(jpg|jpeg|png|webp|gif|svg|avif)($|\?)/i.test(validUrl) || validUrl.includes('/uploads/dm/');
                        const isVid = m.type === 'video' || /\.(mp4|webm|mov|mkv)($|\?)/i.test(validUrl);
                        const isAud = m.type === 'audio' || /\.(mp3|wav|ogg|m4a|aac|opus)($|\?)/i.test(validUrl);

                        if (isVid) {
                            mediaHtml = `
                                <div style="margin-top:3px;display:inline-flex;align-items:flex-end;gap:8px;">
                                    <video src="${url}" controls preload="metadata" style="max-height:85px;max-width:160px;border-radius:6px;border:1px solid rgba(255,255,255,0.18);background:#000;display:block;"></video>
                                    <a href="${url}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--accent);text-decoration:none;opacity:0.9;padding-bottom:2px;">Open ↗</a>
                                </div>`;
                        } else if (isAud) {
                            mediaHtml = `
                                <div style="margin-top:3px;display:inline-flex;align-items:center;gap:8px;">
                                    <audio src="${url}" controls preload="metadata" style="height:28px;max-width:220px;"></audio>
                                    <a href="${url}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--accent);text-decoration:none;opacity:0.9;">Open ↗</a>
                                </div>`;
                        } else if (isImg) {
                            mediaHtml = `
                                <div style="margin-top:3px;display:inline-flex;align-items:flex-end;gap:8px;">
                                    <a href="${url}" target="_blank" rel="noopener noreferrer" title="Click to view full photo in new tab" style="display:inline-block;border-radius:6px;overflow:hidden;border:1px solid rgba(255,255,255,0.18);background:#1a1a1a;line-height:0;box-shadow:0 2px 6px rgba(0,0,0,0.3);">
                                        <img src="${url}" alt="Photo" style="max-height:85px;max-width:140px;object-fit:cover;display:block;border-radius:5px;cursor:pointer;transition:transform 0.15s ease,opacity 0.15s ease;" loading="lazy" />
                                    </a>
                                    <a href="${url}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--accent);text-decoration:none;opacity:0.9;padding-bottom:2px;">View ↗</a>
                                </div>`;
                        } else {
                            const filename = rawBody || escapeHTML(validUrl.split('/').pop() || 'Attachment');
                            mediaHtml = `
                                <div style="margin-top:3px;">
                                    <a href="${url}" target="_blank" rel="noopener noreferrer" download style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.15);padding:3px 8px;border-radius:6px;color:var(--text-primary);text-decoration:none;font-size:11px;">
                                        <span>📎</span>
                                        <span style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${filename}</span>
                                        <span style="color:var(--accent);font-size:10px;margin-left:4px;">Download ↗</span>
                                    </a>
                                </div>`;
                        }
                    }

                    const isRawFilename = m.media_url && m.body && (m.body === m.media_url || m.media_url.endsWith('/' + m.body) || /^[0-9]{10,}\.[a-z0-9]+$/i.test(m.body));
                    const showText = rawBody && (!m.media_url || !isRawFilename);

                    contentHtml = `
                        ${showText ? `<div style="color:var(--text-primary);white-space:pre-wrap;word-break:break-word;">${rawBody}</div>` : ''}
                        ${mediaHtml}
                    `;
                }

                return `
                    <div style="display:flex;gap:6px;font-size:12px;padding:4px 0;align-items:flex-start;border-bottom:1px solid rgba(255,255,255,0.03);">
                        <span style="font-weight:600;color:var(--text-primary);width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0;">${sender}</span>
                        <span style="color:var(--text-muted);font-size:10px;flex-shrink:0;padding-top:2px;">${escapeHTML(formatDateTime(m.created_at))}</span>
                        <div style="color:var(--text-primary);flex:1;word-break:break-word;min-width:0;">${contentHtml}</div>
                    </div>
                `;
            }).join('');

            msgContainer.scrollTop = msgContainer.scrollHeight;
        } catch (err) {
            msgContainer.innerHTML = `<p style="color:var(--danger);text-align:center;padding:20px;">Failed to load messages: ${escapeHTML(err.message)}</p>`;
        }
    }

    // Expose for external calls
    window.viewDmConversation = viewDmConversation;

    // Bind DM logs controls cleanly
    document.getElementById('dm-log-search-btn')?.addEventListener('click', () => {
        resetDmViewerState();
        const search = document.getElementById('dm-log-search')?.value.trim() || '';
        loadDmLogs(1, search);
    });

    document.getElementById('dm-log-search')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            resetDmViewerState();
            const search = e.target.value.trim();
            loadDmLogs(1, search);
        }
    });

    document.getElementById('dm-log-back')?.addEventListener('click', (e) => {
        e.preventDefault();
        resetDmViewerState();
    });

    // Live Telemetry Socket & Activity Ticker
    let liveFeedPaused = false;
    const tickerEvents = [];
    let debounceStatsTimer = null;
    let debounceUsersTimer = null;

    function pushTicker(icon, text, color = 'var(--text-secondary)') {
        if (liveFeedPaused) return;
        const t = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
        tickerEvents.unshift({ icon, text, color, t });
        if (tickerEvents.length > 14) tickerEvents.length = 14;
        const wrap = document.getElementById('live-ticker-list');
        if (!wrap) return;
        wrap.innerHTML = tickerEvents.map(ev =>
            `<span class="live-ticker-chip" style="border-color:rgba(148,163,184,0.22);"><span>${escapeHTML(ev.icon)}</span><span style="color:${ev.color};">${escapeHTML(ev.text)}</span><span style="opacity:0.55;font-family:monospace;">${escapeHTML(ev.t)}</span></span>`
        ).join('');
    }

    function scheduleStatsRefresh() {
        if (debounceStatsTimer) return;
        debounceStatsTimer = setTimeout(() => {
            debounceStatsTimer = null;
            loadStats();
        }, 1000);
    }

    function scheduleUsersRefresh() {
        if (debounceUsersTimer) return;
        debounceUsersTimer = setTimeout(() => {
            debounceUsersTimer = null;
            const userSearch = document.getElementById('admin-user-search')?.value.trim();
            const guestSearch = document.getElementById('admin-guest-search')?.value.trim();
            if (!userSearch && !guestSearch && !readingList() && document.querySelector('#tab-users:not(.hidden), #tab-guests:not(.hidden)')) loadUsers();
        }, 1200);
    }

    document.getElementById('live-pause-btn')?.addEventListener('click', () => {
        liveFeedPaused = !liveFeedPaused;
        const b = document.getElementById('live-pause-btn');
        if (b) b.textContent = liveFeedPaused ? '▶ Resume Feed' : '⏸ Pause Feed';
    });

    document.getElementById('live-refresh-btn')?.addEventListener('click', async () => {
        await Promise.allSettled([loadStats(), loadUsers()]);
        window.adminToast('Live telemetry synced', 'success', 2000);
    });

    function connectAdminRealtimeSocket() {
        if (typeof window.io !== 'function') return;
        const statusWrap = document.getElementById('hud-socket-status');
        try {
            const sock = window.io({ transports: ['websocket', 'polling'] });
            sock.on('connect', () => {
                if (statusWrap) statusWrap.innerHTML = '<span class="live-pill-dot"></span><span style="color:#10b981;">LIVE</span>';
                pushTicker('⚡', 'Connected to Admin live stream', '#10b981');
            });
            sock.on('disconnect', () => {
                if (statusWrap) statusWrap.innerHTML = '<span class="live-pill-dot" style="background:#f59e0b;box-shadow:0 0 8px #f59e0b;"></span><span style="color:#f59e0b;">Reconnecting</span>';
            });
            sock.on('admin:presence', (p) => {
                if (!p) return;
                const hu = document.getElementById('hud-online-users');
                const hg = document.getElementById('hud-online-guests');
                if (hu) hu.textContent = p.onlineUsersCount ?? 0;
                if (hg) hg.textContent = p.onlineGuestsCount ?? 0;
                if (Array.isArray(cachedUsers) && cachedUsers.length) {
                    const userSet = new Set((p.onlineUserIds || []).map(String));
                    const guestSet = new Set((p.onlineGuestIds || []).map(String));
                    let changed = false;
                    for (const u of cachedUsers) {
                        const next = isGuestUser(u) ? guestSet.has(String(u.id)) : userSet.has(String(u.id));
                        if (Boolean(u.is_online) !== next) {
                            u.is_online = next ? 1 : 0;
                            changed = true;
                        }
                    }
                    if (changed && !readingList()) renderAllUserLists();
                }
            });
            sock.on('admin:activity', (a) => {
                if (!a) return;
                const labelMap = {
                    user_signup: 'New Signup',
                    chat_uploaded: 'Chat Uploaded',
                    plan_updated: 'Plan Updated',
                    user_suspended: 'User Suspended',
                    user_unsuspended: 'User Unsuspended',
                };
                const label = labelMap[a.action] || a.action || 'Activity';
                pushTicker('+', `${label}${a.email ? ': ' + a.email : (a.chatName ? ': ' + a.chatName : '')}`, 'var(--accent)');
                scheduleUsersRefresh();
                scheduleStatsRefresh();
            });
            sock.on('admin:usage', (u) => {
                if (!u) return;
                pushTicker('AI', `${u.model || 'AI'} · $${Number(u.cost || 0).toFixed(5)} · ${u.latencyMs || 0}ms`);
                scheduleStatsRefresh();
            });
            sock.on('admin:revenue', (r) => {
                if (!r) return;
                pushTicker('$', `Revenue: ${r.plan || 'Pro'} ${r.currency || ''} ${r.amount || ''}`, '#10b981');
                scheduleStatsRefresh();
                scheduleUsersRefresh();
            });
            sock.on('admin:dm', (d) => {
                if (!d) return;
                pushTicker('💬', `DM from ${d.sender_name || d.sender_id}: ${(d.preview || '').slice(0, 32)}`);
                if (!document.getElementById('tab-dm-logs')?.classList.contains('hidden')) {
                    loadDmLogs(currentDmPage || 1, document.getElementById('dm-log-search')?.value.trim() || '');
                }
            });
            sock.on('admin:visitor', (v) => {
                if (!v) return;
                pushTicker('🌐', `${v.country || 'Globe'} · ${v.device || 'Web'} → ${v.page || '/'}`);
                scheduleStatsRefresh();
            });
            sock.on('admin:firewall', (f) => {
                if (!f) return;
                pushTicker('🛡️', `Firewall ${f.action}: ${f.ip || 'blocklist'}`, '#f59e0b');
                if (typeof window.loadFirewallData === 'function') window.loadFirewallData();
            });
        } catch (err) {
            console.warn('Admin socket init failed:', err);
        }
    }

    // Trigger initial tab loader cleanly after all handlers exist
    if (savedTab && document.getElementById(`tab-${savedTab}`)) {
        triggerTabLoad(savedTab);
    }

    await Promise.allSettled([
        loadKnown(),
        loadStats(),
        loadProviders(),
        loadModels(),
        loadRoutes(),
        loadIntegrations(),
        loadSettings(),
        loadUsers()
    ]);
    connectAdminRealtimeSocket();
})();
