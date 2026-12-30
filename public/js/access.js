(() => {
    const standalone = document.body.hasAttribute('data-account-page');
    const inApp = /^\/app(?:\.html)?\/?$/.test(location.pathname);
    const pricing = location.pathname.startsWith('/pricing');
    const current = new URL(location.href);
    current.searchParams.delete('auth');
    const fallback = inApp ? current.pathname + current.search : pricing ? '/pricing' : '/app';
    function destination(raw) {
        try {
            const url = new URL(raw, location.origin);
            if (url.origin === location.origin && /^\/(app|pricing|admin)(\.html)?\/?$/.test(url.pathname))
                return url.pathname + url.search;
        } catch {}
        return fallback;
    }

    let signingOut = false;
    window.kothaSignOut = async function(button) {
        if (signingOut) return;
        signingOut = true;
        button?.setAttribute('aria-busy','true');
        try {
            const res = await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'});
            if (!res.ok || !(await res.json()).ok) throw Error();
            window.location.replace('/');
        } catch {
            signingOut = false;
            button?.removeAttribute('aria-busy');
            const message = 'Sign-out could not be confirmed. Check your connection and try again.';
            if (window.kothaToast) window.kothaToast(message);
            else {
                let notice = document.getElementById('logout-notice');
                if (!notice) {
                    notice=document.createElement('p');
                    notice.id='logout-notice';
                    notice.setAttribute('role','alert');
                    document.body.append(notice);
                }
                notice.textContent=message;
                setTimeout(()=>notice.remove(),7000);
            }
        }
    };
    const box = document.createElement('dialog');
    box.id = 'auth-modal';
    box.className = 'ok-access hidden';
    box.setAttribute('aria-labelledby', 'ok-title');
    box.innerHTML = `
        <button type="button" class="quiet close" aria-label="Close">×</button>
        <div class="ok-brand"><img src="/img/logo.svg" width="36" height="30" alt="">OnlineKotha</div>
        <h2 id="ok-title"></h2>
        <div class="account-modes" role="group" aria-label="Account action">
            <button type="button" data-mode="login">Sign in</button>
            <button type="button" data-mode="signup">Create account</button>
        </div>
        <p id="ok-reason"></p>
        <a class="google" href="/api/auth/google">
            <svg width="19" height="19" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3A12 12 0 1 1 32 15l5.7-5.7A20 20 0 1 0 44 24z"/>
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8A12 12 0 0 1 32 15l5.7-5.7a20 20 0 0 0-31.4 5.4"/>
                <path fill="#4CAF50" d="M24 44a20 20 0 0 0 13.4-5.2l-6.2-5.2A12 12 0 0 1 13 28.4l-6.6 5.1A20 20 0 0 0 24 44"/>
                <path fill="#1976D2" d="M43.6 20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2A20 20 0 0 0 43.6 20"/>
            </svg>Continue with Google</a>
        <div class="divider">or use email</div>
        <form method="post">
            <label>Email address<input name="email" type="email" autocomplete="username" autocapitalize="none" maxlength="254" placeholder="you@example.com" required></label>
            <div class="verification" hidden>
                <label>Email code<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="6 digits from your inbox"></label>
                <div class="tools"><button class="quiet edit" type="button">Change email</button><button class="quiet resend" type="button">Resend code</button></div>
            </div>
            <label class="secret"><span>PIN</span><input name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" placeholder="Your PIN"></label>
            <a class="forgot" href="/forgot">Forgot PIN?</a>
            <p role="alert"></p>
            <button class="submit" type="submit"></button>
        </form>
        
        <div class="legal"><a href="/privacy" target="_blank" rel="noopener">Privacy</a> · <a href="/terms" target="_blank" rel="noopener">Terms</a></div>`;
    document.body.append(box);
    const $ = sel => box.querySelector(sel);
    const form = $('form'), {email, code, pin} = form.elements;
    let mode, next, reason, busy = false, timer, generation = 0;
    function render(step) {
        mode = step;
        const verify = step === 'verify', login = step === 'login';
        $('h2').textContent = verify ? 'Check your inbox' : login ? 'Welcome back' : 'Create your free account';
        $('#ok-reason').textContent = verify ? 'Enter the code within 10 minutes, then choose a PIN for future sign-ins.' :
            reason || (login ? 'Sign in to open your saved chats.' : 'We’ll send a code to confirm your email.');
        $('.google').hidden = $('.divider').hidden = verify;
        email.readOnly = verify;
        $('.verification').hidden = !verify;
        code.disabled = !verify;
        code.required = verify;
        $('.secret').hidden = pin.disabled = step === 'signup';
        pin.required = !pin.disabled;
        pin.autocomplete = login ? 'current-password' : 'new-password';
        pin.pattern = login ? '[0-9]{4,6}' : '[0-9]{6}';
        pin.placeholder = login ? 'Your 4–6 digit PIN' : '6 numbers';
        $('.secret span').textContent = login ? 'PIN' : 'Create a 6-digit PIN';
        $('.forgot').hidden = !login;
        $('[role=alert]').textContent = '';
        $('.submit').textContent = verify ? 'Verify & create account' : login ? 'Sign in' : 'Email me a code';
        $('.account-modes').hidden = verify;
        box.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===step)));
        code.value = pin.value = '';
        if (verify) code.focus(); 
    }
    function open(step, target, note = '') {
        if (box.open) return;
        next = destination(target);
        reason = note;
        $('.google').href = '/api/auth/google?next=' + encodeURIComponent(next);
        render(step);
        box.classList.remove('hidden');
        box.showModal();
        requestAnimationFrame(() => {
            if (box.open && document.activeElement === $('.close')) {
                (matchMedia('(pointer:coarse)').matches ? $('.google') : email).focus({preventScroll:true});
            }
        });
    }
    window.openAuthModal = (arg, target) => inApp ? open('login', target || fallback, arg) : open('signup', arg || fallback);
    window.closeAuthModal = () => box.close();
    $('.close').onclick = () => box.close();
    box.onclose = () => {
        generation++;
        clearInterval(timer); timer = null;
        box.classList.add('hidden');
        form.reset();
        lock(false);
        if (standalone) location.replace('/');
    };
    box.querySelectorAll('[data-mode]').forEach(b=>b.onclick = () => {
        if (!busy && b.dataset.mode !== mode) {
            reason = '';
            render(b.dataset.mode);
        }
    });
    $('.edit').onclick = () => { clearInterval(timer); timer = null; render('signup'); email.focus(); };
    function lock(value) {
        busy = value;
        box.querySelectorAll('button:not(.close)').forEach(b => b.disabled = value);
        email.readOnly = value || mode === 'verify';
        pin.readOnly = code.readOnly = value;
        if (timer) $('.resend').disabled = true;
        $('.google').inert=value;
    }
    async function submit(resend = false) {
        if (busy) return;
        const id = generation;
        const send = resend || mode === 'signup';
        const payload = {email: email.value.trim()};
        if (!send) payload.pin = pin.value;
        if (mode === 'verify' && !send) payload.code = code.value;
        const label = $('.submit').textContent;
        lock(true);
        $('[role=alert]').textContent = '';
        $('.submit').textContent = send ? 'Sending code…' : 'Please wait…';
        try {
            const res = await fetch('/api/auth/' + (send ? 'signup-code' : mode === 'login' ? 'login' : 'signup'), {
                method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload)
            });
            const data = await res.json().catch(() => ({}));
            if (generation !== id) return;
            if (!res.ok || !data.ok) throw new Error(data.error || (res.status === 429 ? 'Please wait before trying again.' : 'Please try again.'));
            if (send) {
                clearInterval(timer); timer = null;
                lock(false);
                render('verify');
                const end = Date.now() + 60000;
                const tick = () => {
                    const left = Math.ceil((end - Date.now()) / 1000);
                    $('.resend').disabled = left > 0 || busy;
                    $('.resend').textContent = left > 0 ? 'Resend in ' + left + 's' : 'Resend code';
                    if (left <= 0) { clearInterval(timer); timer = null; }
                };
                timer = setInterval(tick, 1000);
                tick();
                return;
            }
            window.trackKothaEvent?.(mode === 'login' ? 'login_completed' : 'signup_completed', {});
            location.replace(next);
        } catch (error) {
            if (generation !== id) return;
            lock(false);
            $('.submit').textContent = label;
            $('[role=alert]').textContent = error instanceof TypeError ? 'Check your connection and try again.' : error.message;
        }
    }
    form.onsubmit = event => { event.preventDefault(); submit(); };
    $('.resend').onclick = () => submit(true);
    document.addEventListener('click', event => {
        const link = event.target.closest('a[href^="/login"]');
        if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        window.closeMobileNav?.();
        const url = new URL(link.href);
        open(url.hash === '#signup' ? 'signup' : 'login', url.searchParams.get('next'));
    });
    if (standalone) {
        const dest = new URL(destination(current.searchParams.get('next')), location.origin);
        const plan = current.searchParams.get('checkout');
        if (['pro_monthly','pro_lifetime'].includes(plan)) dest.searchParams.set('checkout', plan);
        open(location.hash === '#signup' ? 'signup' : 'login', dest.href);
        if (current.searchParams.has('error')) $('[role=alert]').textContent = 'Sign-in didn’t finish. Try again or use email.';
    } else if (!inApp && (location.hash === '#open-auth' || current.searchParams.get('auth') === 'true')) {
        window.openAuthModal();
    }
})();
