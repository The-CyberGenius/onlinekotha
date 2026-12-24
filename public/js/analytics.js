(function() {
    // Analytics Constants
    const VISITOR_COOKIE_NAME = 'kotha_visitor_id';
    const SESSION_STORAGE_KEY = 'kotha_session_id';

    // Helper: Generate UUID v4
    function generateUUID() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
            var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    // Helper: Get or Set Persistent Visitor ID (Cookie, 1 Year)
    function getVisitorId() {
        let match = document.cookie.match(new RegExp('(^| )' + VISITOR_COOKIE_NAME + '=([^;]+)'));
        if (match) return match[2];
        
        let id = generateUUID();
        let expires = new Date();
        expires.setFullYear(expires.getFullYear() + 1);
        document.cookie = VISITOR_COOKIE_NAME + '=' + id + ';expires=' + expires.toUTCString() + ';path=/';
        return id;
    }

    // Helper: Get or Set Session ID (Session Storage)
    function getSessionId() {
        let id = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (!id) {
            id = generateUUID();
            sessionStorage.setItem(SESSION_STORAGE_KEY, id);
        }
        return id;
    }

    // Parse UTM Parameters
    function getUTMParams() {
        const params = new URLSearchParams(window.location.search);
        const keys = ['utm_source','utm_medium','utm_campaign','utm_content'];
        const fresh = Object.fromEntries(keys.map(k => [k,(params.get(k)||'').slice(0,120)]));
        try {
            if (keys.some(k=>fresh[k])) sessionStorage.setItem('kotha_campaign',JSON.stringify(fresh));
            else {
                const saved = JSON.parse(sessionStorage.getItem('kotha_campaign')||'{}');
                return Object.fromEntries(keys.map(k=>[k,typeof saved[k]==='string'?saved[k].slice(0,120):'']));
            }
        } catch {}
        return fresh;
    }

    // Collect Device Info
    function getDeviceInfo() {
        const ua = navigator.userAgent;
        let browser = 'Unknown';
        let os = 'Unknown';
        let device = 'Desktop';

        // Very basic detection for analytics
        if (/Mobile|Android|iP(hone|od|ad)/.test(ua)) device = 'Mobile';
        else if (/Tablet/.test(ua)) device = 'Tablet';

        if (/Win/.test(ua)) os = 'Windows';
        else if (/Mac/.test(ua)) os = 'MacOS';
        else if (/Linux/.test(ua)) os = 'Linux';
        else if (/Android/.test(ua)) os = 'Android';
        else if (/iOS|iPhone|iPad/.test(ua)) os = 'iOS';

        if (/Chrome/.test(ua) && !/Edge/.test(ua)) browser = 'Chrome';
        else if (/Safari/.test(ua) && !/Chrome/.test(ua)) browser = 'Safari';
        else if (/Firefox/.test(ua)) browser = 'Firefox';
        else if (/Edge/.test(ua)) browser = 'Edge';

        return { device, browser, os, screen_res: `${window.screen.width}x${window.screen.height}` };
    }

    // Main tracking function exposed globally
    window.trackKothaEvent = async function(event_type, metadata = {}) {
        try {
            // Never track admin visits, admin impersonations, or admin pages
            if (window.location.pathname.startsWith('/admin')) return;
            if (window.__USER__ && (window.__USER__.is_admin || window.__USER__.original_admin_id || window.__USER__.is_impersonating)) return;
            if (document.cookie.includes('admin_impersonate_uid=')) return;
            if (localStorage.getItem('kotha_is_admin') === 'true') return;

            const visitor_id = getVisitorId();
            const session_id = getSessionId();
            const utm = getUTMParams();
            const device = getDeviceInfo();

            // Link user_id if logged in (never when impersonating so user analytics/activity aren't corrupted)
            if (window.__USER__ && window.__USER__.id && !window.__USER__.is_impersonating) {
                metadata.user_id = window.__USER__.id;
            }

            const payload = {
                visitor_id,
                session_id,
                event_type,
                page: window.location.pathname,
                landing_page: sessionStorage.getItem('kotha_landing_page') || window.location.pathname,
                referrer: document.referrer || '',
                ...utm,
                ...device,
                metadata
            };

            // Store landing page for the session
            if (!sessionStorage.getItem('kotha_landing_page')) {
                sessionStorage.setItem('kotha_landing_page', window.location.pathname);
            }

            // Send async
            fetch('/api/analytics/event', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                keepalive: true
            }).catch(() => { /* silent fail for analytics */ });

        } catch (e) {
            // Do not break the app if analytics fails
            console.warn('Analytics tracking error:', e);
        }
    };

    // Automatically track page view on load + active heartbeat for accurate session dwell time
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        window.trackKothaEvent('page_view');
    } else {
        window.addEventListener('DOMContentLoaded', () => {
            window.trackKothaEvent('page_view');
        });
    }

    let _hbTimer = null;
    function sendHeartbeat() {
        if (document.visibilityState === 'hidden') return;
        window.trackKothaEvent('heartbeat');
    }
    _hbTimer = setInterval(sendHeartbeat, 30000);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            try {
                if (window.location.pathname.startsWith('/admin')) return;
                if (window.__USER__ && (window.__USER__.is_admin || window.__USER__.is_impersonating)) return;
                if (document.cookie.includes('admin_impersonate_uid=')) return;
                const payload = JSON.stringify({
                    visitor_id: getVisitorId(),
                    session_id: getSessionId(),
                    event_type: 'heartbeat',
                    page: window.location.pathname,
                });
                if (navigator.sendBeacon) {
                    navigator.sendBeacon('/api/analytics/event', new Blob([payload], { type: 'application/json' }));
                }
            } catch (_) {}
        }
    });

})();
