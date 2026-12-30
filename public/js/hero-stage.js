(() => {
    const stage = document.getElementById('hero-stage');
    const canvas = document.getElementById('hero-particle-canvas');
    if (!stage || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const kickerEl = document.getElementById('hero-scene-kicker');
    const titleEl = document.getElementById('home-title');
    const descEl = document.getElementById('hero-scene-desc');
    const captionEl = document.getElementById('hero-canvas-caption');
    const mediaLineEl = document.getElementById('hero-media-hint');
    const dotButtons = [...stage.querySelectorAll('.hero-dot-btn')];

    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mobileQuery = window.matchMedia('(max-width: 640px)');

    const SCENES = [
        {
            id: 'logo',
            kicker: 'OnlineKotha · Your living chat archive',
            titleTop: 'Every chat memory',
            titleAccent: 'alive in one place.',
            desc: 'Import WhatsApp chats once — talk with AI in their voice, play media inline, search years back, and keep Wrapped.',
            caption: 'Every message, voice note, and memory connected',
            auraKey: 'indigo',
            mediaEmphasized: false
        },
        {
            id: 'ai',
            kicker: 'AI memory · Context-aware replies',
            titleTop: 'Continue any chat',
            titleAccent: 'with AI context.',
            desc: 'Ask questions or continue old conversations in the same voice — grounded in the messages you choose.',
            caption: 'Past context flows straight into natural AI replies',
            auraKey: 'emerald',
            mediaEmphasized: false
        },
        {
            id: 'media',
            kicker: 'Available now · Photos, videos & voice',
            titleTop: 'Chat with media,',
            titleAccent: 'photos & voice.',
            desc: 'Import a WhatsApp ZIP archive to view shared photos, scrub voice notes smoothly, and search every message.',
            caption: 'Photos and live voice waveforms side by side',
            auraKey: 'sky',
            mediaEmphasized: true
        },
        {
            id: 'wrapped',
            kicker: 'Free preview · On your device',
            titleTop: 'Turn chat history',
            titleAccent: 'into 7 story cards.',
            desc: 'See who texts first, busiest days, inside jokes, and yearly activity streaks — then save 9:16 Wrapped cards.',
            caption: 'Years of conversations distilled into visual stories',
            auraKey: 'coral',
            mediaEmphasized: false
        },
        {
            id: 'search',
            kicker: 'Instant archive lookup · Zero scroll',
            titleTop: 'Jump to any date',
            titleAccent: 'or first message.',
            desc: 'Pinpoint exact moments from years ago in milliseconds — filter by speaker, keyword, or calendar day.',
            caption: 'Lock onto any date across thousands of messages',
            auraKey: 'amber',
            mediaEmphasized: false
        },
        {
            id: 'privacy',
            kicker: 'Your control · Private backups',
            titleTop: 'Private archives,',
            titleAccent: 'kept on your terms.',
            desc: 'Keep temporary local previews in your browser or store encrypted media ZIP archives inside your account.',
            caption: 'Encrypted storage, completely under your control',
            auraKey: 'violet',
            mediaEmphasized: false
        }
    ];

    const ROTATE_MS = 5400;

    // Saturated museum-grade pigments for Day mode vs luminous glowing tones for Night mode
    const PALETTES = {
        dark: {
            emerald: [52, 211, 153],
            mint: [110, 231, 183],
            sky: [56, 189, 248],
            slate: [226, 232, 240],
            indigo: [129, 140, 248],
            violet: [192, 132, 252],
            coral: [251, 113, 133],
            amber: [251, 191, 36]
        },
        light: {
            emerald: [5, 132, 92],
            mint: [13, 148, 136],
            sky: [2, 116, 192],
            slate: [30, 41, 59],
            indigo: [79, 70, 229],
            violet: [147, 51, 234],
            coral: [225, 29, 72],
            amber: [217, 119, 6]
        }
    };

    function isDarkTheme() {
        return document.documentElement.classList.contains('dark');
    }

    function activePalette() {
        return isDarkTheme() ? PALETTES.dark : PALETTES.light;
    }

    function resolveRGB(colKey) {
        const pal = activePalette();
        return pal[colKey] || pal.indigo;
    }

    function mixTargets(targetCount, builders) {
        const raw = [];
        for (const fn of builders) fn(raw);
        if (raw.length === 0) return [];
        const out = [];
        for (let i = 0; i < targetCount; i++) {
            const idx = Math.floor((i * raw.length) / targetCount);
            const src = raw[Math.min(idx, raw.length - 1)];
            const rgb = resolveRGB(src.colKey);
            out.push({
                tx: src.tx,
                ty: src.ty,
                tz: src.tz,
                colKey: src.colKey,
                r: rgb[0],
                g: rgb[1],
                b: rgb[2],
                size: src.size || 1,
                role: src.role || 'idle',
                barIdx: src.barIdx || 0,
                barAmp: src.barAmp || 0,
                orbitPhase: src.orbitPhase || 0,
                hero: Boolean(src.hero)
            });
        }
        return out;
    }

    function pushPoint(arr, x, y, z, colKey, opts = {}) {
        arr.push({
            tx: x,
            ty: y,
            tz: z,
            colKey,
            size: opts.size || 1,
            role: opts.role || 'idle',
            barIdx: opts.barIdx || 0,
            barAmp: opts.barAmp || 0,
            orbitPhase: opts.orbitPhase || 0,
            hero: Boolean(opts.hero)
        });
    }

    function addLine(arr, x1, y1, z1, x2, y2, z2, n, colKey, opts = {}) {
        for (let i = 0; i < n; i++) {
            const t = n <= 1 ? 0.5 : i / (n - 1);
            pushPoint(arr, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, z1 + (z2 - z1) * t, colKey, opts);
        }
    }

    function addRoundedBox(arr, cx, cy, w, h, rad, z, perimN, colKey, opts = {}) {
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
            const zShift = Math.sin(idx * 0.45) * 0.04;
            pushPoint(arr, p[0], p[1], z + zShift, colKey, opts);
        });
    }

    function addCircle(arr, cx, cy, rad, z, n, colKey, fill = false, opts = {}) {
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const rr = fill ? rad * Math.sqrt((i + 0.5) / n) * 0.92 : rad;
            const ang = fill ? i * 2.399963 : a;
            pushPoint(arr, cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr, z, colKey, opts);
        }
    }

    function addSpark(arr, cx, cy, rad, z, colKey, opts = {}) {
        addLine(arr, cx - rad, cy, z, cx + rad, cy, z, 7, colKey, { size: 1.25, role: 'spark', hero: true, ...opts });
        addLine(arr, cx, cy - rad, z, cx, cy + rad, z, 7, colKey, { size: 1.25, role: 'spark', hero: true, ...opts });
        addLine(arr, cx - rad * 0.5, cy - rad * 0.5, z, cx + rad * 0.5, cy + rad * 0.5, z, 5, colKey, { size: 0.95, role: 'spark', ...opts });
        addLine(arr, cx + rad * 0.5, cy - rad * 0.5, z, cx - rad * 0.5, cy + rad * 0.5, z, 5, colKey, { size: 0.95, role: 'spark', ...opts });
    }

    // Add gentle floating spatial bokeh particles around any 3D sculpture so it feels genuinely boundless on the page
    function addSpatialDust(arr, seedOffset, cols) {
        for (let i = 0; i < 24; i++) {
            const a = i * 2.399963 + seedOffset;
            const rad = 0.78 + (i % 5) * 0.085;
            const x = Math.cos(a) * rad;
            const y = Math.sin(a * 1.15) * rad * 0.62;
            const z = ((i % 7) - 3) * 0.14;
            pushPoint(arr, x, y, z, cols[i % cols.length], { size: 0.65, role: 'spark' });
        }
    }

    // Exact OnlineKotha SVG infinity spline in 3D space:
    // M35 30 C 15 30 15 70 35 70 C 50 70 50 30 65 30 C 85 30 85 70 65 70 C 50 70 50 30 35 30 Z
    function evalKothaLogoPoint(u) {
        const segs = [
            [[35, 30], [15, 30], [15, 70], [35, 70]],
            [[35, 70], [50, 70], [50, 30], [65, 30]],
            [[65, 30], [85, 30], [85, 70], [65, 70]],
            [[65, 70], [50, 70], [50, 30], [35, 30]]
        ];
        const wrapped = ((u % 1) + 1) % 1;
        const scaled = wrapped * segs.length;
        const idx = Math.min(segs.length - 1, Math.floor(scaled));
        const t = scaled - idx;
        const [p0, p1, p2, p3] = segs[idx];
        const mt = 1 - t;
        const x = mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0];
        const y = mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1];
        const dx = 3 * mt * mt * (p1[0] - p0[0]) + 6 * mt * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
        const dy = 3 * mt * mt * (p1[1] - p0[1]) + 6 * mt * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
        const len = Math.hypot(dx, dy) || 1;
        return {
            x: (x - 50) / 31.5,
            y: (y - 50) / 29,
            z: Math.sin(wrapped * Math.PI * 2) * 0.24,
            nx: -dy / len,
            ny: dx / len
        };
    }

    // Scene 0: OnlineKotha Volumetric 3D Twisted Infinity Ribbon + Twin Comet Streams
    function buildLogoScene(count) {
        return mixTargets(count, [
            (arr) => {
                const steps = 135;
                // 5-strand cylindrical torus twist around exact OnlineKotha spline
                const tubeRadius = 0.105;
                for (let s = 0; s < 5; s++) {
                    const ringPhase = (s / 5) * Math.PI * 2;
                    for (let i = 0; i < steps; i++) {
                        const u = i / steps;
                        const pt = evalKothaLogoPoint(u);
                        const twist = ringPhase + u * Math.PI * 6;
                        const radial = Math.cos(twist) * tubeRadius;
                        const zBump = Math.sin(twist) * tubeRadius * 1.15;
                        const colKey = u < 0.25 ? 'indigo'
                            : u < 0.50 ? 'coral'
                            : u < 0.75 ? 'violet'
                            : 'sky';
                        pushPoint(
                            arr,
                            pt.x + pt.nx * radial,
                            pt.y + pt.ny * radial,
                            pt.z + zBump,
                            colKey,
                            { size: s === 0 ? 1.24 : 0.92, hero: s === 0 }
                        );
                    }
                }

                // Glowing inner spine accent + 26 fast twin comet particles streaming along the loop
                for (let k = 0; k < 28; k++) {
                    const u = k / 28;
                    const pt = evalKothaLogoPoint(u);
                    const head = k % 7 === 0;
                    pushPoint(arr, pt.x, pt.y, pt.z + 0.09, k % 2 === 0 ? 'amber' : 'emerald', {
                        size: head ? 1.55 : 1.14,
                        role: 'orbit',
                        orbitPhase: u,
                        hero: true
                    });
                }

                addSpark(arr, -0.82, -0.50, 0.12, 0.18, 'emerald');
                addSpark(arr, 0.82, 0.50, 0.12, -0.16, 'amber');
                addSpatialDust(arr, 0.4, ['indigo', 'violet', 'coral', 'sky']);
            }
        ]);
    }

    // Scene 1: Layered Archive Memory -> Live AI Neural Reply Sculpture
    function buildAiScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Deep archive card echo in furthest Z plane
                addRoundedBox(arr, -0.44, 0.36, 0.90, 0.46, 0.11, -0.34, 52, 'indigo', { size: 0.84 });
                // Foregrounded past WhatsApp message card
                addRoundedBox(arr, -0.34, 0.24, 0.98, 0.54, 0.12, -0.12, 76, 'sky', { size: 1.04 });
                addLine(arr, -0.66, 0.14, -0.09, -0.02, 0.14, -0.09, 14, 'slate', { size: 0.95 });
                addLine(arr, -0.66, 0.29, -0.09, -0.16, 0.29, -0.09, 12, 'slate', { size: 0.9 });

                // Elevated foreground live AI reply bubble
                addRoundedBox(arr, 0.28, -0.22, 1.06, 0.64, 0.14, 0.20, 92, 'emerald', { size: 1.2, hero: true });
                addLine(arr, -0.08, -0.36, 0.24, 0.62, -0.36, 0.24, 16, 'mint', { size: 1.05 });
                addLine(arr, -0.08, -0.21, 0.24, 0.56, -0.21, 0.24, 14, 'slate', { size: 0.98 });
                addLine(arr, -0.08, -0.06, 0.24, 0.34, -0.06, 0.24, 10, 'mint', { size: 0.96 });
                // Double check mark
                addLine(arr, 0.46, -0.01, 0.26, 0.51, 0.04, 0.26, 3, 'sky', { size: 1.15, hero: true });
                addLine(arr, 0.51, 0.04, 0.26, 0.60, -0.05, 0.26, 4, 'sky', { size: 1.15, hero: true });

                // Flowing synapse stream transporting context upward continuously
                for (let i = 0; i < 32; i++) {
                    const f = i / 32;
                    pushPoint(arr, -0.34 + f * 0.62, 0.16 - Math.sin(f * Math.PI) * 0.30, -0.12 + f * 0.34, i % 3 === 0 ? 'amber' : (i % 2 === 0 ? 'violet' : 'emerald'), {
                        size: 1.16,
                        role: 'flow',
                        orbitPhase: f,
                        hero: i % 4 === 0
                    });
                }

                addSpark(arr, 0.72, -0.64, 0.16, 0.26, 'amber');
                addSpatialDust(arr, 1.3, ['emerald', 'sky', 'violet', 'amber']);
            }
        ]);
    }

    // Scene 2: 3D Tilted Photo Card + Live Equalizer Voice Note + Playhead
    function buildMediaScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Tilted 3D landscape Polaroid card on left
                addRoundedBox(arr, -0.40, -0.02, 0.90, 1.14, 0.12, 0.12, 86, 'sky', { size: 1.1, hero: true });
                addCircle(arr, -0.17, -0.28, 0.105, 0.20, 20, 'amber', true, { size: 1.18, role: 'spark', hero: true });
                // Dual layered mountain peaks with genuine Z relief
                addLine(arr, -0.74, 0.34, 0.16, -0.46, -0.10, 0.24, 16, 'emerald', { size: 1.08 });
                addLine(arr, -0.46, -0.10, 0.24, -0.20, 0.34, 0.16, 15, 'emerald', { size: 1.08 });
                addLine(arr, -0.32, 0.34, 0.12, -0.07, 0.01, 0.18, 12, 'mint', { size: 1.02 });
                addLine(arr, -0.07, 0.01, 0.18, 0.04, 0.34, 0.12, 10, 'mint', { size: 1.02 });
                addLine(arr, -0.74, 0.36, 0.16, 0.04, 0.36, 0.16, 18, 'slate', { size: 0.92 });

                // Sculpted voice note player card on right
                addRoundedBox(arr, 0.48, 0.02, 0.92, 0.68, 0.15, -0.04, 68, 'violet', { size: 1.04 });
                addCircle(arr, 0.18, 0.02, 0.12, 0.12, 20, 'emerald', false, { size: 1.12, hero: true });
                addLine(arr, 0.14, -0.04, 0.14, 0.23, 0.02, 0.14, 4, 'mint', { size: 1.15 });
                addLine(arr, 0.23, 0.02, 0.14, 0.14, 0.08, 0.14, 4, 'mint', { size: 1.15 });
                addLine(arr, 0.14, 0.08, 0.14, 0.14, -0.04, 0.14, 4, 'mint', { size: 1.15 });

                // 11 symmetric live oscillating waveform columns + scrubbing amber beacon
                const waveHeights = [0.16, 0.32, 0.24, 0.46, 0.34, 0.52, 0.28, 0.42, 0.24, 0.34, 0.18];
                waveHeights.forEach((h, idx) => {
                    const bx = 0.36 + idx * 0.050;
                    const steps = Math.max(4, Math.round(h * 18));
                    const colKey = idx <= 5 ? 'emerald' : 'sky';
                    for (let s = 0; s < steps; s++) {
                        const f = steps <= 1 ? 0.5 : s / (steps - 1);
                        const y = 0.02 + (f - 0.5) * h;
                        pushPoint(arr, bx, y, 0.10 + (idx % 3) * 0.04, colKey, {
                            size: 1.15,
                            role: 'wave',
                            barIdx: idx,
                            barAmp: h,
                            hero: idx === 5
                        });
                    }
                });
                // Animated moving scrubber dot riding along the waveform axis
                addCircle(arr, 0.56, 0.02, 0.042, 0.22, 10, 'amber', true, { size: 1.32, role: 'scrubber', hero: true });

                addSpark(arr, 0.68, -0.52, 0.12, 0.20, 'amber');
                addSpatialDust(arr, 2.2, ['sky', 'emerald', 'violet', 'amber']);
            }
        ]);
    }

    // Scene 3: 3D Volumetric Heart Lattice + Equalizer Stats
    function buildWrappedScene(count) {
        return mixTargets(count, [
            (arr) => {
                // 3 Z-depth shell contours creating true 3D volume
                const shells = [
                    { zAmp: 0.22, scale: 17.5, zBias: 0.08, col: 'coral', size: 1.24, hero: true, n: 120 },
                    { zAmp: 0.14, scale: 20.0, zBias: -0.10, col: 'violet', size: 0.98, hero: false, n: 78 },
                    { zAmp: 0.10, scale: 15.6, zBias: -0.22, col: 'indigo', size: 0.86, hero: false, n: 64 }
                ];
                shells.forEach((sh) => {
                    for (let i = 0; i < sh.n; i++) {
                        const t = (i / sh.n) * Math.PI * 2;
                        const hx = (16 * Math.pow(Math.sin(t), 3)) / sh.scale;
                        const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / (sh.scale - 0.8);
                        const hz = Math.sin(t * 2) * sh.zAmp + sh.zBias;
                        pushPoint(arr, hx, hy - 0.05, hz, i % 9 === 0 ? 'amber' : sh.col, { size: sh.size, hero: sh.hero });
                    }
                });

                const bars = [
                    { x: -0.28, h: 0.24, col: 'sky' },
                    { x: -0.14, h: 0.38, col: 'mint' },
                    { x: 0.00, h: 0.50, col: 'emerald' },
                    { x: 0.14, h: 0.36, col: 'amber' },
                    { x: 0.28, h: 0.44, col: 'indigo' }
                ];
                bars.forEach((b, bIdx) => {
                    const steps = Math.round(b.h * 26);
                    for (let s = 0; s < steps; s++) {
                        const f = steps <= 1 ? 0 : s / (steps - 1);
                        const y = 0.24 - f * b.h;
                        pushPoint(arr, b.x - 0.022, y, 0.20, b.col, { size: 1.14, role: 'bar', barIdx: bIdx, barAmp: b.h, hero: bIdx === 2 });
                        pushPoint(arr, b.x + 0.022, y, 0.20, b.col, { size: 1.14, role: 'bar', barIdx: bIdx, barAmp: b.h });
                    }
                });

                addSpark(arr, -0.78, -0.50, 0.11, 0.18, 'emerald');
                addSpark(arr, 0.78, -0.48, 0.11, -0.14, 'amber');
                addSpatialDust(arr, 3.1, ['coral', 'amber', 'emerald', 'violet']);
            }
        ]);
    }

    // Scene 4: Perspective Search Matrix + Angled 3D Magnifying Glass
    function buildSearchScene(count) {
        return mixTargets(count, [
            (arr) => {
                addRoundedBox(arr, -0.24, 0.05, 1.10, 0.98, 0.12, -0.16, 88, 'slate', { size: 1.0 });
                addLine(arr, -0.76, -0.24, -0.14, 0.28, -0.24, -0.14, 20, 'indigo', { size: 1.06 });
                addLine(arr, -0.50, -0.50, -0.14, -0.50, -0.37, -0.14, 5, 'indigo', { size: 1.12 });
                addLine(arr, 0.04, -0.50, -0.14, 0.04, -0.37, -0.14, 5, 'indigo', { size: 1.12 });

                for (let row = 0; row < 3; row++) {
                    for (let col = 0; col < 5; col++) {
                        const gx = -0.58 + col * 0.175;
                        const gy = -0.06 + row * 0.195;
                        const isTarget = row === 1 && col === 3;
                        addCircle(
                            arr, gx, gy,
                            isTarget ? 0.062 : 0.030,
                            isTarget ? 0.06 : -0.08,
                            isTarget ? 14 : 6,
                            isTarget ? 'amber' : (col % 2 === 0 ? 'sky' : 'slate'),
                            true,
                            { size: isTarget ? 1.32 : 0.94, role: isTarget ? 'spark' : 'idle', hero: isTarget }
                        );
                    }
                }

                // Foreground 3D loupe rim + bevel + lens glare + handle
                const lx = 0.24, ly = -0.04;
                addCircle(arr, lx, ly, 0.42, 0.24, 68, 'emerald', false, { size: 1.26, hero: true });
                addCircle(arr, lx, ly, 0.35, 0.20, 44, 'mint', false, { size: 0.98 });
                for (let i = 0; i < 14; i++) {
                    const a = -2.45 + (i / 13) * 1.15;
                    pushPoint(arr, lx + Math.cos(a) * 0.23, ly + Math.sin(a) * 0.23, 0.28, 'sky', { size: 1.06, role: 'spark', hero: true });
                }
                addLine(arr, lx + 0.30, ly + 0.30, 0.24, lx + 0.65, ly + 0.65, 0.30, 24, 'amber', { size: 1.35, hero: true });
                addLine(arr, lx + 0.32, ly + 0.27, 0.21, lx + 0.67, ly + 0.62, 0.27, 18, 'coral', { size: 1.1 });

                addSpark(arr, 0.74, -0.54, 0.12, 0.20, 'amber');
                addSpatialDust(arr, 4.0, ['emerald', 'sky', 'amber', 'indigo']);
            }
        ]);
    }

    // Scene 5: Sculpted 3D Shield + Padlock + Dual Counter-Rotating Gyroscope Rings
    function buildPrivacyScene(count) {
        return mixTargets(count, [
            (arr) => {
                addLine(arr, -0.56, -0.44, 0.05, 0.0, -0.64, 0.09, 18, 'violet', { size: 1.16, hero: true });
                addLine(arr, 0.0, -0.64, 0.09, 0.56, -0.44, 0.05, 18, 'violet', { size: 1.16, hero: true });
                for (let i = 0; i < 30; i++) {
                    const t = i / 29;
                    const xL = -0.56 * (1 - t * t);
                    const xR = 0.56 * (1 - t * t);
                    const y = -0.44 + t * 1.14;
                    const z = 0.05 - Math.abs(t - 0.35) * 0.15;
                    const colKey = t < 0.5 ? 'indigo' : 'emerald';
                    pushPoint(arr, xL, y, z, colKey, { size: 1.18, hero: true });
                    pushPoint(arr, xR, y, z, colKey, { size: 1.18, hero: true });
                }

                // Foreground padlock & shackle
                addRoundedBox(arr, 0.0, 0.14, 0.44, 0.36, 0.07, 0.22, 52, 'emerald', { size: 1.18, hero: true });
                for (let i = 0; i < 24; i++) {
                    const a = Math.PI + (i / 23) * Math.PI;
                    pushPoint(arr, Math.cos(a) * 0.14, -0.04 + Math.sin(a) * 0.18, 0.22, 'mint', { size: 1.14, hero: true });
                }
                addCircle(arr, 0.0, 0.12, 0.05, 0.26, 10, 'amber', true, { size: 1.28, role: 'spark', hero: true });
                addLine(arr, 0.0, 0.14, 0.26, 0.0, 0.24, 0.26, 4, 'amber', { size: 1.16, role: 'spark' });

                // Dual counter-rotating 3D gyroscope orbital rings
                for (let i = 0; i < 42; i++) {
                    const a = (i / 42) * Math.PI * 2;
                    pushPoint(arr, Math.cos(a) * 0.88, Math.sin(a) * 0.28 + Math.cos(a) * 0.16, Math.sin(a) * 0.58, i % 7 === 0 ? 'amber' : 'sky', {
                        size: i % 7 === 0 ? 1.32 : 0.94,
                        role: 'ringA',
                        orbitPhase: a,
                        hero: i % 7 === 0
                    });
                }
                for (let i = 0; i < 36; i++) {
                    const a = (i / 36) * Math.PI * 2;
                    pushPoint(arr, Math.cos(a) * 0.78, Math.sin(a) * 0.26 - Math.cos(a) * 0.20, Math.sin(a) * 0.52, i % 6 === 0 ? 'emerald' : 'violet', {
                        size: i % 6 === 0 ? 1.26 : 0.88,
                        role: 'ringB',
                        orbitPhase: a
                    });
                }

                addSpatialDust(arr, 5.1, ['violet', 'sky', 'emerald', 'amber']);
            }
        ]);
    }

    const BUILDERS = [
        buildLogoScene,
        buildAiScene,
        buildMediaScene,
        buildWrappedScene,
        buildSearchScene,
        buildPrivacyScene
    ];

    let dotCount = mobileQuery.matches ? 280 : 540;
    let sceneTargets = BUILDERS.map((fn) => fn(dotCount));

    const dots = Array.from({ length: dotCount }, (_, idx) => {
        const tgt = sceneTargets[0][idx] || { tx: 0, ty: 0, tz: 0, colKey: 'indigo', r: 129, g: 140, b: 248, size: 1 };
        return {
            x: tgt.tx + (Math.random() - 0.5) * 0.45,
            y: tgt.ty + (Math.random() - 0.5) * 0.45,
            z: tgt.tz + (Math.random() - 0.5) * 0.45,
            vx: 0,
            vy: 0,
            vz: 0,
            tx: tgt.tx,
            ty: tgt.ty,
            tz: tgt.tz,
            colKey: tgt.colKey || 'indigo',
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
            orbitPhase: tgt.orbitPhase || 0,
            hero: Boolean(tgt.hero),
            phase: (idx * 0.37) % (Math.PI * 2),
            stagger: (idx % 23) * 0.011
        };
    });

    function applyThemePalette(instant = false) {
        for (let s = 0; s < sceneTargets.length; s++) {
            const targetList = sceneTargets[s];
            for (let j = 0; j < targetList.length; j++) {
                const rgb = resolveRGB(targetList[j].colKey);
                targetList[j].r = rgb[0];
                targetList[j].g = rgb[1];
                targetList[j].b = rgb[2];
            }
        }
        const activeList = sceneTargets[activeIdx];
        for (let i = 0; i < dots.length; i++) {
            const tgt = activeList && activeList[i];
            const rgb = resolveRGB((tgt && tgt.colKey) || dots[i].colKey);
            dots[i].colKey = (tgt && tgt.colKey) || dots[i].colKey;
            dots[i].tr = rgb[0];
            dots[i].tg = rgb[1];
            dots[i].tb = rgb[2];
            if (instant) {
                dots[i].r = rgb[0];
                dots[i].g = rgb[1];
                dots[i].b = rgb[2];
            }
        }
        if (reducedQuery.matches || !rafId) {
            drawFrame(performance.now(), reducedQuery.matches);
        }
    }

    function rebuildPoolForViewport() {
        const nextCount = mobileQuery.matches ? 280 : 540;
        if (nextCount === dotCount) return;
        dotCount = nextCount;
        sceneTargets = BUILDERS.map((fn) => fn(dotCount));
        dots.length = dotCount;
        for (let i = 0; i < dotCount; i++) {
            const t = sceneTargets[activeIdx][i];
            if (!dots[i]) {
                dots[i] = {
                    x: t.tx, y: t.ty, z: t.tz, vx: 0, vy: 0, vz: 0,
                    tx: t.tx, ty: t.ty, tz: t.tz, colKey: t.colKey, r: t.r, g: t.g, b: t.b,
                    tr: t.r, tg: t.g, tb: t.b, size: t.size,
                    role: t.role, barIdx: t.barIdx, barAmp: t.barAmp, orbitPhase: t.orbitPhase || 0,
                    hero: Boolean(t.hero),
                    phase: (i * 0.37) % (Math.PI * 2), stagger: (i % 23) * 0.011
                };
            } else {
                Object.assign(dots[i], {
                    tx: t.tx, ty: t.ty, tz: t.tz, colKey: t.colKey,
                    tr: t.r, tg: t.g, tb: t.b,
                    size: t.size, role: t.role, barIdx: t.barIdx, barAmp: t.barAmp,
                    orbitPhase: t.orbitPhase || 0, hero: Boolean(t.hero)
                });
            }
        }
    }

    let activeIdx = 0;
    let inView = true;
    let hoverStage = false;
    let morphBurst = 0;
    let shockStrength = 0;
    let shockX = 0;
    let shockY = 0;
    let sceneStartMs = performance.now();
    let pointerX = 0;
    let pointerY = 0;
    let pointerActive = false;
    let rotX = 0;
    let rotY = 0;
    let width = 540;
    let height = 396;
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
        if (captionEl) captionEl.textContent = s.caption;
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
            d.colKey = t.colKey;
            d.tr = t.r;
            d.tg = t.g;
            d.tb = t.b;
            d.size = t.size;
            d.role = t.role;
            d.barIdx = t.barIdx;
            d.barAmp = t.barAmp;
            d.orbitPhase = t.orbitPhase || 0;
            d.hero = Boolean(t.hero);
            if (animate && !reducedQuery.matches) {
                d.vx += (Math.random() - 0.5) * 0.042;
                d.vy += (Math.random() - 0.5) * 0.042;
                d.vz += (Math.random() - 0.5) * 0.048;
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
        dotButtons.forEach((btn, idx) => {
            if (idx !== activeIdx) {
                btn.style.removeProperty('--dot-progress');
                return;
            }
            const pct = reducedQuery.matches || hoverStage ? 100 : Math.min(100, ((now - sceneStartMs) / ROTATE_MS) * 100);
            btn.style.setProperty('--dot-progress', pct.toFixed(1) + '%');
        });
    }

    function drawFrame(now, staticMode = false) {
        ctx.clearRect(0, 0, width, height);

        const t = now * 0.001;
        const dark = isDarkTheme();
        const scale = Math.min(width, height) * (mobileQuery.matches ? 0.42 : 0.43);
        const cx = width * 0.5;
        const cy = height * 0.5;

        // Ambient edgeless glow floating softly behind sculpture (hits alpha 0 well inside bounds -> zero visible frame)
        const auraCol = resolveRGB(SCENES[activeIdx]?.auraKey || 'indigo');
        const auraRadius = Math.min(width, height) * 0.49;
        const grad = ctx.createRadialGradient(cx, cy, auraRadius * 0.08, cx, cy, auraRadius);
        grad.addColorStop(0, `rgba(${auraCol[0]},${auraCol[1]},${auraCol[2]},${dark ? 0.14 : 0.095})`);
        grad.addColorStop(0.55, `rgba(${auraCol[0]},${auraCol[1]},${auraCol[2]},${dark ? 0.045 : 0.03})`);
        grad.addColorStop(1, `rgba(${auraCol[0]},${auraCol[1]},${auraCol[2]},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
        ctx.fill();

        if (!staticMode && !hoverStage && now - sceneStartMs >= ROTATE_MS) {
            selectScene(activeIdx + 1, { animate: true });
        }
        updateProgressUI(now);

        // Dramatic smooth 3D camera sway + responsive cursor parallax tilt
        const targetRotY = staticMode ? 0 : (pointerActive ? pointerX * 0.36 : Math.sin(t * 0.62) * 0.22);
        const targetRotX = staticMode ? 0 : (pointerActive ? -pointerY * 0.26 : Math.cos(t * 0.48) * 0.11);
        rotY += (targetRotY - rotY) * 0.075;
        rotX += (targetRotX - rotX) * 0.075;
        morphBurst *= 0.92;
        shockStrength *= 0.91;

        const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
        const cosX = Math.cos(rotX), sinX = Math.sin(rotX);

        const projected = new Array(dots.length);
        for (let i = 0; i < dots.length; i++) {
            const d = dots[i];
            let goalX = d.tx;
            let goalY = d.ty;
            let goalZ = d.tz;

            if (!staticMode) {
                if (d.role === 'orbit') {
                    const orb = evalKothaLogoPoint(d.orbitPhase + t * 0.26);
                    goalX = orb.x;
                    goalY = orb.y;
                    goalZ = orb.z + 0.10;
                } else if (d.role === 'flow') {
                    const fp = (d.orbitPhase + t * 0.42) % 1;
                    goalX = -0.34 + fp * 0.62;
                    goalY = 0.16 - Math.sin(fp * Math.PI) * 0.30;
                    goalZ = -0.12 + fp * 0.34;
                } else if (d.role === 'scrubber') {
                    const sweep = (Math.sin(t * 1.45) + 1) * 0.5;
                    goalX = 0.36 + sweep * 0.50;
                    goalZ = 0.22;
                } else if (d.role === 'ringA') {
                    const a = d.orbitPhase + t * 0.72;
                    goalX = Math.cos(a) * 0.88;
                    goalY = Math.sin(a) * 0.28 + Math.cos(a) * 0.16;
                    goalZ = Math.sin(a) * 0.58;
                } else if (d.role === 'ringB') {
                    const a = d.orbitPhase - t * 0.58;
                    goalX = Math.cos(a) * 0.78;
                    goalY = Math.sin(a) * 0.26 - Math.cos(a) * 0.20;
                    goalZ = Math.sin(a) * 0.52;
                } else if (d.role === 'wave') {
                    const waveScale = 0.68 + 0.48 * Math.sin(t * 4.8 + d.barIdx * 0.72);
                    goalY = 0.02 + (d.ty - 0.02) * waveScale;
                } else if (d.role === 'bar') {
                    const pulse = 0.88 + 0.18 * Math.sin(t * 2.9 + d.barIdx * 0.85);
                    goalY = 0.24 + (d.ty - 0.24) * pulse;
                } else if (d.role === 'spark') {
                    goalY += Math.sin(t * 2.5 + d.phase) * 0.028;
                    goalX += Math.cos(t * 2.1 + d.phase) * 0.020;
                } else {
                    goalZ += Math.sin(t * 1.5 + d.phase) * 0.018;
                }

                const isFastRole = d.role === 'orbit' || d.role === 'flow' || d.role === 'ringA' || d.role === 'ringB' || d.role === 'scrubber';
                const stiffness = isFastRole ? 0.20 : (0.095 - d.stagger * 0.34);
                d.vx = (d.vx + (goalX - d.x) * stiffness) * 0.79;
                d.vy = (d.vy + (goalY - d.y) * stiffness) * 0.79;
                d.vz = (d.vz + (goalZ - d.z) * stiffness) * 0.79;

                // Fluid magnetic displacement around pointer
                if (pointerActive) {
                    const dx = d.x - pointerX;
                    const dy = d.y - pointerY;
                    const distSq = dx * dx + dy * dy;
                    if (distSq < 0.26 && distSq > 0.0001) {
                        const dist = Math.sqrt(distSq);
                        const falloff = 1 - dist / 0.51;
                        const force = falloff * 0.036;
                        d.vx += (dx / dist) * force - (dy / dist) * force * 0.28;
                        d.vy += (dy / dist) * force + (dx / dist) * force * 0.28;
                        d.vz += falloff * 0.028;
                    }
                }

                // Radial shockwave on canvas click/tap
                if (shockStrength > 0.03) {
                    const dx = d.x - shockX;
                    const dy = d.y - shockY;
                    const dist = Math.hypot(dx, dy) || 0.01;
                    if (dist < 0.95) {
                        const push = (1 - dist / 0.95) * shockStrength * 0.055;
                        d.vx += (dx / dist) * push;
                        d.vy += (dy / dist) * push;
                        d.vz += push * 0.9;
                    }
                }

                d.x += d.vx;
                d.y += d.vy;
                d.z += d.vz;
                d.r += (d.tr - d.r) * 0.14;
                d.g += (d.tg - d.g) * 0.14;
                d.b += (d.tb - d.b) * 0.14;
            } else {
                d.x = goalX; d.y = goalY; d.z = goalZ;
                d.r = d.tr; d.g = d.tg; d.b = d.tb;
            }

            const x1 = d.x * cosY - d.z * sinY;
            const z1 = d.x * sinY + d.z * cosY;
            const y2 = d.y * cosX - z1 * sinX;
            const z2 = d.y * sinX + z1 * cosX;

            const perspective = 2.9 / (2.9 - Math.max(-1.25, Math.min(1.25, z2)));
            projected[i] = {
                x: cx + x1 * scale * perspective,
                y: cy + y2 * scale * perspective,
                z: z2,
                p: perspective,
                r: Math.round(d.r),
                g: Math.round(d.g),
                b: Math.round(d.b),
                size: d.size,
                role: d.role,
                hero: d.hero,
                phase: d.phase
            };
        }

        projected.sort((a, b) => a.z - b.z);

        // Living constellation links near active streams, morphs, or cursor pointer
        ctx.lineWidth = dark ? 0.75 : 0.9;
        const maxLinkDist = mobileQuery.matches ? 24 : 30;
        const cursorCanvasX = cx + pointerX * scale;
        const cursorCanvasY = cy + pointerY * scale;
        for (let i = 0; i < projected.length - 1; i += 3) {
            const a = projected[i];
            const b = projected[i + 1];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (dist < maxLinkDist) {
                const nearCursor = pointerActive && Math.hypot(a.x - cursorCanvasX, a.y - cursorCanvasY) < 76;
                if (a.role === 'orbit' || a.role === 'flow' || a.role === 'spark' || nearCursor || morphBurst > 0.08) {
                    const baseAlpha = dark ? 0.16 : 0.21;
                    const boost = nearCursor ? 0.22 : (morphBurst * 0.24);
                    const lineAlpha = Math.max(0.05, (1 - dist / maxLinkDist) * (baseAlpha + boost));
                    ctx.strokeStyle = `rgba(${a.r},${a.g},${a.b},${lineAlpha.toFixed(3)})`;
                    ctx.beginPath();
                    ctx.moveTo(a.x, a.y);
                    ctx.lineTo(b.x, b.y);
                    ctx.stroke();
                }
            }
        }

        // Depth-layered 3D spheres with soft volumetric bloom & specular glint
        for (let i = 0; i < projected.length; i++) {
            const pt = projected[i];
            const pulse = staticMode ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.8 + pt.phase);
            const baseRadius = (mobileQuery.matches ? 1.95 : 2.25) * pt.size * pt.p;
            const radius = Math.max(1.15, baseRadius + pulse * 0.28);
            const alphaFloor = dark ? 0.36 : 0.62;
            const alpha = Math.min(0.99, Math.max(alphaFloor, (dark ? 0.58 : 0.78) + pt.z * 0.30 + pulse * 0.12));

            if (pt.hero || pt.role === 'orbit' || pt.role === 'flow' || pt.role === 'scrubber' || pt.z > 0.16) {
                const haloAlpha = dark ? alpha * 0.25 : alpha * 0.16;
                ctx.fillStyle = `rgba(${pt.r},${pt.g},${pt.b},${haloAlpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, radius * 2.5, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.fillStyle = `rgba(${pt.r},${pt.g},${pt.b},${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
            ctx.fill();

            if (pt.hero && pt.z > 0.05 && dark) {
                ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.35).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(pt.x - radius * 0.25, pt.y - radius * 0.25, radius * 0.36, 0, Math.PI * 2);
                ctx.fill();
            }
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

    canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2.1;
        pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2.1;
        pointerActive = true;
    });
    canvas.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'touch') hoverStage = true;
    });
    canvas.addEventListener('pointerleave', () => {
        pointerActive = false;
        hoverStage = false;
        sceneStartMs = performance.now();
    });

    canvas.addEventListener('click', (e) => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        shockX = ((e.clientX - rect.left) / rect.width - 0.5) * 2.0;
        shockY = ((e.clientY - rect.top) / rect.height - 0.5) * 2.0;
        shockStrength = 1;
    });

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

    dotButtons.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
            selectScene(idx, { animate: true, fromUser: true });
            window.trackKothaEvent?.('hero_stage_dot', { scene: SCENES[idx].id });
        });
    });

    if (window.MutationObserver) {
        new MutationObserver(() => {
            applyThemePalette(false);
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }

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
                window.trackKothaEvent?.('hero_import', { variant: 'particle_stage_frameless_v3', source: link.dataset.importSource });
            }
        });
    });

    resize();
    selectScene(0, { animate: false });
    applyThemePalette(true);
    syncAnimationLoop();
})();
