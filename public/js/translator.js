(function () {
    'use strict';

    if (window.__kothaTranslatorLoaded) return;
    window.__kothaTranslatorLoaded = true;

    const STORAGE_LANG = 'kotha_lang';
    const STORAGE_DISMISS = 'kotha_lang_prompt_dismissed';
    const SESSION_GEO = 'kotha_geo_lang_v1';

    // Complete Google Translate supported language directory (133 languages)
    const LANGUAGES = [
        { c: 'en', n: 'English', nat: 'English' },
        { c: 'es', n: 'Spanish', nat: 'Español' },
        { c: 'hi', n: 'Hindi', nat: 'हिन्दी' },
        { c: 'ar', n: 'Arabic', nat: 'العربية' },
        { c: 'fr', n: 'French', nat: 'Français' },
        { c: 'pt', n: 'Portuguese', nat: 'Português' },
        { c: 'ur', n: 'Urdu', nat: 'اردو' },
        { c: 'fa', n: 'Persian / Dari', nat: 'فارسی' },
        { c: 'ps', n: 'Pashto', nat: 'پښتو' },
        { c: 'ca', n: 'Catalan', nat: 'Català' },
        { c: 'bn', n: 'Bengali', nat: 'বাংলা' },
        { c: 'id', n: 'Indonesian', nat: 'Bahasa Indonesia' },
        { c: 'de', n: 'German', nat: 'Deutsch' },
        { c: 'ru', n: 'Russian', nat: 'Русский' },
        { c: 'ja', n: 'Japanese', nat: '日本語' },
        { c: 'ko', n: 'Korean', nat: '한국어' },
        { c: 'zh-CN', n: 'Chinese (Simplified)', nat: '简体中文' },
        { c: 'zh-TW', n: 'Chinese (Traditional)', nat: '繁體中文' },
        { c: 'tr', n: 'Turkish', nat: 'Türkçe' },
        { c: 'it', n: 'Italian', nat: 'Italiano' },
        { c: 'vi', n: 'Vietnamese', nat: 'Tiếng Việt' },
        { c: 'th', n: 'Thai', nat: 'ไทย' },
        { c: 'ta', n: 'Tamil', nat: 'தமிழ்' },
        { c: 'te', n: 'Telugu', nat: 'తెలుగు' },
        { c: 'mr', n: 'Marathi', nat: 'मराठी' },
        { c: 'gu', n: 'Gujarati', nat: 'ગુજરાતી' },
        { c: 'pa', n: 'Punjabi', nat: 'ਪੰਜਾਬੀ' },
        { c: 'kn', n: 'Kannada', nat: 'ಕನ್ನಡ' },
        { c: 'ml', n: 'Malayalam', nat: 'മലയാളം' },
        { c: 'ne', n: 'Nepali', nat: 'नेपाली' },
        { c: 'si', n: 'Sinhala', nat: 'සිංහල' },
        { c: 'af', n: 'Afrikaans', nat: 'Afrikaans' },
        { c: 'sq', n: 'Albanian', nat: 'Shqip' },
        { c: 'am', n: 'Amharic', nat: 'አማርኛ' },
        { c: 'hy', n: 'Armenian', nat: 'Հայերեն' },
        { c: 'as', n: 'Assamese', nat: 'অসমীয়া' },
        { c: 'ay', n: 'Aymara', nat: 'Aymar aru' },
        { c: 'az', n: 'Azerbaijani', nat: 'Azərbaycan' },
        { c: 'bm', n: 'Bambara', nat: 'Bamanankan' },
        { c: 'eu', n: 'Basque', nat: 'Euskara' },
        { c: 'be', n: 'Belarusian', nat: 'Беларуская' },
        { c: 'bho', n: 'Bhojpuri', nat: 'भोजपुरी' },
        { c: 'bs', n: 'Bosnian', nat: 'Bosanski' },
        { c: 'bg', n: 'Bulgarian', nat: 'Български' },
        { c: 'ceb', n: 'Cebuano', nat: 'Cebuano' },
        { c: 'ny', n: 'Chichewa', nat: 'Chichewa' },
        { c: 'co', n: 'Corsican', nat: 'Corsu' },
        { c: 'hr', n: 'Croatian', nat: 'Hrvatski' },
        { c: 'cs', n: 'Czech', nat: 'Čeština' },
        { c: 'da', n: 'Danish', nat: 'Dansk' },
        { c: 'dv', n: 'Dhivehi', nat: 'ދިވެހި' },
        { c: 'doi', n: 'Dogri', nat: 'डोगरी' },
        { c: 'nl', n: 'Dutch', nat: 'Nederlands' },
        { c: 'eo', n: 'Esperanto', nat: 'Esperanto' },
        { c: 'et', n: 'Estonian', nat: 'Eesti' },
        { c: 'ee', n: 'Ewe', nat: 'Eʋegbe' },
        { c: 'tl', n: 'Filipino', nat: 'Tagalog' },
        { c: 'fi', n: 'Finnish', nat: 'Suomi' },
        { c: 'fy', n: 'Frisian', nat: 'Frysk' },
        { c: 'gl', n: 'Galician', nat: 'Galego' },
        { c: 'ka', n: 'Georgian', nat: 'ქართული' },
        { c: 'el', n: 'Greek', nat: 'Ελληνικά' },
        { c: 'gn', n: 'Guarani', nat: "Avañe'ẽ" },
        { c: 'ht', n: 'Haitian Creole', nat: 'Kreyòl ayisyen' },
        { c: 'ha', n: 'Hausa', nat: 'Hausa' },
        { c: 'haw', n: 'Hawaiian', nat: 'ʻŌlelo Hawaiʻi' },
        { c: 'iw', n: 'Hebrew', nat: 'עברית' },
        { c: 'hmn', n: 'Hmong', nat: 'Hmoob' },
        { c: 'hu', n: 'Hungarian', nat: 'Magyar' },
        { c: 'is', n: 'Icelandic', nat: 'Íslenska' },
        { c: 'ig', n: 'Igbo', nat: 'Igbo' },
        { c: 'ilo', n: 'Ilocano', nat: 'Ilokano' },
        { c: 'ga', n: 'Irish', nat: 'Gaeilge' },
        { c: 'jw', n: 'Javanese', nat: 'Basa Jawa' },
        { c: 'kk', n: 'Kazakh', nat: 'Қазақша' },
        { c: 'km', n: 'Khmer', nat: 'ខ្មែរ' },
        { c: 'rw', n: 'Kinyarwanda', nat: 'Ikinyarwanda' },
        { c: 'gom', n: 'Konkani', nat: 'कोंकणी' },
        { c: 'kri', n: 'Krio', nat: 'Krio' },
        { c: 'ku', n: 'Kurdish (Kurmanji)', nat: 'Kurdî' },
        { c: 'ckb', n: 'Kurdish (Sorani)', nat: 'کوردی' },
        { c: 'ky', n: 'Kyrgyz', nat: 'Кыргызча' },
        { c: 'lo', n: 'Lao', nat: 'ລາວ' },
        { c: 'la', n: 'Latin', nat: 'Latina' },
        { c: 'lv', n: 'Latvian', nat: 'Latviešu' },
        { c: 'ln', n: 'Lingala', nat: 'Lingála' },
        { c: 'lt', n: 'Lithuanian', nat: 'Lietuvių' },
        { c: 'lg', n: 'Luganda', nat: 'Luganda' },
        { c: 'lb', n: 'Luxembourgish', nat: 'Lëtzebuergesch' },
        { c: 'mk', n: 'Macedonian', nat: 'Македонски' },
        { c: 'mai', n: 'Maithili', nat: 'मैथिली' },
        { c: 'mg', n: 'Malagasy', nat: 'Malagasy' },
        { c: 'ms', n: 'Malay', nat: 'Bahasa Melayu' },
        { c: 'mt', n: 'Maltese', nat: 'Malti' },
        { c: 'mi', n: 'Maori', nat: 'Māori' },
        { c: 'mni-Mtei', n: 'Meiteilon (Manipuri)', nat: 'মৈতৈলোন্' },
        { c: 'lus', n: 'Mizo', nat: 'Mizo ṭawng' },
        { c: 'mn', n: 'Mongolian', nat: 'Монгол' },
        { c: 'my', n: 'Myanmar (Burmese)', nat: 'မြန်မာ' },
        { c: 'no', n: 'Norwegian', nat: 'Norsk' },
        { c: 'or', n: 'Odia (Oriya)', nat: 'ଓଡ଼ିଆ' },
        { c: 'om', n: 'Oromo', nat: 'Oromoo' },
        { c: 'pl', n: 'Polish', nat: 'Polski' },
        { c: 'qu', n: 'Quechua', nat: 'Runasimi' },
        { c: 'ro', n: 'Romanian', nat: 'Română' },
        { c: 'sm', n: 'Samoan', nat: 'Gagana Samoa' },
        { c: 'sa', n: 'Sanskrit', nat: 'संस्कृतम्' },
        { c: 'gd', n: 'Scots Gaelic', nat: 'Gàidhlig' },
        { c: 'nso', n: 'Sepedi', nat: 'Sepedi' },
        { c: 'sr', n: 'Serbian', nat: 'Српски' },
        { c: 'st', n: 'Sesotho', nat: 'Sesotho' },
        { c: 'sn', n: 'Shona', nat: 'ChiShona' },
        { c: 'sd', n: 'Sindhi', nat: 'سنڌي' },
        { c: 'sk', n: 'Slovak', nat: 'Slovenčina' },
        { c: 'sl', n: 'Slovenian', nat: 'Slovenščina' },
        { c: 'so', n: 'Somali', nat: 'Soomaali' },
        { c: 'su', n: 'Sundanese', nat: 'Basa Sunda' },
        { c: 'sw', n: 'Swahili', nat: 'Kiswahili' },
        { c: 'sv', n: 'Swedish', nat: 'Svenska' },
        { c: 'tg', n: 'Tajik', nat: 'Тоҷикӣ' },
        { c: 'tt', n: 'Tatar', nat: 'Татар' },
        { c: 'ti', n: 'Tigrinya', nat: 'ትግርኛ' },
        { c: 'ts', n: 'Tsonga', nat: 'Xitsonga' },
        { c: 'tk', n: 'Turkmen', nat: 'Türkmençe' },
        { c: 'ak', n: 'Twi', nat: 'Twi' },
        { c: 'uk', n: 'Ukrainian', nat: 'Українська' },
        { c: 'ug', n: 'Uyghur', nat: 'ئۇيغۇرچە' },
        { c: 'uz', n: 'Uzbek', nat: 'Oʻzbek' },
        { c: 'cy', n: 'Welsh', nat: 'Cymraeg' },
        { c: 'xh', n: 'Xhosa', nat: 'isiXhosa' },
        { c: 'yi', n: 'Yiddish', nat: 'ייִדיש' },
        { c: 'yo', n: 'Yoruba', nat: 'Yorùbá' },
        { c: 'zu', n: 'Zulu', nat: 'isiZulu' }
    ];

    function findLangMeta(code) {
        if (!code) return null;
        const low = String(code).toLowerCase();
        return LANGUAGES.find(l => l.c.toLowerCase() === low)
            || LANGUAGES.find(l => l.c.toLowerCase() === low.split('-')[0])
            || null;
    }

    function getCookieGoogTrans() {
        const m = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
        if (!m) return null;
        const parts = decodeURIComponent(m[1]).split('/');
        const target = parts[parts.length - 1];
        return target && target !== 'en' ? target : null;
    }

    function setGoogTransCookie(code) {
        const host = location.hostname;
        const val = code && code !== 'en' ? `/en/${code}` : '';
        if (val) {
            document.cookie = `googtrans=${val}; path=/; SameSite=Lax`;
            if (host && host !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
                const rootDomain = host.split('.').slice(-2).join('.');
                document.cookie = `googtrans=${val}; path=/; domain=.${rootDomain}; SameSite=Lax`;
            }
        } else {
            document.cookie = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
            if (host && host !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
                const rootDomain = host.split('.').slice(-2).join('.');
                document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.${rootDomain}`;
            }
        }
    }

    function getActiveLang() {
        return localStorage.getItem(STORAGE_LANG) || getCookieGoogTrans() || 'en';
    }

    function injectStyles() {
        if (document.getElementById('kotha-translator-css')) return;
        const style = document.createElement('style');
        style.id = 'kotha-translator-css';
        style.textContent = `
            /* Hide Google Translate default banner/popups/spinners cleanly */
            body { top: 0 !important; position: static !important; }
            .goog-te-banner-frame.skiptranslate,
            iframe.goog-te-banner-frame,
            iframe.VIpgJd-ZVi9od-ORHb-OEVmcd,
            .VIpgJd-ZVi9od-ORHb-OEVmcd,
            .VIpgJd-ZVi9od-aZ2wEe-OiiCO,
            .goog-te-spinner-pos,
            body > .skiptranslate,
            #goog-gt-tt,
            #goog-gt-vt,
            .goog-te-balloon-frame,
            .goog-tooltip,
            .goog-tooltip:hover { display: none !important; visibility: hidden !important; height: 0 !important; opacity: 0 !important; pointer-events: none !important; }
            .goog-text-highlight { background: transparent !important; box-shadow: none !important; }
            #google_translate_element_hidden { position: fixed; left: -9999px; top: -9999px; width: 1px; height: 1px; overflow: hidden; opacity: 0; pointer-events: none; }

            /* Clean Globe Trigger Buttons */
            #kotha-nav-lang-btn {
                display: inline-flex; align-items: center; gap: 5px;
                min-height: 40px; min-width: 40px; padding: 0 10px; border-radius: 999px;
                border: 1px solid var(--line, var(--border, rgba(148,163,184,0.32)));
                background: transparent; color: var(--ink, var(--text-primary, inherit));
                font-size: 12px; font-weight: 600; cursor: pointer;
                transition: background 0.15s ease, border-color 0.15s ease;
                white-space: nowrap; flex-shrink: 0;
            }
            html.dark #kotha-nav-lang-btn {
                color: var(--ink, var(--text-primary, #f1f5f9));
                border-color: var(--line, var(--border, rgba(255,255,255,0.18)));
            }
            #kotha-nav-lang-btn:hover { background: var(--tint, var(--bg-soft, rgba(148,163,184,0.12))); }
            #kotha-nav-lang-btn.kotha-auth-lang {
                height: 36px !important; width: auto !important; padding: 0 10px !important;
                border-radius: 10px !important; background: var(--surface, #ffffff);
                border: 1px solid var(--line, #cbd5e1); color: var(--ink, #334155); font-size: 11.5px;
            }
            #kotha-nav-lang-btn.kotha-auth-lang:hover { background: var(--tint, #f8fafc); border-color: var(--brand-accent, #a13e27); }
            @media (max-width: 768px) {
                #kotha-nav-lang-btn { min-height: 40px; padding: 0 9px; font-size: 11px; gap: 3px; }
            }
            @media (max-width: 520px) {
                #kotha-nav-lang-btn:not(.kotha-auth-lang) { width: 40px; height: 40px; padding: 0; justify-content: center; }
                #kotha-nav-lang-btn:not(.kotha-auth-lang) #kotha-nav-lang-code { display: none; }
            }

            #kotha-floating-lang-fab {
                position: fixed; left: 16px; bottom: 16px; z-index: 9980;
                display: inline-flex; align-items: center; gap: 6px;
                height: 36px; padding: 0 12px; border-radius: 10px;
                background: #ffffff; color: #0f172a; border: 1px solid #e2e8f0;
                box-shadow: 0 6px 20px rgba(0,0,0,0.12);
                font-family: 'Inter', system-ui, sans-serif; font-size: 12.5px; font-weight: 600;
                cursor: pointer; transition: transform 0.15s ease;
            }
            html.dark #kotha-floating-lang-fab {
                background: #18181b; color: #f8fafc; border-color: rgba(255,255,255,0.14);
                box-shadow: 0 6px 24px rgba(0,0,0,0.45);
            }
            #kotha-floating-lang-fab:hover { transform: translateY(-1px); }

            /* IP Suggestion Toast */
            #kotha-lang-suggest {
                position: fixed; right: 16px; bottom: 18px; z-index: 9995;
                max-width: 340px; width: calc(100vw - 32px);
                background: #ffffff; color: #0f172a;
                border: 1px solid #e2e8f0; border-radius: 14px;
                padding: 13px 14px; box-shadow: 0 14px 36px rgba(15,23,42,0.16);
                font-family: 'Inter', system-ui, sans-serif;
                display: flex; flex-direction: column; gap: 9px;
                animation: kothaFadeSlide 0.25s ease;
            }
            html.dark #kotha-lang-suggest {
                background: #161822; color: #f8fafc;
                border-color: rgba(255,255,255,0.14);
                box-shadow: 0 14px 40px rgba(0,0,0,0.55);
            }
            #kotha-lang-suggest.in-app-top { bottom: auto; top: 68px; right: 14px; }
            @media (max-width: 768px) {
                #kotha-lang-suggest:not(.in-app-top) { bottom: 68px; right: 12px; left: 12px; width: auto; max-width: none; }
            }
            @keyframes kothaFadeSlide { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }

            /* Searchable 130+ Language Modal */
            #kotha-lang-modal-bg {
                position: fixed; inset: 0; z-index: 10050;
                background: rgba(2,6,23,0.55); backdrop-filter: blur(4px);
                display: none; align-items: center; justify-content: center; padding: 16px;
            }
            #kotha-lang-modal-bg.open { display: flex; }
            #kotha-lang-modal {
                width: 100%; max-width: 440px; max-height: 82vh;
                background: #ffffff; color: #0f172a;
                border: 1px solid #e2e8f0; border-radius: 16px;
                display: flex; flex-direction: column; overflow: hidden;
                box-shadow: 0 24px 60px rgba(0,0,0,0.28);
                font-family: 'Inter', system-ui, sans-serif;
            }
            html.dark #kotha-lang-modal {
                background: #13151f; color: #f8fafc; border-color: rgba(255,255,255,0.12);
            }
            #kotha-lang-search {
                width: 100%; padding: 9px 12px; border-radius: 10px;
                border: 1px solid #cbd5e1; background: #f8fafc; color: #0f172a;
                font-size: 16px; outline: none;
            }
            html.dark #kotha-lang-search {
                background: #1e2230; color: #f8fafc; border-color: rgba(255,255,255,0.14);
            }
            #kotha-lang-list {
                flex: 1; overflow-y: auto; padding: 8px 12px 14px;
                display: grid; grid-template-columns: 1fr 1fr; gap: 6px;
            }
            @media (max-width: 460px) { #kotha-lang-list { grid-template-columns: 1fr; } }
            .kotha-lang-opt {
                text-align: left; padding: 8px 10px; border-radius: 9px;
                border: 1px solid transparent; background: transparent;
                color: inherit; cursor: pointer; display: flex;
                flex-direction: column; gap: 1px; font-size: 13px;
                transition: background 0.12s, border-color 0.12s;
            }
            .kotha-lang-opt:hover { background: var(--tint, rgba(161,62,39,0.08)); border-color: var(--brand-border, rgba(161,62,39,0.28)); }
            .kotha-lang-opt.active { background: var(--tint, rgba(161,62,39,0.14)); border-color: var(--brand-accent, #a13e27); font-weight: 600; }
            .kotha-lang-opt small { font-size: 11px; opacity: 0.65; }
        `;
        document.head.appendChild(style);
    }

    function protectBrandAndDynamicNames() {
        const selectors = [
            '.brand span',
            '[data-notranslate]',
            '#chat-header-name',
            '#header-identity-name',
            '#sidebar-user-display-name',
            '#my-email-display',
            '.home-price-num'
        ];
        document.querySelectorAll(selectors.join(',')).forEach((el) => {
            el.classList.add('notranslate');
            el.setAttribute('translate', 'no');
        });
    }

    let gtScriptLoaded = false;
    let pendingTargetLang = null;

    function applyGoogleCombo(code, attemptsLeft) {
        const combo = document.querySelector('select.goog-te-combo');
        if (combo) {
            if (combo.value !== code) {
                combo.value = code;
                combo.dispatchEvent(new Event('change', { bubbles: true }));
            }
            return;
        }
        if (attemptsLeft > 0) {
            setTimeout(() => applyGoogleCombo(code, attemptsLeft - 1), 150);
        }
    }

    window.__kothaGTranslateInit = function () {
        if (!window.google || !window.google.translate) return;
        new window.google.translate.TranslateElement({
            pageLanguage: 'en',
            autoDisplay: false,
            layout: window.google.translate.TranslateElement.InlineLayout.SIMPLE
        }, 'google_translate_element_hidden');
        if (pendingTargetLang && pendingTargetLang !== 'en') {
            applyGoogleCombo(pendingTargetLang, 45);
        }
    };

    function ensureGoogleScriptLoaded(targetCode) {
        pendingTargetLang = targetCode;
        if (!document.getElementById('google_translate_element_hidden')) {
            const holder = document.createElement('div');
            holder.id = 'google_translate_element_hidden';
            document.body.appendChild(holder);
        }
        if (gtScriptLoaded) {
            applyGoogleCombo(targetCode, 30);
            return;
        }
        gtScriptLoaded = true;
        const s = document.createElement('script');
        s.src = 'https://translate.google.com/translate_a/element.js?cb=__kothaGTranslateInit';
        s.async = true;
        document.head.appendChild(s);
    }

    function updateTriggerLabels() {
        const active = getActiveLang();
        const badge = active === 'en' ? 'EN' : active.split('-')[0].toUpperCase();
        const navLabel = document.getElementById('kotha-nav-lang-code');
        if (navLabel) navLabel.textContent = badge;
        const fabLabel = document.getElementById('kotha-fab-lang-code');
        if (fabLabel) fabLabel.textContent = active === 'en' ? 'Language' : (findLangMeta(active)?.nat || badge);
    }

    function syncLanguageToServer(code) {
        try { sessionStorage.removeItem(SESSION_GEO); } catch { }
        try {
            fetch('/api/geo-lang/preference', {
                method: 'POST',
                credentials: 'same-origin',
                keepalive: true,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ lang: code || 'en' })
            }).catch(() => { });
        } catch { }
    }

    window.kothaSetLanguage = function (code) {
        const clean = code || 'en';
        const promptEl = document.getElementById('kotha-lang-suggest');
        if (promptEl) promptEl.remove();

        syncLanguageToServer(clean);

        if (clean === 'en') {
            localStorage.removeItem(STORAGE_LANG);
            localStorage.setItem(STORAGE_DISMISS, '1');
            setGoogTransCookie('en');
            updateTriggerLabels();
            closeModal();
            const combo = document.querySelector('select.goog-te-combo');
            if (combo || document.documentElement.classList.contains('translated-ltr') || document.documentElement.classList.contains('translated-rtl')) {
                window.location.reload();
            }
            return;
        }

        localStorage.setItem(STORAGE_LANG, clean);
        setGoogTransCookie(clean);
        updateTriggerLabels();
        closeModal();
        protectBrandAndDynamicNames();
        ensureGoogleScriptLoaded(clean);
    };

    function globeSvg(size) {
        return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`;
    }

    let modalSuggestedLang = null;

    function renderLanguageList(filterText) {
        const listEl = document.getElementById('kotha-lang-list');
        if (!listEl) return;
        const q = (filterText || '').trim().toLowerCase();
        const active = getActiveLang();

        let items = LANGUAGES.filter(l =>
            !q || l.n.toLowerCase().includes(q) || l.nat.toLowerCase().includes(q) || l.c.toLowerCase().includes(q)
        );

        // Pin English + IP suggested language near top when not searching
        if (!q && modalSuggestedLang) {
            const sugMeta = findLangMeta(modalSuggestedLang.code);
            if (sugMeta && sugMeta.c !== 'en') {
                items = [LANGUAGES[0], sugMeta, ...items.filter(i => i.c !== 'en' && i.c !== sugMeta.c)];
            }
        }

        listEl.innerHTML = '';
        items.forEach((l) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'kotha-lang-opt' + (l.c.toLowerCase() === active.toLowerCase() ? ' active' : '');
            btn.innerHTML = `<span>${l.nat}</span><small>${l.n} (${l.c})</small>`;
            btn.addEventListener('click', () => window.kothaSetLanguage(l.c));
            listEl.appendChild(btn);
        });
    }

    function openModal() {
        let bg = document.getElementById('kotha-lang-modal-bg');
        if (!bg) {
            bg = document.createElement('div');
            bg.id = 'kotha-lang-modal-bg';
            bg.className = 'notranslate';
            bg.setAttribute('translate', 'no');
            bg.innerHTML = `
                <div id="kotha-lang-modal" role="dialog" aria-label="Choose Language">
                    <div style="padding:14px 16px;border-bottom:1px solid rgba(148,163,184,0.2);display:flex;align-items:center;justify-content:space-between;gap:10px;">
                        <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;">
                            ${globeSvg(17)}
                            <span>Choose Language (130+)</span>
                        </div>
                        <button type="button" id="kotha-lang-close" aria-label="Close" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer;padding:4px 8px;">&times;</button>
                    </div>
                    <div style="padding:10px 14px 6px;">
                        <input id="kotha-lang-search" type="search" placeholder="Search any language (Español, हिन्दी, العربية, فارسی, اردو...)" autocomplete="off">
                    </div>
                    <div id="kotha-lang-list"></div>
                </div>
            `;
            document.body.appendChild(bg);
            bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(); });
            document.getElementById('kotha-lang-close').addEventListener('click', closeModal);
            document.getElementById('kotha-lang-search').addEventListener('input', (e) => renderLanguageList(e.target.value));
        }
        renderLanguageList('');
        bg.classList.add('open');
        setTimeout(() => document.getElementById('kotha-lang-search')?.focus(), 50);
    }

    function closeModal() {
        const bg = document.getElementById('kotha-lang-modal-bg');
        if (bg) bg.classList.remove('open');
    }

    window.kothaOpenLangModal = openModal;

    function mountTriggers() {
        const active = getActiveLang();
        const badge = active === 'en' ? 'EN' : active.split('-')[0].toUpperCase();

        // 1. Landing Page Navbar (.nav-right or #nav-right)
        const navRight = document.querySelector('.nav-right, #nav-right');
        const themeBtn = document.getElementById('theme-toggle');
        if (navRight && !document.getElementById('kotha-nav-lang-btn')) {
            const btn = document.createElement('button');
            btn.id = 'kotha-nav-lang-btn';
            btn.type = 'button';
            btn.className = 'notranslate';
            btn.setAttribute('translate', 'no');
            btn.title = 'Translate website (130+ languages)';
            btn.innerHTML = `${globeSvg(14)}<span id="kotha-nav-lang-code">${badge}</span>`;
            btn.addEventListener('click', openModal);
            if (themeBtn && themeBtn.parentElement === navRight) {
                navRight.insertBefore(btn, themeBtn);
            } else {
                navRight.prepend(btn);
            }
            return;
        }

        // 2. Web App (/app) Sidebar + Mobile Chat Header
        const sidebarDmBtn = document.getElementById('sidebar-dark-mode-btn');
        const chatDmBtn = document.getElementById('dark-mode-btn');
        if (sidebarDmBtn || chatDmBtn) {
            if (sidebarDmBtn && !document.getElementById('app-sidebar-lang-btn')) {
                const sBtn = document.createElement('button');
                sBtn.id = 'app-sidebar-lang-btn';
                sBtn.type = 'button';
                sBtn.className = 'notranslate w-7 h-7 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700/60 flex items-center justify-center text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition cursor-pointer';
                sBtn.setAttribute('translate', 'no');
                sBtn.title = 'Translate App (130+ languages)';
                sBtn.innerHTML = globeSvg(14);
                sBtn.addEventListener('click', openModal);
                sidebarDmBtn.parentElement.insertBefore(sBtn, sidebarDmBtn);
            }
            if (chatDmBtn && !document.getElementById('app-header-lang-btn')) {
                const hBtn = document.createElement('button');
                hBtn.id = 'app-header-lang-btn';
                hBtn.type = 'button';
                hBtn.className = 'notranslate md:hidden w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 flex items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-all active:scale-90 shrink-0 shadow-sm border border-gray-200/60 dark:border-gray-700/50 cursor-pointer';
                hBtn.setAttribute('translate', 'no');
                hBtn.title = 'Translate App (130+ languages)';
                hBtn.innerHTML = globeSvg(14);
                hBtn.addEventListener('click', openModal);
                chatDmBtn.parentElement.insertBefore(hBtn, chatDmBtn);
            }
            return;
        }

        // 3. Blog Hub, Flagship Articles & Free Tool Pages (mount cleanly beside theme toggle)
        const pageThemeBtn = document.getElementById('tool-theme-btn') || document.getElementById('theme-toggle');
        if (pageThemeBtn && pageThemeBtn.parentElement && !document.getElementById('kotha-nav-lang-btn')) {
            const btn = document.createElement('button');
            btn.id = 'kotha-nav-lang-btn';
            btn.type = 'button';
            btn.className = 'notranslate';
            btn.setAttribute('translate', 'no');
            btn.title = 'Translate website (130+ languages)';
            btn.innerHTML = `${globeSvg(14)}<span id="kotha-nav-lang-code">${badge}</span>`;
            btn.addEventListener('click', openModal);
            pageThemeBtn.parentElement.insertBefore(btn, pageThemeBtn);
            return;
        }

        // 4. Auth Pages (/login, /forgot, /reset): mount in top bar so FAB never overlaps form CTAs
        const loginSlot = document.getElementById('login-lang-slot') || document.querySelector('.auth-wrapper > div > div:first-child');
        if (loginSlot && !document.getElementById('kotha-nav-lang-btn')) {
            const btn = document.createElement('button');
            btn.id = 'kotha-nav-lang-btn';
            btn.type = 'button';
            btn.className = 'notranslate kotha-auth-lang';
            btn.setAttribute('translate', 'no');
            btn.title = 'Translate page (130+ languages)';
            btn.innerHTML = `${globeSvg(14)}<span id="kotha-nav-lang-code">${badge}</span>`;
            btn.addEventListener('click', openModal);
            loginSlot.appendChild(btn);
            return;
        }

        // 5. Fallback Pages without header slots: Clean Floating Globe Pill
        if (!document.getElementById('kotha-floating-lang-fab')) {
            const fab = document.createElement('button');
            fab.id = 'kotha-floating-lang-fab';
            fab.type = 'button';
            fab.className = 'notranslate';
            fab.setAttribute('translate', 'no');
            fab.title = 'Translate page (130+ languages)';
            fab.innerHTML = `${globeSvg(14)}<span id="kotha-fab-lang-code">${active === 'en' ? 'Language' : (findLangMeta(active)?.nat || badge)}</span>`;
            fab.addEventListener('click', openModal);
            document.body.appendChild(fab);
        }
    }

    function showGeoSuggestion(geoData) {
        if (localStorage.getItem(STORAGE_LANG) || getCookieGoogTrans() || localStorage.getItem(STORAGE_DISMISS)) return;

        let lang = geoData && geoData.suggest && geoData.lang ? geoData.lang : null;
        // Fallback to browser language if server couldn't infer country (e.g., localhost/VPN)
        if (!lang) {
            const navLang = (navigator.language || '').trim();
            const shortCode = navLang.split('-')[0].toLowerCase();
            if (shortCode && shortCode !== 'en') {
                const meta = findLangMeta(navLang);
                if (meta) lang = { code: meta.c, name: meta.n, native: meta.nat };
            }
        }
        if (!lang || lang.code === 'en') return;

        modalSuggestedLang = lang;
        if (document.getElementById('kotha-lang-suggest')) return;

        const isInsideApp = Boolean(document.getElementById('bottom-ai-bar'));
        const toast = document.createElement('div');
        toast.id = 'kotha-lang-suggest';
        toast.className = 'notranslate' + (isInsideApp ? ' in-app-top' : '');
        toast.setAttribute('translate', 'no');

        const regionPrefix = geoData?.countryName ? `${geoData.countryName} · ` : '';
        toast.innerHTML = `
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
                <div style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;line-height:1.35;">
                    <span style="display:inline-flex;color:var(--brand-accent,#a13e27);flex-shrink:0;">${globeSvg(16)}</span>
                    <span>${regionPrefix}View in <b>${lang.native}</b>?</span>
                </div>
                <button type="button" id="kotha-suggest-dismiss" aria-label="Keep English" style="background:none;border:none;color:inherit;opacity:0.6;font-size:16px;line-height:1;cursor:pointer;padding:2px 4px;">&times;</button>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <button type="button" id="kotha-suggest-accept" style="flex:1;min-width:130px;padding:7px 12px;border-radius:9px;border:none;background:var(--action,#a13e27);color:var(--action-text,#ffffff);font-size:12.5px;font-weight:600;cursor:pointer;">Translate to ${lang.native}</button>
                <button type="button" id="kotha-suggest-other" style="padding:7px 11px;border-radius:9px;border:1px solid rgba(148,163,184,0.35);background:transparent;color:inherit;font-size:12px;font-weight:600;cursor:pointer;">130+ Languages</button>
            </div>
        `;
        document.body.appendChild(toast);

        document.getElementById('kotha-suggest-accept').addEventListener('click', () => {
            window.kothaSetLanguage(lang.code);
        });
        document.getElementById('kotha-suggest-other').addEventListener('click', () => {
            toast.remove();
            openModal();
        });
        document.getElementById('kotha-suggest-dismiss').addEventListener('click', () => {
            localStorage.setItem(STORAGE_DISMISS, '1');
            toast.remove();
        });
    }

    async function checkGeoAndRestore() {
        try {
            let data = null;
            const cached = sessionStorage.getItem(SESSION_GEO);
            if (cached) {
                data = JSON.parse(cached);
            } else {
                const res = await fetch('/api/geo-lang', { credentials: 'same-origin' });
                if (res.ok) {
                    data = await res.json();
                    sessionStorage.setItem(SESSION_GEO, JSON.stringify(data));
                }
            }
            if (data && data.savedLang && data.savedLang !== 'en') {
                localStorage.setItem(STORAGE_LANG, data.savedLang);
                setGoogTransCookie(data.savedLang);
                updateTriggerLabels();
                protectBrandAndDynamicNames();
                ensureGoogleScriptLoaded(data.savedLang);
                return;
            }
            if (data && data.savedLang === 'en') {
                return;
            }
            if (!localStorage.getItem(STORAGE_DISMISS)) {
                showGeoSuggestion(data);
            }
        } catch {
            if (!localStorage.getItem(STORAGE_DISMISS)) showGeoSuggestion(null);
        }
    }

    function init() {
        injectStyles();
        protectBrandAndDynamicNames();
        mountTriggers();

        const active = getActiveLang();
        if (active && active !== 'en') {
            setGoogTransCookie(active);
            ensureGoogleScriptLoaded(active);
        } else {
            checkGeoAndRestore();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
