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
            id: 'logo',
            kicker: 'OnlineKotha · Your living chat archive',
            titleTop: 'Every chat memory',
            titleAccent: 'alive in one place.',
            desc: 'Import WhatsApp chats once — talk with AI in their voice, play media inline, search years back, and keep Wrapped.',
            tag: 'OnlineKotha · Interactive dot preview',
            caption: 'Every message, voice note, and memory connected',
            actionText: 'Open sample chat',
            actionHref: '/app?action=demo',
            mediaEmphasized: false
        },
        {
            id: 'ai',
            kicker: 'AI memory · Context-aware replies',
            titleTop: 'Continue any chat',
            titleAccent: 'with AI context.',
            desc: 'Ask questions or continue old conversations in the same voice — grounded in the messages you choose.',
            tag: 'AI replies · Built from chat context',
            caption: 'Past messages spark context-aware AI replies',
            actionText: 'Try AI demo below',
            actionHref: '#live-playground',
            mediaEmphasized: false
        },
        {
            id: 'media',
            kicker: 'Available now · Photos, videos & voice',
            titleTop: 'Chat with media,',
            titleAccent: 'photos & voice.',
            desc: 'Import a WhatsApp ZIP archive to view shared photos, scrub voice notes smoothly, and search every message.',
            tag: 'Chat with media · Supported now',
            caption: 'Photos, voice waveforms & seekable playback',
            actionText: 'Include media steps',
            actionHref: '#include-media',
            mediaEmphasized: true
        },
        {
            id: 'wrapped',
            kicker: 'Free preview · On your device',
            titleTop: 'Turn chat history',
            titleAccent: 'into 7 story cards.',
            desc: 'See who texts first, busiest days, inside jokes, and yearly activity streaks — then save 9:16 Wrapped cards.',
            tag: 'Chat Wrapped · Interactive stats',
            caption: 'Every message mapped into shareable stats',
            actionText: 'Open Chat Wrapped',
            actionHref: '/whatsapp-wrapped',
            mediaEmphasized: false
        },
        {
            id: 'search',
            kicker: 'Instant archive lookup · Zero scroll',
            titleTop: 'Jump to any date',
            titleAccent: 'or first message.',
            desc: 'Pinpoint exact moments from years ago in milliseconds — filter by speaker, keyword, or calendar day.',
            tag: 'Smart search · Calendar & first chat',
            caption: 'Scan months or jump to day one in one tap',
            actionText: 'Open Chat Viewer',
            actionHref: '/whatsapp-chat-viewer',
            mediaEmphasized: false
        },
        {
            id: 'privacy',
            kicker: 'Your control · Private backups',
            titleTop: 'Private archives,',
            titleAccent: 'kept on your terms.',
            desc: 'Keep temporary local previews in your browser or store encrypted media ZIP archives inside your account.',
            tag: 'Privacy vault · User-controlled storage',
            caption: 'Locked down until you decide to import or delete',
            actionText: 'Where files go',
            actionHref: '#trust',
            mediaEmphasized: false
        }
    ];

    const ROTATE_MS = 5200;

    // Dual Day/Night particle palettes kept semantic by token key so live theme toggles crossfade smoothly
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
            sky: [2, 122, 196],
            slate: [51, 65, 85],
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
        return pal[colKey] || pal.emerald;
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
                orbitPhase: src.orbitPhase || 0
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
            orbitPhase: opts.orbitPhase || 0
        });
    }

    function addLine(arr, x1, y1, z1, x2, y2, z2, n, colKey, opts = {}) {
        for (let i = 0; i < n; i++) {
            const t = n <= 1 ? 0.5 : i / (n - 1);
            pushPoint(
                arr,
                x1 + (x2 - x1) * t,
                y1 + (y2 - y1) * t,
                z1 + (z2 - z1) * t,
                colKey,
                opts
            );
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
            const zShift = Math.sin(idx * 0.45) * 0.035;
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
        addLine(arr, cx - rad, cy, z, cx + rad, cy, z, 7, colKey, { size: 1.25, role: 'spark', ...opts });
        addLine(arr, cx, cy - rad, z, cx, cy + rad, z, 7, colKey, { size: 1.25, role: 'spark', ...opts });
        addLine(arr, cx - rad * 0.48, cy - rad * 0.48, z, cx + rad * 0.48, cy + rad * 0.48, z, 5, colKey, { size: 0.95, role: 'spark', ...opts });
        addLine(arr, cx + rad * 0.48, cy - rad * 0.48, z, cx - rad * 0.48, cy + rad * 0.48, z, 5, colKey, { size: 0.95, role: 'spark', ...opts });
    }

    // Evaluate OnlineKotha SVG infinity loop path normalized around (0,0)
    // Source SVG path (viewBox centered at 50,50):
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
        const normLen = Math.hypot(dx, dy) || 1;
        // Map (15..85, 30..70) into sleek hero scale
        return {
            x: (x - 50) / 36,
            y: (y - 50) / 33,
            z: Math.sin(wrapped * Math.PI * 2) * 0.19,
            nx: -dy / normLen,
            ny: dx / normLen
        };
    }

    // Scene 0: OnlineKotha Logo Infinity Art
    function buildLogoScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Multi-strand 3D ribbon matching the Indigo -> Violet -> Coral -> Sky logo aesthetic
                const totalSteps = 120;
                const strands = [-0.085, 0, 0.085];
                strands.forEach((offset, sIdx) => {
                    for (let i = 0; i < totalSteps; i++) {
                        const u = i / totalSteps;
                        const pt = evalKothaLogoPoint(u);
                        const colKey = u < 0.25 ? 'indigo'
                            : u < 0.50 ? 'coral'
                            : u < 0.75 ? 'violet'
                            : 'sky';
                        const zOff = pt.z + (sIdx - 1) * 0.055;
                        pushPoint(
                            arr,
                            pt.x + pt.nx * offset,
                            pt.y + pt.ny * offset,
                            zOff,
                            colKey,
                            { size: sIdx === 1 ? 1.24 : 0.94 }
                        );
                    }
                });

                // Orbiting luminous beacon dots riding the exact infinity curve (logo.svg motion orb!)
                for (let k = 0; k < 18; k++) {
                    const u = k / 18;
                    const pt = evalKothaLogoPoint(u);
                    pushPoint(arr, pt.x, pt.y, pt.z + 0.08, k % 2 === 0 ? 'amber' : 'emerald', {
                        size: k < 6 ? 1.48 : 1.15,
                        role: 'orbit',
                        orbitPhase: u
                    });
                }

                // Ambient constellation stars around mark
                addSpark(arr, -0.78, -0.52, 0.12, 0.14, 'emerald');
                addSpark(arr, 0.78, 0.52, 0.12, -0.14, 'amber');
                addCircle(arr, 0.0, -0.68, 0.04, 0.1, 8, 'coral', true, { role: 'spark' });
                addCircle(arr, 0.0, 0.68, 0.04, -0.1, 8, 'indigo', true, { role: 'spark' });
            }
        ]);
    }

    // Scene 1: AI Reply (Past chat bubble + Context Synapse Arc + Live AI reply bubble)
    function buildAiScene(count) {
        return mixTargets(count, [
            (arr) => {
                addRoundedBox(arr, -0.34, 0.25, 0.96, 0.54, 0.12, -0.14, 72, 'sky', { size: 1.02 });
                addLine(arr, -0.66, 0.15, -0.1, -0.02, 0.15, -0.1, 14, 'slate', { size: 0.95 });
                addLine(arr, -0.66, 0.30, -0.1, -0.18, 0.30, -0.1, 11, 'slate', { size: 0.9 });
                addLine(arr, -0.68, 0.52, -0.14, -0.78, 0.62, -0.14, 5, 'sky', { size: 1.0 });

                addRoundedBox(arr, 0.26, -0.24, 1.02, 0.62, 0.13, 0.16, 86, 'emerald', { size: 1.15 });
                addLine(arr, -0.08, -0.38, 0.2, 0.60, -0.38, 0.2, 16, 'mint', { size: 1.02 });
                addLine(arr, -0.08, -0.22, 0.2, 0.54, -0.22, 0.2, 14, 'slate', { size: 0.96 });
                addLine(arr, -0.08, -0.06, 0.2, 0.30, -0.06, 0.2, 9, 'mint', { size: 0.96 });
                addLine(arr, 0.66, 0.07, 0.16, 0.78, 0.18, 0.16, 5, 'emerald', { size: 1.05 });

                // WhatsApp double check ticks on AI reply
                addLine(arr, 0.44, -0.02, 0.22, 0.49, 0.03, 0.22, 3, 'sky', { size: 1.05 });
                addLine(arr, 0.49, 0.03, 0.22, 0.57, -0.05, 0.22, 4, 'sky', { size: 1.05 });

                // Context arc linking past chat -> AI reply
                for (let i = 0; i < 24; i++) {
                    const t = i / 23;
                    const x = -0.32 + t * 0.56;
                    const y = 0.02 - Math.sin(t * Math.PI) * 0.24;
                    const z = -0.1 + t * 0.28;
                    pushPoint(arr, x, y, z, i % 2 === 0 ? 'violet' : 'emerald', {
                        size: 1.08,
                        role: 'spark',
                        barIdx: i
                    });
                }

                addSpark(arr, 0.70, -0.66, 0.17, 0.22, 'amber');
                addCircle(arr, -0.78, -0.45, 0.045, 0.06, 8, 'violet', true, { role: 'spark' });
                addCircle(arr, 0.80, 0.45, 0.04, -0.08, 8, 'sky', true, { role: 'spark' });
            }
        ]);
    }

    // Scene 2: Media & Seekable Voice Notes
    function buildMediaScene(count) {
        return mixTargets(count, [
            (arr) => {
                addRoundedBox(arr, -0.38, 0.0, 0.88, 1.12, 0.12, 0.12, 84, 'sky', { size: 1.08 });
                addCircle(arr, -0.16, -0.26, 0.10, 0.16, 18, 'amber', true, { size: 1.1, role: 'spark' });
                addLine(arr, -0.72, 0.34, 0.14, -0.46, -0.08, 0.14, 15, 'emerald', { size: 1.05 });
                addLine(arr, -0.46, -0.08, 0.14, -0.22, 0.34, 0.14, 14, 'emerald', { size: 1.05 });
                addLine(arr, -0.32, 0.34, 0.14, -0.08, 0.02, 0.14, 12, 'mint', { size: 1.0 });
                addLine(arr, -0.08, 0.02, 0.14, 0.02, 0.34, 0.14, 9, 'mint', { size: 1.0 });
                addLine(arr, -0.72, 0.35, 0.14, 0.02, 0.35, 0.14, 18, 'slate', { size: 0.9 });

                // Voice note pill frame & play button
                addRoundedBox(arr, 0.48, 0.02, 0.88, 0.66, 0.14, -0.06, 62, 'violet', { size: 1.0 });
                addCircle(arr, 0.21, 0.02, 0.12, 0.08, 18, 'emerald', false, { size: 1.08 });
                addLine(arr, 0.17, -0.04, 0.1, 0.26, 0.02, 0.1, 4, 'mint', { size: 1.1 });
                addLine(arr, 0.26, 0.02, 0.1, 0.17, 0.08, 0.1, 4, 'mint', { size: 1.1 });
                addLine(arr, 0.17, 0.08, 0.1, 0.17, -0.04, 0.1, 4, 'mint', { size: 1.1 });

                // Animated WhatsApp voice note waveform + scrubber knob
                const waveHeights = [0.16, 0.34, 0.22, 0.44, 0.30, 0.48, 0.24, 0.38, 0.20];
                waveHeights.forEach((h, idx) => {
                    const bx = 0.39 + idx * 0.056;
                    const steps = Math.max(4, Math.round(h * 18));
                    const colKey = idx <= 4 ? 'emerald' : 'sky';
                    for (let s = 0; s < steps; s++) {
                        const f = steps <= 1 ? 0.5 : s / (steps - 1);
                        const y = 0.02 + (f - 0.5) * h;
                        pushPoint(arr, bx, y, 0.08 + (idx % 3) * 0.03, colKey, {
                            size: 1.15,
                            role: 'wave',
                            barIdx: idx,
                            barAmp: h
                        });
                    }
                });
                addCircle(arr, 0.62, 0.02, 0.042, 0.14, 10, 'amber', true, { size: 1.25, role: 'spark' });

                addSpark(arr, 0.66, -0.52, 0.12, 0.18, 'amber');
                addCircle(arr, 0.74, 0.50, 0.04, -0.1, 7, 'coral', true, { role: 'spark' });
            }
        ]);
    }

    // Scene 3: Chat Wrapped (3D Heart + Rising Activity Bars)
    function buildWrappedScene(count) {
        return mixTargets(count, [
            (arr) => {
                const heartN = 128;
                for (let i = 0; i < heartN; i++) {
                    const t = (i / heartN) * Math.PI * 2;
                    const hx = (16 * Math.pow(Math.sin(t), 3)) / 18.5;
                    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17.5;
                    const hz = Math.sin(t * 2) * 0.14;
                    const colKey = i % 5 === 0 ? 'amber' : 'coral';
                    pushPoint(arr, hx, hy - 0.04, hz, colKey, { size: 1.18 });
                }
                const innerN = 64;
                for (let i = 0; i < innerN; i++) {
                    const t = (i / innerN) * Math.PI * 2;
                    const hx = (16 * Math.pow(Math.sin(t), 3)) / 22.5;
                    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 21.5;
                    pushPoint(arr, hx, hy - 0.04, -0.12, 'violet', { size: 0.9 });
                }

                const bars = [
                    { x: -0.28, h: 0.24, col: 'sky' },
                    { x: -0.14, h: 0.38, col: 'mint' },
                    { x: 0.00, h: 0.50, col: 'emerald' },
                    { x: 0.14, h: 0.34, col: 'amber' },
                    { x: 0.28, h: 0.42, col: 'indigo' }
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

                addSpark(arr, -0.76, -0.52, 0.11, 0.18, 'emerald');
                addSpark(arr, 0.76, -0.50, 0.11, -0.12, 'amber');
                addCircle(arr, 0.0, 0.80, 0.036, 0.12, 6, 'emerald', true, { role: 'spark' });
            }
        ]);
    }

    // Scene 4: Smart Search & Calendar Date Jump
    function buildSearchScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Calendar slab in background
                addRoundedBox(arr, -0.22, 0.06, 1.06, 0.96, 0.12, -0.12, 86, 'slate', { size: 1.0 });
                // Calendar top bar divider
                addLine(arr, -0.72, -0.22, -0.1, 0.28, -0.22, -0.1, 18, 'indigo', { size: 1.04 });
                // Calendar binder tabs
                addLine(arr, -0.48, -0.48, -0.1, -0.48, -0.36, -0.1, 5, 'indigo', { size: 1.1 });
                addLine(arr, 0.02, -0.48, -0.1, 0.02, -0.36, -0.1, 5, 'indigo', { size: 1.1 });

                // Calendar matrix dots (with highlighted target memory cell!)
                for (let row = 0; row < 3; row++) {
                    for (let col = 0; col < 5; col++) {
                        const gx = -0.56 + col * 0.17;
                        const gy = -0.05 + row * 0.19;
                        const isTarget = row === 1 && col === 3;
                        addCircle(
                            arr,
                            gx,
                            gy,
                            isTarget ? 0.055 : 0.028,
                            isTarget ? 0.05 : -0.06,
                            isTarget ? 12 : 5,
                            isTarget ? 'amber' : (col % 2 === 0 ? 'sky' : 'slate'),
                            true,
                            { size: isTarget ? 1.25 : 0.95, role: isTarget ? 'spark' : 'idle' }
                        );
                    }
                }

                // Foreground 3D magnifying glass hovering over highlighted date
                const lx = 0.26, ly = -0.04;
                addCircle(arr, lx, ly, 0.40, 0.22, 64, 'emerald', false, { size: 1.22 });
                addCircle(arr, lx, ly, 0.34, 0.20, 42, 'mint', false, { size: 0.96 });
                // Glass glare arc inside lens
                for (let i = 0; i < 12; i++) {
                    const a = -2.4 + (i / 11) * 1.1;
                    pushPoint(arr, lx + Math.cos(a) * 0.22, ly + Math.sin(a) * 0.22, 0.25, 'sky', { size: 1.0, role: 'spark' });
                }
                // Angled handle extending bottom-right
                addLine(arr, lx + 0.29, ly + 0.29, 0.22, lx + 0.62, ly + 0.62, 0.26, 22, 'amber', { size: 1.32 });
                addLine(arr, lx + 0.31, ly + 0.26, 0.20, lx + 0.64, ly + 0.59, 0.24, 18, 'coral', { size: 1.1 });

                addSpark(arr, 0.72, -0.54, 0.11, 0.18, 'amber');
                addSpark(arr, -0.78, 0.56, 0.09, 0.08, 'emerald');
            }
        ]);
    }

    // Scene 5: Privacy Vault / Shield & Padlock
    function buildPrivacyScene(count) {
        return mixTargets(count, [
            (arr) => {
                // Shield silhouette (top shoulders -> curved sides -> pointed apex)
                addLine(arr, -0.56, -0.44, 0.05, 0.0, -0.62, 0.08, 16, 'violet', { size: 1.12 });
                addLine(arr, 0.0, -0.62, 0.08, 0.56, -0.44, 0.05, 16, 'violet', { size: 1.12 });
                for (let i = 0; i < 28; i++) {
                    const t = i / 27;
                    const xL = -0.56 * (1 - t * t);
                    const xR = 0.56 * (1 - t * t);
                    const y = -0.44 + t * 1.12;
                    const z = 0.05 - Math.abs(t - 0.35) * 0.14;
                    const colKey = t < 0.5 ? 'indigo' : 'emerald';
                    pushPoint(arr, xL, y, z, colKey, { size: 1.16 });
                    pushPoint(arr, xR, y, z, colKey, { size: 1.16 });
                }

                // Centered padlock body & arched shackle in z-foreground
                addRoundedBox(arr, 0.0, 0.14, 0.44, 0.36, 0.07, 0.20, 48, 'emerald', { size: 1.14 });
                for (let i = 0; i < 24; i++) {
                    const a = Math.PI + (i / 23) * Math.PI;
                    pushPoint(arr, Math.cos(a) * 0.14, -0.04 + Math.sin(a) * 0.18, 0.20, 'mint', { size: 1.12 });
                }
                // Keyhole dot cluster
                addCircle(arr, 0.0, 0.12, 0.048, 0.24, 9, 'amber', true, { size: 1.24, role: 'spark' });
                addLine(arr, 0.0, 0.14, 0.24, 0.0, 0.23, 0.24, 4, 'amber', { size: 1.14, role: 'spark' });

                // Protective tilted orbital telemetry ring rotating around the shield
                for (let i = 0; i < 42; i++) {
                    const a = (i / 42) * Math.PI * 2;
                    const rx = Math.cos(a) * 0.86;
                    const ry = Math.sin(a) * 0.28 + Math.cos(a) * 0.14;
                    const rz = Math.sin(a) * 0.56;
                    const colKey = i % 7 === 0 ? 'amber' : (i % 2 === 0 ? 'sky' : 'violet');
                    pushPoint(arr, rx, ry, rz, colKey, {
                        size: i % 7 === 0 ? 1.3 : 0.92,
                        role: 'ring',
                        orbitPhase: a
                    });
                }

                addSpark(arr, -0.74, -0.52, 0.10, 0.12, 'sky');
                addSpark(arr, 0.74, 0.44, 0.10, -0.10, 'emerald');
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

    let dotCount = mobileQuery.matches ? 230 : 410;
    let sceneTargets = BUILDERS.map((fn) => fn(dotCount));

    const dots = Array.from({ length: dotCount }, (_, idx) => {
        const tgt = sceneTargets[0][idx] || { tx: 0, ty: 0, tz: 0, colKey: 'indigo', r: 129, g: 140, b: 248, size: 1 };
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
            phase: (idx * 0.37) % (Math.PI * 2),
            stagger: (idx % 19) * 0.012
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
        const nextCount = mobileQuery.matches ? 230 : 410;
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
                    phase: (i * 0.37) % (Math.PI * 2), stagger: (i % 19) * 0.012
                };
            } else {
                Object.assign(dots[i], {
                    tx: t.tx, ty: t.ty, tz: t.tz, colKey: t.colKey,
                    tr: t.r, tg: t.g, tb: t.b,
                    size: t.size, role: t.role, barIdx: t.barIdx, barAmp: t.barAmp, orbitPhase: t.orbitPhase || 0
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
            d.colKey = t.colKey;
            d.tr = t.r;
            d.tg = t.g;
            d.tb = t.b;
            d.size = t.size;
            d.role = t.role;
            d.barIdx = t.barIdx;
            d.barAmp = t.barAmp;
            d.orbitPhase = t.orbitPhase || 0;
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
        dotButtons.forEach((btn, idx) => {
            if (idx !== activeIdx) {
                btn.style.removeProperty('--dot-progress');
                return;
            }
            const pct = reducedQuery.matches || paused ? 100 : Math.min(100, ((now - sceneStartMs) / ROTATE_MS) * 100);
            btn.style.setProperty('--dot-progress', pct.toFixed(1) + '%');
        });
    }

    function drawFrame(now, staticMode = false) {
        ctx.clearRect(0, 0, width, height);

        const t = now * 0.001;
        const dark = isDarkTheme();
        const scale = Math.min(width, height) * (mobileQuery.matches ? 0.39 : 0.41);
        const cx = width * 0.5;
        const cy = height * 0.5;

        if (!staticMode && !paused && now - sceneStartMs >= ROTATE_MS) {
            selectScene(activeIdx + 1, { animate: true });
        }
        updateProgressUI(now);

        const targetRotY = staticMode ? 0 : (pointerActive ? pointerX * 0.28 : Math.sin(t * 0.55) * 0.17);
        const targetRotX = staticMode ? 0 : (pointerActive ? -pointerY * 0.2 : Math.cos(t * 0.45) * 0.09);
        rotY += (targetRotY - rotY) * 0.07;
        rotX += (targetRotX - rotX) * 0.07;
        morphBurst *= 0.92;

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
                    const orb = evalKothaLogoPoint(d.orbitPhase + t * 0.22);
                    goalX = orb.x;
                    goalY = orb.y;
                    goalZ = orb.z + 0.09;
                } else if (d.role === 'ring') {
                    const a = d.orbitPhase + t * 0.65;
                    goalX = Math.cos(a) * 0.86;
                    goalY = Math.sin(a) * 0.28 + Math.cos(a) * 0.14;
                    goalZ = Math.sin(a) * 0.56;
                } else if (d.role === 'wave') {
                    const waveScale = 0.72 + 0.42 * Math.sin(t * 4.4 + d.barIdx * 0.75);
                    goalY = 0.02 + (d.ty - 0.02) * waveScale;
                } else if (d.role === 'bar') {
                    const pulse = 0.9 + 0.16 * Math.sin(t * 2.8 + d.barIdx * 0.9);
                    goalY = 0.24 + (d.ty - 0.24) * pulse;
                } else if (d.role === 'spark') {
                    goalY += Math.sin(t * 2.4 + d.phase) * 0.025;
                    goalX += Math.cos(t * 2.0 + d.phase) * 0.018;
                } else {
                    goalZ += Math.sin(t * 1.4 + d.phase) * 0.015;
                }

                const stiffness = d.role === 'orbit' || d.role === 'ring' ? 0.18 : (0.095 - d.stagger * 0.35);
                d.vx = (d.vx + (goalX - d.x) * stiffness) * 0.79;
                d.vy = (d.vy + (goalY - d.y) * stiffness) * 0.79;
                d.vz = (d.vz + (goalZ - d.z) * stiffness) * 0.79;

                if (pointerActive) {
                    const dx = d.x - pointerX;
                    const dy = d.y - pointerY;
                    const distSq = dx * dx + dy * dy;
                    if (distSq < 0.22 && distSq > 0.0001) {
                        const dist = Math.sqrt(distSq);
                        const force = (0.47 - dist) * 0.044;
                        d.vx += (dx / dist) * force;
                        d.vy += (dy / dist) * force;
                        d.vz += force * 0.65;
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

            const perspective = 2.8 / (2.8 - Math.max(-1.2, Math.min(1.2, z2)));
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
                phase: d.phase
            };
        }

        projected.sort((a, b) => a.z - b.z);

        ctx.lineWidth = dark ? 0.7 : 0.85;
        for (let i = 0; i < projected.length - 1; i += 4) {
            const a = projected[i];
            const b = projected[i + 1];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (dist < (mobileQuery.matches ? 22 : 28) && (a.role === 'spark' || a.role === 'orbit' || morphBurst > 0.08)) {
                const baseLineAlpha = dark ? 0.14 : 0.18;
                const lineAlpha = Math.max(0.05, (1 - dist / 28) * (baseLineAlpha + morphBurst * 0.24));
                ctx.strokeStyle = `rgba(${a.r},${a.g},${a.b},${lineAlpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
            }
        }

        for (let i = 0; i < projected.length; i++) {
            const pt = projected[i];
            const pulse = staticMode ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.6 + pt.phase);
            const baseRadius = (mobileQuery.matches ? 1.85 : 2.18) * pt.size * pt.p;
            const radius = Math.max(1.15, baseRadius + pulse * 0.26);
            const alphaFloor = dark ? 0.34 : 0.58;
            const alpha = Math.min(0.98, Math.max(alphaFloor, (dark ? 0.56 : 0.74) + pt.z * 0.30 + pulse * 0.12));

            if (pt.role === 'spark' || pt.role === 'orbit' || pt.z > 0.14) {
                const haloAlpha = dark ? alpha * 0.22 : alpha * 0.15;
                ctx.fillStyle = `rgba(${pt.r},${pt.g},${pt.b},${haloAlpha.toFixed(3)})`;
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

    motionBtn?.addEventListener('click', () => {
        paused = !paused;
        if (!paused) sceneStartMs = performance.now();
        updateProgressUI(performance.now());
        syncAnimationLoop();
    });

    // Live Day <-> Night theme synchronization when html.dark toggles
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
                window.trackKothaEvent?.('hero_import', { variant: 'particle_stage_v2', source: link.dataset.importSource });
            }
        });
    });

    resize();
    selectScene(0, { animate: false });
    applyThemePalette(true);
    syncAnimationLoop();
})();
