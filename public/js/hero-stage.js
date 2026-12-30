(() => {
    const stage = document.getElementById('hero-stage');
    const canvas = document.getElementById('hero-particle-canvas');
    if (!stage || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const kickerEl = document.getElementById('hero-scene-kicker');
    const titleEl = document.getElementById('home-title');
    const descEl = document.getElementById('hero-scene-desc');
    const tagEl = document.getElementById('hero-stage-tag');
    const captionEl = document.getElementById('hero-canvas-caption');
    const actionEl = document.getElementById('hero-stage-action');
    const mediaLineEl = document.getElementById('hero-media-hint');
    const motionBtn = document.getElementById('hero-motion-toggle');
    const dotButtons = [...stage.querySelectorAll('.hero-dot-btn')];

    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mobileQuery = window.matchMedia('(max-width: 640px)');

    const SCENES = [
        {
            id: 'ai',
            kicker: 'AI memory · Context-aware replies',
            titleTop: 'Continue any chat',
            titleAccent: 'with real AI context.',
            desc: 'Ask questions or continue old conversations in the same voice — grounded in the messages you choose to share.',
            tag: 'AI replies · Built from chat context',
            caption: 'Past messages spark context-aware AI replies',
            actionText: 'Try live AI demo below',
            actionHref: '#live-playground',
            mediaEmphasized: false
        },
        {
            id: 'media',
            kicker: 'Available now · Photos, videos & voice',
            titleTop: 'Chat with media',
            titleAccent: 'photos & voice notes.',
            desc: 'Import a WhatsApp ZIP archive to view shared photos, play voice notes inline, and search every conversation.',
            tag: 'Chat with media · Supported now',
            caption: 'Photos, voice waveforms & messages together',
            actionText: 'Go to WhatsApp "Include media" step',
            actionHref: '#include-media',
            mediaEmphasized: true
        },
        {
            id: 'wrapped',
            kicker: 'Free preview · On your device',
            titleTop: 'Turn chat history',
            titleAccent: 'into 7 story cards.',
            desc: 'Uncover who texts first, busiest days, inside jokes, and yearly activity streaks — then save 9:16 Wrapped cards.',
            tag: 'Chat Wrapped · Interactive stats',
            caption: 'Every message mapped into shareable stats',
            actionText: 'Open free Chat Wrapped',
            actionHref: '/whatsapp-wrapped',
            mediaEmphasized: false
        }
    ];

    const ROTATE_MS = 5600;
    const COLORS = {
        emerald: [52, 211, 153],
        mint: [110, 231, 183],
        sky: [56, 189, 248],
        slate: [226, 232, 240],
        violet: [167, 139, 250],
        coral: [251, 113, 133],
        amber: [251, 191, 36]
    };

    function mixTargets(targetCount, builders) {
        const raw = [];
        for (const fn of builders) fn(raw);
        if (raw.length === 0) return [];
        const out = [];
        for (let i = 0; i < targetCount; i++) {
            const idx = Math.floor((i * raw.length) / targetCount);
            const src = raw[Math.min(idx, raw.length - 1)];
            out.push({
                tx: src.tx,
                ty: src.ty,
                tz: src.tz,
                r: src.r,
                g: src.g,
                b: src.b,
                size: src.size || 1,
                role: src.role || 'idle',
                barIdx: src.barIdx || 0,
                barAmp: src.barAmp || 0
            });
        }
        return out;
    }

    function pushPoint(arr, x, y, z, col, opts = {}) {
        arr.push({
            tx: x,
            ty: y,
            tz: z,
            r: col[0],
            g: col[1],
            b: col[2],
            size: opts.size || 1,
            role: opts.role || 'idle',
            barIdx: opts.barIdx || 0,
            barAmp: opts.barAmp || 0
        });
    }

    function addLine(arr, x1, y1, z1, x2, y2, z2, n, col, opts = {}) {
        for (let i = 0; i < n; i++) {
            const t = n <= 1 ? 0.5 : i / (n - 1);
            pushPoint(
                arr,
                x1 + (x2 - x1) * t,
                y1 + (y2 - y1) * t,
                z1 + (z2 - z1) * t,
                col,
                opts
            );
        }
    }

    function addRoundedBox(arr, cx, cy, w, h, rad, z, perimN, col, opts = {}) {
        const hw = w / 2 - rad;
        const hh = h / 2 - rad;
        const pts = [];
        const corners = [
            [cx + hw, cy - hh, -Math.PI / 2, 0],
            [cx + hw, cy + hh, 0, Math.PI / 2],
            [cx - hw, cy + hh, Math.PI / 2, Math.PI],
            [cx - hw, cy - hh, Math.PI, Math.PI * 1.5]
        ];
        for (let c = 0; c < 4; c++) {
            const [ox, oy, a0, a1] = corners[c];
            const arcSteps = Math.max(4, Math.round(perimN * 0.08));
            for (let s = 0; s <= arcSteps; s++) {
                const a = a0 + ((a1 - a0) * s) / arcSteps;
                pts.push([ox + Math.cos(a) * rad, oy + Math.sin(a) * rad]);
            }
            const next = corners[(c + 1) % 4];
            const edgeSteps = Math.max(5, Math.round(perimN * 0.17));
            const sx = ox + Math.cos(a1) * rad;
            const sy = oy + Math.sin(a1) * rad;
            const ex = next[0] + Math.cos(next[2]) * rad;
            const ey = next[1] + Math.sin(next[2]) * rad;
            for (let s = 1; s < edgeSteps; s++) {
                const f = s / edgeSteps;
                pts.push([sx + (ex - sx) * f, sy + (ey - sy) * f]);
            }
        }
        pts.forEach((p, idx) => {
            const zShift = Math.sin(idx * 0.45) * 0.035;
            pushPoint(arr, p[0], p[1], z + zShift, col, opts);
        });
    }

    function addCircle(arr, cx, cy, rad, z, n, col, fill = false, opts = {}) {
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const rr = fill ? rad * Math.sqrt((i + 0.5) / n) * 0.92 : rad;
            const ang = fill ? i * 2.399963 : a;
            pushPoint(arr, cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr, z, col, opts);
        }
    }

    function addSpark(arr, cx, cy, rad, z, col, opts = {}) {
        addLine(arr, cx - rad, cy, z, cx + rad, cy, z, 7, col, { size: 1.25, role: 'spark', ...opts });
        addLine(arr, cx, cy - rad, z, cx, cy + rad, z, 7, col, { size: 1.25, role: 'spark', ...opts });
        addLine(arr, cx - rad * 0.48, cy - rad * 0.48, z, cx + rad * 0.48, cy + rad * 0.48, z, 5, col, { size: 0.95, role: 'spark', ...opts });
        addLine(arr, cx + rad * 0.48, cy - rad * 0.48, z, cx - rad * 0.48, cy + rad * 0.48, z, 5, col, { size: 0.95, role: 'spark', ...opts });
    }

    function buildAiScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Past chat bubble (left-bottom)
                addRoundedBox(arr, -0.34, 0.25, 0.96, 0.54, 0.12, -0.14, 72, COLORS.sky, { size: 1.02 });
                addLine(arr, -0.66, 0.15, -0.1, -0.02, 0.15, -0.1, 14, COLORS.slate, { size: 0.95 });
                addLine(arr, -0.66, 0.30, -0.1, -0.18, 0.30, -0.1, 11, COLORS.slate, { size: 0.9 });
                addLine(arr, -0.68, 0.52, -0.14, -0.78, 0.62, -0.14, 5, COLORS.sky, { size: 1.0 });

                // AI reply bubble (right-top, elevated forward in z)
                addRoundedBox(arr, 0.26, -0.24, 1.02, 0.62, 0.13, 0.16, 86, COLORS.emerald, { size: 1.15 });
                addLine(arr, -0.08, -0.38, 0.2, 0.60, -0.38, 0.2, 16, COLORS.mint, { size: 1.02 });
                addLine(arr, -0.08, -0.22, 0.2, 0.54, -0.22, 0.2, 14, COLORS.slate, { size: 0.96 });
                addLine(arr, -0.08, -0.06, 0.2, 0.30, -0.06, 0.2, 9, COLORS.mint, { size: 0.96 });
                addLine(arr, 0.66, 0.07, 0.16, 0.78, 0.18, 0.16, 5, COLORS.emerald, { size: 1.05 });

                // Context arc linking past chat -> AI reply
                for (let i = 0; i < 22; i++) {
                    const t = i / 21;
                    const x = -0.32 + t * 0.56;
                    const y = 0.02 - Math.sin(t * Math.PI) * 0.24;
                    const z = -0.1 + t * 0.28;
                    pushPoint(arr, x, y, z, i % 2 === 0 ? COLORS.violet : COLORS.emerald, {
                        size: 1.05,
                        role: 'spark',
                        barIdx: i
                    });
                }

                // AI Spark star & ambient orbital dust
                addSpark(arr, 0.70, -0.66, 0.17, 0.22, COLORS.amber);
                addCircle(arr, -0.78, -0.45, 0.045, 0.06, 8, COLORS.violet, true, { role: 'spark' });
                addCircle(arr, 0.80, 0.45, 0.04, -0.08, 8, COLORS.sky, true, { role: 'spark' });
            }
        ]);
    }

    function buildMediaScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Framed photo card (left)
                addRoundedBox(arr, -0.38, 0.0, 0.88, 1.12, 0.12, 0.12, 84, COLORS.sky, { size: 1.08 });
                // Sun inside photo
                addCircle(arr, -0.16, -0.26, 0.10, 0.16, 18, COLORS.amber, true, { size: 1.1, role: 'spark' });
                // Mountain silhouettes inside photo
                addLine(arr, -0.72, 0.34, 0.14, -0.46, -0.08, 0.14, 15, COLORS.emerald, { size: 1.05 });
                addLine(arr, -0.46, -0.08, 0.14, -0.22, 0.34, 0.14, 14, COLORS.emerald, { size: 1.05 });
                addLine(arr, -0.32, 0.34, 0.14, -0.08, 0.02, 0.14, 12, COLORS.mint, { size: 1.0 });
                addLine(arr, -0.08, 0.02, 0.14, 0.02, 0.34, 0.14, 9, COLORS.mint, { size: 1.0 });
                addLine(arr, -0.72, 0.35, 0.14, 0.02, 0.35, 0.14, 18, COLORS.slate, { size: 0.9 });

                // Play button badge + voice note pill frame (right)
                addRoundedBox(arr, 0.48, 0.02, 0.84, 0.66, 0.14, -0.06, 62, COLORS.violet, { size: 1.0 });
                addCircle(arr, 0.22, 0.02, 0.12, 0.08, 18, COLORS.emerald, false, { size: 1.08 });
                // Play triangle
                addLine(arr, 0.18, -0.04, 0.1, 0.27, 0.02, 0.1, 4, COLORS.mint, { size: 1.1 });
                addLine(arr, 0.27, 0.02, 0.1, 0.18, 0.08, 0.1, 4, COLORS.mint, { size: 1.1 });
                addLine(arr, 0.18, 0.08, 0.1, 0.18, -0.04, 0.1, 4, COLORS.mint, { size: 1.1 });

                // Voice note dynamic waveform bars
                const waveHeights = [0.16, 0.34, 0.22, 0.44, 0.30, 0.48, 0.24, 0.38, 0.20];
                waveHeights.forEach((h, idx) => {
                    const bx = 0.40 + idx * 0.056;
                    const steps = Math.max(4, Math.round(h * 18));
                    const col = idx % 2 === 0 ? COLORS.emerald : COLORS.sky;
                    for (let s = 0; s < steps; s++) {
                        const f = steps <= 1 ? 0.5 : s / (steps - 1);
                        const y = 0.02 + (f - 0.5) * h;
                        pushPoint(arr, bx, y, 0.08 + (idx % 3) * 0.03, col, {
                            size: 1.15,
                            role: 'wave',
                            barIdx: idx,
                            barAmp: h
                        });
                    }
                });

                // Media glint particles
                addSpark(arr, 0.66, -0.52, 0.12, 0.18, COLORS.amber);
                addCircle(arr, 0.74, 0.50, 0.04, -0.1, 7, COLORS.coral, true, { role: 'spark' });
            }
        ]);
    }

    function buildWrappedScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Parametric 3D heart shell (outer + inner glow ring)
                const heartN = 128;
                for (let i = 0; i < heartN; i++) {
                    const t = (i / heartN) * Math.PI * 2;
                    const hx = (16 * Math.pow(Math.sin(t), 3)) / 18.5;
                    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17.5;
                    const hz = Math.sin(t * 2) * 0.14;
                    const col = i % 5 === 0 ? COLORS.amber : COLORS.coral;
                    pushPoint(arr, hx, hy - 0.04, hz, col, { size: 1.18 });
                }
                // Secondary slight inner depth contour
                const innerN = 64;
                for (let i = 0; i < innerN; i++) {
                    const t = (i / innerN) * Math.PI * 2;
                    const hx = (16 * Math.pow(Math.sin(t), 3)) / 22.5;
                    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 21.5;
                    pushPoint(arr, hx, hy - 0.04, -0.12, COLORS.violet, { size: 0.9 });
                }

                // Wrapped bar-chart stats inside the heart
                const bars = [
                    { x: -0.28, h: 0.24, col: COLORS.sky },
                    { x: -0.14, h: 0.38, col: COLORS.mint },
                    { x: 0.00, h: 0.50, col: COLORS.emerald },
                    { x: 0.14, h: 0.34, col: COLORS.amber },
                    { x: 0.28, h: 0.42, col: COLORS.slate }
                ];
                bars.forEach((b, bIdx) => {
                    const steps = Math.round(b.h * 26);
                    for (let s = 0; s < steps; s++) {
                        const f = steps <= 1 ? 0 : s / (steps - 1);
                        const y = 0.24 - f * b.h;
                        pushPoint(arr, b.x - 0.022, y, 0.16, b.col, { size: 1.12, role: 'bar', barIdx: bIdx, barAmp: b.h });
                        pushPoint(arr, b.x + 0.022, y, 0.16, b.col, { size: 1.12, role: 'bar', barIdx: bIdx, barAmp: b.h });
                    }
                });

                // Confetti stat glints around lobes
                addSpark(arr, -0.76, -0.52, 0.11, 0.18, COLORS.emerald);
                addSpark(arr, 0.76, -0.50, 0.11, -0.12, COLORS.amber);
                addCircle(arr, 0.0, 0.80, 0.036, 0.12, 6, COLORS.emerald, true, { role: 'spark' });
            }
        ]);
    }

    let dotCount = mobileQuery.matches ? 210 : 380;
    let sceneTargets = [
        buildAiScene(dotCount),
        buildMediaScene(dotCount),
        buildWrappedScene(dotCount)
    ];

    const dots = Array.from({ length: dotCount }, (_, idx) => {
        const tgt = sceneTargets[0][idx] || { tx: 0, ty: 0, tz: 0, r: 52, g: 211, b: 153, size: 1 };
        return {
            x: tgt.tx + (Math.random() - 0.5) * 0.35,
            y: tgt.ty + (Math.random() - 0.5) * 0.35,
            z: tgt.tz + (Math.random() - 0.5) * 0.35,
            vx: 0,
            vy: 0,
            vz: 0,
            tx: tgt.tx,
            ty: tgt.ty,
            tz: tgt.tz,
            r: tgt.r,
            g: tgt.g,
            b: tgt.b,
            tr: tgt.r,
            tg: tgt.g,
            tb: tgt.b,
            size: tgt.size,
            role: tgt.role || 'idle',
            barIdx: tgt.barIdx || 0,
            barAmp: tgt.barAmp || 0,
            phase: (idx * 0.37) % (Math.PI * 2),
            stagger: (idx % 19) * 0.012
        };
    });

    function rebuildPoolForViewport() {
        const nextCount = mobileQuery.matches ? 210 : 380;
        if (nextCount === dotCount) return;
        dotCount = nextCount;
        sceneTargets = [
            buildAiScene(dotCount),
            buildMediaScene(dotCount),
            buildWrappedScene(dotCount)
        ];
        dots.length = dotCount;
        for (let i = 0; i < dotCount; i++) {
            const t = sceneTargets[activeIdx][i];
            if (!dots[i]) {
                dots[i] = {
                    x: t.tx, y: t.ty, z: t.tz, vx: 0, vy: 0, vz: 0,
                    tx: t.tx, ty: t.ty, tz: t.tz, r: t.r, g: t.g, b: t.b,
                    tr: t.r, tg: t.g, tb: t.b, size: t.size,
                    role: t.role, barIdx: t.barIdx, barAmp: t.barAmp,
                    phase: (i * 0.37) % (Math.PI * 2), stagger: (i % 19) * 0.012
                };
            } else {
                Object.assign(dots[i], {
                    tx: t.tx, ty: t.ty, tz: t.tz,
                    tr: t.r, tg: t.g, tb: t.b,
                    size: t.size, role: t.role, barIdx: t.barIdx, barAmp: t.barAmp
                });
            }
        }
    }

    let activeIdx = 0;
    let paused = false;
    let inView = true;
    let morphBurst = 0;
    let sceneStartMs = performance.now();
    let pointerX = 0;
    let pointerY = 0;
    let pointerActive = false;
    let rotX = 0;
    let rotY = 0;
    let width = 480;
    let height = 380;
    let rafId = 0;

    function syncCopy(idx, animate) {
        const s = SCENES[idx];
        if (!s) return;
        if (kickerEl) kickerEl.textContent = s.kicker;
        if (titleEl) {
            const span = titleEl.querySelector('span');
            if (titleEl.firstChild) titleEl.firstChild.textContent = s.titleTop + ' ';
            if (span) span.textContent = s.titleAccent;
        }
        if (descEl) descEl.textContent = s.desc;
        if (tagEl) tagEl.textContent = s.tag;
        if (captionEl) captionEl.textContent = s.caption;
        if (actionEl) {
            actionEl.textContent = s.actionText + (s.actionHref.startsWith('#') ? ' ↓' : ' →');
            actionEl.href = s.actionHref;
        }
        if (mediaLineEl) {
            mediaLineEl.classList.toggle('is-emphasized', Boolean(s.mediaEmphasized));
        }
        if (animate && !reducedQuery.matches && titleEl?.animate) {
            titleEl.animate(
                [{ opacity: 0.45, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
                { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
            descEl?.animate?.(
                [{ opacity: 0.5, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
                { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
        }
    }

    function selectScene(idx, { animate = true, fromUser = false } = {}) {
        activeIdx = ((idx % SCENES.length) + SCENES.length) % SCENES.length;
        sceneStartMs = performance.now();
        morphBurst = animate && !reducedQuery.matches ? 1 : 0;

        const targetSet = sceneTargets[activeIdx];
        for (let i = 0; i < dots.length; i++) {
            const t = targetSet[i];
            const d = dots[i];
            d.tx = t.tx;
            d.ty = t.ty;
            d.tz = t.tz;
            d.tr = t.r;
            d.tg = t.g;
            d.tb = t.b;
            d.size = t.size;
            d.role = t.role;
            d.barIdx = t.barIdx;
            d.barAmp = t.barAmp;
            if (animate && !reducedQuery.matches) {
                d.vx += (Math.random() - 0.5) * 0.032;
                d.vy += (Math.random() - 0.5) * 0.032;
                d.vz += (Math.random() - 0.5) * 0.035;
            } else {
                d.x = t.tx; d.y = t.ty; d.z = t.tz;
                d.r = t.r; d.g = t.g; d.b = t.b;
                d.vx = 0; d.vy = 0; d.vz = 0;
            }
        }

        dotButtons.forEach((btn, i) => {
            const selected = i === activeIdx;
            btn.setAttribute('aria-selected', String(selected));
            btn.classList.toggle('is-active', selected);
        });
        syncCopy(activeIdx, animate);

        if (fromUser && reducedQuery.matches) drawFrame(performance.now(), true);
    }

    function resize() {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        width = rect.width;
        height = rect.height;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        rebuildPoolForViewport();
        if (reducedQuery.matches) drawFrame(performance.now(), true);
    }

    function updateProgressUI(now) {
        const activeBtn = dotButtons[activeIdx];
        if (!activeBtn) return;
        const pct = reducedQuery.matches || paused ? 100 : Math.min(100, ((now - sceneStartMs) / ROTATE_MS) * 100);
        activeBtn.style.setProperty('--dot-progress', pct.toFixed(1) + '%');
    }

    function drawFrame(now, staticMode = false) {
        ctx.clearRect(0, 0, width, height);

        const t = now * 0.001;
        const scale = Math.min(width, height) * (mobileQuery.matches ? 0.39 : 0.41);
        const cx = width * 0.5;
        const cy = height * 0.5;

        // Auto-cycle scenes when active and unpaused
        if (!staticMode && !paused && now - sceneStartMs >= ROTATE_MS) {
            selectScene(activeIdx + 1, { animate: true });
        }
        updateProgressUI(now);

        // Smooth 3D rotation (idle oscillation + gentle cursor parallax)
        const targetRotY = staticMode ? 0 : (pointerActive ? pointerX * 0.28 : Math.sin(t * 0.55) * 0.16);
        const targetRotX = staticMode ? 0 : (pointerActive ? -pointerY * 0.2 : Math.cos(t * 0.45) * 0.08);
        rotY += (targetRotY - rotY) * 0.07;
        rotX += (targetRotX - rotX) * 0.07;
        morphBurst *= 0.92;

        const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
        const cosX = Math.cos(rotX), sinX = Math.sin(rotX);

        // Update dot spring physics & project into 2D
        const projected = new Array(dots.length);
        for (let i = 0; i < dots.length; i++) {
            const d = dots[i];
            let goalX = d.tx;
            let goalY = d.ty;
            let goalZ = d.tz;

            if (!staticMode) {
                if (d.role === 'wave') {
                    const waveScale = 0.72 + 0.42 * Math.sin(t * 4.4 + d.barIdx * 0.75);
                    goalY = 0.02 + (d.ty - 0.02) * waveScale;
                } else if (d.role === 'bar') {
                    const pulse = 0.9 + 0.16 * Math.sin(t * 2.8 + d.barIdx * 0.9);
                    goalY = 0.24 + (d.ty - 0.24) * pulse;
                } else if (d.role === 'spark') {
                    goalY += Math.sin(t * 2.4 + d.phase) * 0.025;
                    goalX += Math.cos(t * 2.0 + d.phase) * 0.018;
                } else {
                    goalZ += Math.sin(t * 1.4 + d.phase) * 0.014;
                }

                // Smooth spring toward 3D formation target
                const stiffness = 0.095 - d.stagger * 0.35;
                d.vx = (d.vx + (goalX - d.x) * stiffness) * 0.79;
                d.vy = (d.vy + (goalY - d.y) * stiffness) * 0.79;
                d.vz = (d.vz + (goalZ - d.z) * stiffness) * 0.79;

                // Interactive pointer repulsion field
                if (pointerActive) {
                    const dx = d.x - pointerX;
                    const dy = d.y - pointerY;
                    const distSq = dx * dx + dy * dy;
                    if (distSq < 0.20 && distSq > 0.0001) {
                        const dist = Math.sqrt(distSq);
                        const force = (0.45 - dist) * 0.042;
                        d.vx += (dx / dist) * force;
                        d.vy += (dy / dist) * force;
                        d.vz += force * 0.65;
                    }
                }

                d.x += d.vx;
                d.y += d.vy;
                d.z += d.vz;
                d.r += (d.tr - d.r) * 0.12;
                d.g += (d.tg - d.g) * 0.12;
                d.b += (d.tb - d.b) * 0.12;
            } else {
                d.x = goalX; d.y = goalY; d.z = goalZ;
                d.r = d.tr; d.g = d.tg; d.b = d.tb;
            }

            // 3D rotation around Y then X
            const x1 = d.x * cosY - d.z * sinY;
            const z1 = d.x * sinY + d.z * cosY;
            const y2 = d.y * cosX - z1 * sinX;
            const z2 = d.y * sinX + z1 * cosX;

            const perspective = 2.8 / (2.8 - Math.max(-1.2, Math.min(1.2, z2)));
            const sx = cx + x1 * scale * perspective;
            const sy = cy + y2 * scale * perspective;
            projected[i] = {
                x: sx,
                y: sy,
                z: z2,
                p: perspective,
                r: Math.round(d.r),
                g: Math.round(d.g),
                b: Math.round(d.b),
                size: d.size,
                role: d.role,
                phase: d.phase
            };
        }

        // Depth-sort back to front for crisp 3D parallax overlap
        projected.sort((a, b) => a.z - b.z);

        // Subtle constellation edges during morph bursts or near sparks
        ctx.lineWidth = 0.7;
        for (let i = 0; i < projected.length - 1; i += 4) {
            const a = projected[i];
            const b = projected[i + 1];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (dist < (mobileQuery.matches ? 22 : 28) && (a.role === 'spark' || morphBurst > 0.08)) {
                const lineAlpha = Math.max(0.04, (1 - dist / 28) * (0.14 + morphBurst * 0.25));
                ctx.strokeStyle = `rgba(${a.r},${a.g},${a.b},${lineAlpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
            }
        }

        // Draw luminous 3D particles
        for (let i = 0; i < projected.length; i++) {
            const pt = projected[i];
            const pulse = staticMode ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.6 + pt.phase);
            const baseRadius = (mobileQuery.matches ? 1.85 : 2.15) * pt.size * pt.p;
            const radius = Math.max(1.1, baseRadius + pulse * 0.28);
            const alpha = Math.min(0.98, Math.max(0.32, (0.55 + pt.z * 0.35 + pulse * 0.14)));

            if (pt.role === 'spark' || pt.z > 0.12) {
                ctx.fillStyle = `rgba(${pt.r},${pt.g},${pt.b},${(alpha * 0.22).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, radius * 2.35, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.fillStyle = `rgba(${pt.r},${pt.g},${pt.b},${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function loop(now) {
        rafId = 0;
        if (!inView || document.hidden || reducedQuery.matches) return;
        drawFrame(now, false);
        rafId = requestAnimationFrame(loop);
    }

    function syncAnimationLoop() {
        const shouldRun = inView && !document.hidden && !reducedQuery.matches;
        if (motionBtn) {
            motionBtn.hidden = reducedQuery.matches;
            motionBtn.setAttribute('aria-pressed', String(paused));
            motionBtn.title = paused ? 'Resume rotation' : 'Pause rotation';
            motionBtn.setAttribute('aria-label', motionBtn.title);
            motionBtn.textContent = paused ? '▶' : 'Ⅱ';
        }
        if (shouldRun && !rafId) {
            sceneStartMs = performance.now();
            rafId = requestAnimationFrame(loop);
        } else if (!shouldRun && rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        if (reducedQuery.matches) {
            drawFrame(performance.now(), true);
        }
    }

    // Pointer tilt & magnetic repulsion on desktop
    stage.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2.1;
        pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2.1;
        pointerActive = true;
    });
    stage.addEventListener('pointerleave', () => {
        pointerActive = false;
    });

    // Touch horizontal swipe across stage (preserves vertical page scroll)
    let swipeStart = null;
    stage.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch' && e.isPrimary && !e.target.closest('button, a')) {
            swipeStart = [e.clientX, e.clientY];
        } else {
            swipeStart = null;
        }
    });
    stage.addEventListener('pointercancel', () => { swipeStart = null; });
    stage.addEventListener('pointerup', (e) => {
        if (!swipeStart) return;
        const dx = e.clientX - swipeStart[0];
        const dy = e.clientY - swipeStart[1];
        swipeStart = null;
        if (Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy) * 1.35) {
            selectScene(dx < 0 ? activeIdx + 1 : activeIdx - 1, { animate: true, fromUser: true });
            window.trackKothaEvent?.('hero_stage_swipe', { scene: SCENES[activeIdx].id });
        }
    });

    // Interactive dot buttons
    dotButtons.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
            selectScene(idx, { animate: true, fromUser: true });
            window.trackKothaEvent?.('hero_stage_dot', { scene: SCENES[idx].id });
        });
    });

    // Pause / play button
    motionBtn?.addEventListener('click', () => {
        paused = !paused;
        if (!paused) sceneStartMs = performance.now();
        updateProgressUI(performance.now());
        syncAnimationLoop();
    });

    // Pause offscreen to protect phone battery
    if (window.IntersectionObserver) {
        new IntersectionObserver(([entry]) => {
            inView = Boolean(entry && entry.isIntersecting);
            syncAnimationLoop();
        }, { threshold: 0.04 }).observe(stage);
    }

    if (window.ResizeObserver) {
        new ResizeObserver(resize).observe(canvas);
    } else {
        window.addEventListener('resize', resize);
    }

    document.addEventListener('visibilitychange', syncAnimationLoop);
    reducedQuery.addEventListener?.('change', syncAnimationLoop);
    mobileQuery.addEventListener?.('change', rebuildPoolForViewport);

    document.querySelectorAll('[data-import-source]').forEach((link) => {
        link.addEventListener('click', () => {
            if (link.dataset.importSource) {
                window.trackKothaEvent?.('hero_import', { variant: 'particle_stage_v1', source: link.dataset.importSource });
            }
        });
    });

    resize();
    selectScene(0, { animate: false });
    syncAnimationLoop();
})();
