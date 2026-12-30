(function () {
    const modal = document.getElementById('upload-modal');
    const openBtn = document.getElementById('open-upload-btn');
    const closeBtn = document.getElementById('close-upload');
    const dropZone = document.getElementById('drop-zone');
    const entry = new URLSearchParams(location.search);
    const plans = new Map([['first','Read the first day'],['busy','Read the busiest day'],['wrapped','Open Chat Wrapped']]);
    let moment = entry.get('action') === 'import' && plans.has(entry.get('moment')) ? entry.get('moment') : null;
    const plan = document.getElementById('moment-plan');
    function resetMoment() {
        moment = null;
        if (plan) plan.hidden = true;
        const label = uploadOpenChatBtn?.querySelector('span');
        if (label) label.textContent = 'Open imported chat';
    }
    if (moment && plan) {
        plan.textContent = 'After import  ·  ' + plans.get(moment);
        plan.hidden = false;
    }
    const pickZipBtn = document.getElementById('pick-zip-btn');
    const pickFolderBtn = document.getElementById('pick-folder-btn');
    const fileInputZip = document.getElementById('file-input-zip');
    const fileInputFolder = document.getElementById('file-input-folder');
    const errorEl = document.getElementById('upload-error');

    // Modern active upload & processing section elements
    const uploadInputSection = document.getElementById('upload-input-section');
    const uploadActiveSection = document.getElementById('upload-active-section');
    const uploadSuccessSection = document.getElementById('upload-success-section');
    const uploadSuccessChatName = document.getElementById('upload-success-chat-name');
    const uploadSuccessMsgCount = document.getElementById('upload-success-msg-count');
    const uploadSuccessAvatar = document.getElementById('upload-success-avatar');
    const uploadOpenChatBtn = document.getElementById('upload-open-chat-btn');
    const uploadImportMoreBtn = document.getElementById('upload-import-more-btn');
    const iconPulse = document.getElementById('upload-icon-pulse');
    const iconUploading = document.getElementById('upload-icon-uploading');
    const iconProcessing = document.getElementById('upload-icon-processing');
    const iconSuccess = document.getElementById('upload-icon-success');
    const uploadPhaseBadge = document.getElementById('upload-phase-badge');
    const uploadStatusTitle = document.getElementById('upload-status-title');
    const uploadStatusSubtitle = document.getElementById('upload-status-subtitle');
    const uploadProgressBar = document.getElementById('upload-progress-bar');
    const uploadMbCounter = document.getElementById('upload-mb-counter');
    const uploadPercentCounter = document.getElementById('upload-percent-counter');

    let pendingImportedChat = null;
    let uploading = false;

    // Legacy fallbacks
    const progressWrap = document.getElementById('upload-progress');
    const progressBar = document.getElementById('upload-bar');
    const progressPercent = document.getElementById('upload-percent');
    const progressStatus = document.getElementById('upload-status-text');

    let processingTicker = null;
    let closeTimer, lastFocus;
    function clearPaste() {
        const field = document.getElementById('paste-text');
        if (field) field.value = '';
        document.getElementById('paste-area')?.classList.add('hidden');
        document.getElementById('toggle-paste-btn')?.setAttribute('aria-expanded','false');
    }

    if (!modal || !openBtn) return;

    function clearImportUrlParams() {
        try {
            const u = new URL(window.location.href);
            let changed = false;
            if (u.searchParams.get('action') === 'import') {
                u.searchParams.delete('action');
                u.searchParams.delete('moment');
                changed = true;
            }
            if (u.searchParams.has('handoff')) {
                u.searchParams.delete('handoff');
                changed = true;
            }
            if (changed) {
                const next = u.pathname + (u.searchParams.toString() ? '?' + u.searchParams.toString() : '') + u.hash;
                window.history.replaceState(window.history.state || {}, '', next);
            }
        } catch (_) {}
    }

    function guestImportUsed() {
        const status = window.__GUEST_STATUS__ || {};
        return window.__IS_GUEST__ && (status.chatsRemaining ?? 1) <= 0;
    }

    function signInToImport(message) {
        const next = '/app?action=import' + (moment ? '&moment=' + moment : '');
        if (window.openAuthModal) window.openAuthModal(message || 'Your guest import is used. Sign in or create a free account to continue.', next);
        else location.assign('/login?next=' + encodeURIComponent(next));
    }

    function openModal() {
        if (modal && !modal.classList.contains('hidden') && !modal.classList.contains('opacity-0')) return;
        clearImportUrlParams();
        if (guestImportUsed()) {
            signInToImport();
            return;
        }
        const m = document.getElementById('upload-modal');
        if (m) {
            clearTimeout(closeTimer);
            if (!modal.contains(document.activeElement)) lastFocus = document.activeElement;
            window.trackKothaEvent?.('import_opened');
            m.classList.remove('hidden');
            m.style.setProperty('display', 'flex', 'important');
            void m.offsetHeight;
            m.classList.remove('opacity-0');
            if (!uploading) {
                resetUI();
                m.firstElementChild.scrollTop=0;
                pickZipBtn.focus({preventScroll:true});
            }
        }
    }
    window.openUploadModal = openModal;
    modal.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !uploading && !closeBtn.classList.contains('hidden')) {
            event.preventDefault();
            event.stopPropagation();
            closeModal();
        }
        if (event.key !== 'Tab') return;
        const visible = [...modal.querySelectorAll('button:not(:disabled),a[href],summary,textarea')].filter(el=>el.getClientRects().length);
        if (!visible.length) return event.preventDefault();
        const first=visible[0], last=visible[visible.length-1];
        if (event.shiftKey && event.target===first || !event.shiftKey && event.target===last) {
            event.preventDefault();
            (event.shiftKey?last:first).focus();
        }
    });

    function closeModal() {
        clearPaste();
        resetMoment();
        clearImportUrlParams();
        if (processingTicker) {
            clearInterval(processingTicker);
            processingTicker = null;
        }
        const m = document.getElementById('upload-modal');
        if (m) {
            m.classList.add('opacity-0');
            closeTimer = setTimeout(() => {
                m.classList.add('hidden');
                m.style.removeProperty('display');
                m.style.display = 'none';
                if (!chatToOpen && !document.querySelector('dialog[open]')) lastFocus?.focus?.({preventScroll:true});
            }, 200);
        }
        const chatToOpen = pendingImportedChat;
        pendingImportedChat = null;
        if (chatToOpen && typeof window.refreshChats === 'function') {
            window.refreshChats(chatToOpen);
        }
    }
    window.closeUploadModal = closeModal;

    // Global click listener for any upload trigger
    document.addEventListener('click', (e) => {
        const trigger = e.target.closest('#open-upload-btn, .kotha-cute-upload-btn, [data-action="open-upload"], .btn-open-upload');
        if (trigger) {
            e.preventDefault();
            openModal();
        }
    });

    function resetUI() {
        if (processingTicker) {
            clearInterval(processingTicker);
            processingTicker = null;
        }
        pendingImportedChat = null;
        if (fileInputZip) fileInputZip.value = '';
        if (fileInputFolder) fileInputFolder.value = '';
        if (uploadInputSection) uploadInputSection.classList.remove('hidden');
        if (uploadActiveSection) uploadActiveSection.classList.add('hidden'); 
        if (uploadSuccessSection) uploadSuccessSection.classList.add('hidden');
        if (closeBtn) closeBtn.classList.remove('hidden');
        if (errorEl) {
            errorEl.classList.add('hidden');
            errorEl.textContent = '';
        }
        uploadProgressBar?.classList.remove('awaiting-index');
        uploadProgressBar?.setAttribute('aria-valuenow','0');
        if (uploadProgressBar) uploadProgressBar.style.width = '0%';
        if (uploadPercentCounter) uploadPercentCounter.textContent = '0%';
        if (uploadMbCounter) uploadMbCounter.textContent = '0 MB / 0 MB';
        if (iconUploading) iconUploading.classList.remove('hidden');
        if (iconProcessing) iconProcessing.classList.add('hidden');
        if (iconSuccess) iconSuccess.classList.add('hidden');
        if (iconPulse) iconPulse.classList.remove('hidden');

        // Legacy compatibility
        if (progressWrap) progressWrap.classList.add('hidden');
        if (progressBar) progressBar.style.width = '0%';
        if (progressPercent) progressPercent.textContent = '0%';
        if (progressStatus) progressStatus.textContent = 'Uploading...';
    }

    function showError(msg) {
        window.trackKothaEvent?.('import_error');
        if (processingTicker) {
            clearInterval(processingTicker);
            processingTicker = null;
        }
        if (uploadInputSection) uploadInputSection.classList.remove('hidden');
        if (uploadActiveSection) uploadActiveSection.classList.add('hidden');
        if (uploadSuccessSection) uploadSuccessSection.classList.add('hidden');
        if (closeBtn) closeBtn.classList.remove('hidden');
        if (errorEl) {
            errorEl.textContent = msg;
            errorEl.tabIndex = -1;
            errorEl.classList.remove('hidden');
            errorEl.focus({preventScroll:true});
            errorEl.scrollIntoView({block:'nearest'});
        }
        if (progressWrap) progressWrap.classList.add('hidden');
    }

    let transferStarted;
    function startUploadingUI(totalSize) {
        transferStarted = performance.now();
        if (processingTicker) {
            clearInterval(processingTicker);
            processingTicker = null;
        }
        if (uploadInputSection) uploadInputSection.classList.add('hidden');
        if (uploadActiveSection) {
            uploadActiveSection.classList.remove('hidden');
            uploadActiveSection.tabIndex=-1;
            uploadActiveSection.focus({preventScroll:true});
        }
        if (uploadSuccessSection) uploadSuccessSection.classList.add('hidden');
        if (closeBtn) closeBtn.classList.add('hidden'); // Protect against accidental dismiss
        if (errorEl) errorEl.classList.add('hidden');

        if (uploadPhaseBadge) {
            uploadPhaseBadge.textContent = 'Phase 1 of 2: Uploading Chat';
            uploadPhaseBadge.className = 'inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-800/40 mb-2';
        }
        if (iconUploading) iconUploading.classList.remove('hidden');
        if (iconProcessing) iconProcessing.classList.add('hidden');
        if (iconSuccess) iconSuccess.classList.add('hidden');
        if (iconPulse) iconPulse.classList.remove('hidden');

        if (uploadStatusTitle) uploadStatusTitle.textContent = 'Uploading chat data...';
        if (uploadStatusSubtitle) uploadStatusSubtitle.textContent = 'Checking your export…';
        if (uploadProgressBar) uploadProgressBar.style.width = '0%';
        if (uploadPercentCounter) uploadPercentCounter.textContent = '0%';
        const mbTotal = (totalSize / (1024 * 1024)).toFixed(1);
        if (uploadMbCounter) uploadMbCounter.textContent = `0.0 / ${mbTotal} MB`;
    }

    function updateUploadProgress(loadedBytes, totalSize, chunkText = '') {
        const pct = Math.min(99, Math.round((loadedBytes / totalSize) * 100));
        uploadProgressBar?.setAttribute('aria-valuenow',String(pct));
        if (uploadProgressBar) uploadProgressBar.style.width = pct + '%';
        if (uploadPercentCounter) uploadPercentCounter.textContent = pct + '%';
        const mbUploaded = (loadedBytes / (1024 * 1024)).toFixed(1);
        const mbTotal = (totalSize / (1024 * 1024)).toFixed(1);
        if (uploadMbCounter) uploadMbCounter.textContent = `${mbUploaded} / ${mbTotal} MB`;
        if (uploadStatusSubtitle && chunkText) {
            const elapsed = (performance.now() - transferStarted) / 1000;
            const seconds = Math.ceil(elapsed * (totalSize - loadedBytes) / loadedBytes);
            const estimate = elapsed > 4 && loadedBytes > 0 && seconds > 1
                ? ' · About ' + (seconds >= 60 ? Math.ceil(seconds/60)+' min' : seconds+' sec') + ' left'
                : '';
            uploadStatusSubtitle.textContent = chunkText + estimate;
        }

        // Legacy compatibility
        if (progressBar) progressBar.style.width = pct + '%';
        if (progressPercent) progressPercent.textContent = pct + '%';
        if (progressStatus) progressStatus.textContent = `Uploading ${mbUploaded} / ${mbTotal} MB (${pct}%)...`;
    }

    function startProcessingUI() {
        if (uploadPhaseBadge) {
            uploadPhaseBadge.textContent = 'Phase 2 of 2: Processing & Indexing';
            uploadPhaseBadge.className = 'inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-purple-50 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 border border-purple-200/50 dark:border-purple-800/40 mb-2';
        }
        if (iconUploading) iconUploading.classList.add('hidden');
        if (iconProcessing) iconProcessing.classList.remove('hidden');
        if (iconSuccess) iconSuccess.classList.add('hidden');
        if (iconPulse) iconPulse.classList.remove('hidden');

        // The server reports completion, not intermediate percentages.
        if (uploadStatusTitle) uploadStatusTitle.textContent='Preparing your chat';
        if (uploadStatusSubtitle) uploadStatusSubtitle.textContent='Reading messages and organizing dates.';
        uploadProgressBar?.removeAttribute('aria-valuenow');
        uploadProgressBar?.classList.add('awaiting-index');
        if (uploadProgressBar) uploadProgressBar.style.width='100%';
        if (uploadPercentCounter) uploadPercentCounter.textContent='Processing';
        const started=performance.now();
        const tick=()=>{ if (uploadMbCounter) uploadMbCounter.textContent=Math.floor((performance.now()-started)/1000)+'s elapsed'; };
        tick();
        clearInterval(processingTicker);
        processingTicker=setInterval(tick,1000);

        // Legacy compatibility
        if (progressStatus) progressStatus.textContent = 'Processing chat (extracting & analyzing)...';
        if (progressBar) progressBar.style.width = '100%';
        if (progressPercent) progressPercent.textContent = '100%';
    }

    function finishProcessingUI() {
        clearPaste();
        uploadProgressBar?.classList.remove('awaiting-index');
        uploadProgressBar?.setAttribute('aria-valuenow','100');
        if (processingTicker) {
            clearInterval(processingTicker);
            processingTicker = null;
        }
        if (uploadPhaseBadge) {
            uploadPhaseBadge.textContent = 'Complete!';
            uploadPhaseBadge.className = 'inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-800/40 mb-2';
        }
        if (iconUploading) iconUploading.classList.add('hidden');
        if (iconProcessing) iconProcessing.classList.add('hidden');
        if (iconSuccess) iconSuccess.classList.remove('hidden');
        if (iconPulse) iconPulse.classList.add('hidden');

        if (uploadStatusTitle) uploadStatusTitle.textContent = 'Import complete';
        if (uploadStatusSubtitle) uploadStatusSubtitle.textContent = 'Your chat is ready to open.';
        if (uploadProgressBar) uploadProgressBar.style.width = '100%';
        if (uploadPercentCounter) uploadPercentCounter.textContent = '100%';
        if (uploadMbCounter) uploadMbCounter.textContent = 'Ready!';

        // Legacy compatibility
        if (progressStatus) progressStatus.textContent = 'Done!';
    }

    // #open-upload-btn already handled via global document delegation above
    closeBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', e => {
        if (e.target === modal) {
            if (uploadActiveSection && !uploadActiveSection.classList.contains('hidden')) {
                return;
            }
            closeModal();
        }
    });

    const modalSampleBtn = document.getElementById('modal-sample-chat-btn');
    if (modalSampleBtn) {
        modalSampleBtn.addEventListener('click', () => {
            if (moment) window.kothaQueueMoment?.(window.__SAMPLE_CHAT_DATA__?.name, moment);
            closeModal();
            if (typeof window.openSampleChat === 'function') {
                window.openSampleChat();
            }
        });
    }

    pickZipBtn.addEventListener('click', () => fileInputZip.click());
    dropZone.addEventListener('click',event=>{
        if (!event.target.closest('button,a,input,summary,label,.upload-data-notice') && !window.getSelection()?.toString()) fileInputZip.click();
    });
    pickFolderBtn.addEventListener('click', () => fileInputFolder.click());

    // Release the selection so the same file triggers change again after an error.
    for (const picker of [fileInputZip, fileInputFolder]) {
        picker.addEventListener('change', () => {
            const files = Array.from(picker.files || []);
            picker.value = '';
            if (files.length) uploadFiles(files);
        });
    }

    ['dragenter', 'dragover'].forEach(evt => {
        dropZone.addEventListener(evt, e => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.add('bg-indigo-100/80', 'border-indigo-500');
        });
    });

    ['dragleave', 'drop'].forEach(evt => {
        dropZone.addEventListener(evt, e => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.remove('bg-indigo-100/80', 'border-indigo-500');
        });
    });

    dropZone.addEventListener('drop', async e => {
        const items = e.dataTransfer.items;
        const files = [];

        if (items && items.length && items[0].webkitGetAsEntry) {
            const entries = [];
            for (let i = 0; i < items.length; i++) {
                const entry = items[i].webkitGetAsEntry();
                if (entry) entries.push(entry);
            }
            for (const entry of entries) {
                try { await walkEntry(entry, '', files); }
                catch { return showError('Some files could not be read. Choose the original ZIP or select the folder again.'); }
            }
        } else {
            for (const f of e.dataTransfer.files) files.push(f);
        }

        if (files.length) uploadFiles(files);
        else showError('Drop a WhatsApp TXT, ZIP or folder here.');
    });

    function walkEntry(entry, pathPrefix, out) {
        return new Promise((resolve,reject) => {
            if (entry.isFile) {
                entry.file(file => {
                    try {
                        const wrapped=new File([file],pathPrefix+file.name,{type:file.type});
                        Object.defineProperty(wrapped,'webkitRelativePath',{value:pathPrefix+file.name});
                        out.push(wrapped);
                        resolve();
                    } catch (err) { reject(err); }
                },reject);
            } else if (entry.isDirectory) {
                const reader=entry.createReader();
                const readNext=()=>reader.readEntries(async batch=>{
                    try {
                        if (!batch.length) return resolve();
                        for (const child of batch) await walkEntry(child,pathPrefix+entry.name+'/',out);
                        readNext();
                    } catch (err) { reject(err); }
                },reject);
                readNext();
            } else reject(new Error('Unreadable item'));
        });
    }

    // ── Paste chat text ──────────────────────────────────────
    const togglePasteBtn = document.getElementById('toggle-paste-btn');
    const pasteArea      = document.getElementById('paste-area');
    const pasteText      = document.getElementById('paste-text');
    const pasteImportBtn = document.getElementById('paste-import-btn');

    if (togglePasteBtn && pasteArea) {
        togglePasteBtn.addEventListener('click', () => {
            pasteArea.classList.toggle('hidden');
            togglePasteBtn.setAttribute('aria-expanded', String(!pasteArea.classList.contains('hidden')));
            if (!pasteArea.classList.contains('hidden')) pasteText?.focus();
        });
    }
    if (pasteImportBtn) {
        pasteImportBtn.addEventListener('click', () => {
            const text = (pasteText?.value || '').trim();
            if (!text) { showError('Paste some chat text first.'); return; }
            const file = new File([text], '_chat.txt', { type: 'text/plain' });
            uploadFiles([file]);
        });
    }

    // ── Chunked Upload Constants & Helpers ──────────────────
    const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB per chunk

    function uploadSingleChunk({ uploadId, chunkIndex, totalChunks, fileName, originalName, totalSize, chunkBlob, onProgress }) {
        return new Promise((resolve, reject) => {
            const formData = new FormData();
            formData.append('uploadId', uploadId);
            formData.append('chunkIndex', String(chunkIndex));
            formData.append('totalChunks', String(totalChunks));
            formData.append('fileName', fileName);
            formData.append('originalName', originalName);
            formData.append('totalSize', String(totalSize));
            formData.append('chunk', chunkBlob, `chunk_${chunkIndex}`);

            const xhr = new XMLHttpRequest();
            const query = `uploadId=${encodeURIComponent(uploadId)}&chunkIndex=${chunkIndex}&totalChunks=${totalChunks}`;
            xhr.open('POST', `/api/upload/chunk?${query}`);
            xhr.timeout = 120000; // 2 minutes per 5MB chunk

            if (onProgress) {
                xhr.upload.addEventListener('progress', e => {
                    if (e.lengthComputable) onProgress(e.loaded);
                });
            }

            xhr.onload = () => {
                let resp = {};
                try { resp = JSON.parse(xhr.responseText); } catch {}
                if (xhr.status >= 200 && xhr.status < 300 && resp.ok) {
                    resolve(resp);
                } else {
                    const err = new Error(resp.error || (xhr.status === 413 ? 'The server rejected this chunk. Try a smaller export.' : `Chunk upload failed (${xhr.status})`));
                    err.permanent = xhr.status === 507 || (xhr.status >= 400 && xhr.status < 500 && xhr.status !== 408);
                    if (xhr.status === 429) err.message = 'Too many uploads. Please wait and try again.';
                    if (resp.requireAuth || (xhr.status === 403 && !resp.upgrade)) err.requireAuth = true;
                    if (resp.upgrade) err.upgrade = true;
                    reject(err);
                }
            };

            xhr.onerror = () => reject(new Error('Network error during upload'));
            xhr.ontimeout = () => reject(new Error('Upload connection timed out'));
            xhr.send(formData);
        });
    }

    async function uploadChunkWithRetry(opts, maxRetries = 3) {
        let lastErr;
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
                if (navigator.onLine === false) {
                    if (uploadStatusSubtitle) uploadStatusSubtitle.textContent = 'Offline. Keep this screen open to resume when connected.';
                    await new Promise((resolve, reject) => {
                        const resume = () => { clearTimeout(timer); resolve(); };
                        const timer = setTimeout(() => {
                            window.removeEventListener('online', resume);
                            reject(Object.assign(new Error('Still offline. Reconnect and choose the file again.'), { permanent:true }));
                        }, 120000);
                        window.addEventListener('online', resume, { once:true });
                    });
                }
                return await uploadSingleChunk(opts);
            } catch (err) {
                lastErr = err;
                if (err.requireAuth || err.upgrade || err.permanent) throw err;
                console.warn(`Chunk ${opts.chunkIndex} attempt ${attempt} failed:`, err.message);
                if (attempt < maxRetries) {
                    await new Promise(r => setTimeout(r, attempt * 1200));
                }
            }
        }
        throw lastErr;
    }

    // Upload single file (ZIP or TXT) via 5MB Chunks
    async function driveRequest(path, data, retries=0) {
        const chunk = data instanceof Blob;
        for (let attempt=0;;attempt++) {
            const controller = new AbortController();
            const timeout=setTimeout(()=>controller.abort(),240000);
            try {
                const res = await fetch('/api/upload/'+path,{
                    method:chunk?'PUT':'POST',signal:controller.signal,
                    headers:{'Content-Type':chunk?'application/octet-stream':'application/json'},
                    body:chunk?data:JSON.stringify(data)
                });
                const result=await res.json().catch(()=>null);
                if (!res.ok || !result) {
                    const message = result?.error || (res.status===413?'Upload block exceeds the network limit.':'Select the same ZIP to resume.');
                    throw Object.assign(new Error(message),{status:res.status,requireAuth:result?.requireAuth,upgrade:result?.upgrade});
                }
                return result;
            } catch (error) {
                if (attempt>=retries || (error.status && error.status<500 && ![429,408].includes(error.status))) {
                    if(!error.status)throw new Error('Upload interrupted. Select the same ZIP within 48 hours to resume.');
                    throw error;
                }
                if(uploadStatusSubtitle)uploadStatusSubtitle.textContent='Connection interrupted. Retrying…';
                await new Promise(resolve=>setTimeout(resolve,Math.min(16000,1500*2**attempt)));
            } finally {clearTimeout(timeout);}
        }
    }
    async function driveUpload(file,part) {
        const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),
            byte=>byte.toString(16).padStart(2,'0')).join('');
        const fingerprint=await digest(new Blob([file.slice(0,65536),file.slice(-65536)]));
        const {id,received,hashes}=await driveRequest('drive/start',{size:file.size,fingerprint});
        for (let i=0;i<hashes.length;i++) {
            updateUploadProgress(i*part,file.size,'Checking saved progress…');
            if(await digest(file.slice(i*part,(i+1)*part))!==hashes[i])throw new Error('This file differs from the saved upload. Choose the original ZIP.');
        }
        const count=Math.ceil(file.size/part);
        for(let idx=Math.ceil(received/part);idx<count;idx++) {
            const start=idx*part,end=Math.min(file.size,start+part);
            updateUploadProgress(start,file.size,'Uploading with media · '+(idx+1)+' of '+count);
            const result=await driveRequest('drive/'+id+'/'+idx,file.slice(start,end),5);
            if(result.received!==end)throw new Error('Select the same ZIP to resume.');
        }
        startProcessingUI();
        return driveRequest('drive/'+id+'/finish',{name:file.name});
    }

    const CRC32_TABLE = (() => {
        const t = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            t[i] = c >>> 0;
        }
        return t;
    })();

    async function computeBlobCrc32(blob) {
        let crc = 0xffffffff;
        const step = 2 * 1024 * 1024;
        for (let off = 0; off < blob.size; off += step) {
            const bytes = new Uint8Array(await blob.slice(off, Math.min(blob.size, off + step)).arrayBuffer());
            for (let i = 0; i < bytes.length; i++) {
                crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
            }
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    async function zipHasMedia(file) {
        if (!file || !file.size) return false;
        if (file.size > 25 * 1024 * 1024) return true;
        try {
            const tailLen = Math.min(file.size, 131072);
            const tailStart = file.size - tailLen;
            let buf = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
            let dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
            let p = buf.length - 22;
            while (p >= 0 && (dv.getUint32(p, true) !== 0x06054b50 || p + 22 + dv.getUint16(p + 20, true) !== buf.length)) {
                p--;
            }
            if (p < 0) return false;
            const count = dv.getUint16(p + 10, true);
            const dirSize = dv.getUint32(p + 12, true);
            const dirOffset = dv.getUint32(p + 16, true);
            if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff || dirSize > 4 * 1024 * 1024) {
                return true;
            }
            let cdStart = 0;
            if (dirOffset >= tailStart && dirOffset + dirSize <= file.size) {
                cdStart = dirOffset - tailStart;
            } else {
                buf = new Uint8Array(await file.slice(dirOffset, dirOffset + dirSize).arrayBuffer());
                dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
            }
            const td = new TextDecoder();
            let pos = cdStart;
            const cdEnd = cdStart + dirSize;
            while (pos + 46 <= cdEnd && pos + 46 <= buf.length && dv.getUint32(pos, true) === 0x02014b50) {
                const packed = dv.getUint32(pos + 20, true);
                const size = dv.getUint32(pos + 24, true);
                const nLen = dv.getUint16(pos + 28, true);
                const xLen = dv.getUint16(pos + 30, true);
                const cLen = dv.getUint16(pos + 32, true);
                const rawName = td.decode(buf.subarray(pos + 46, pos + 46 + nLen));
                pos += 46 + nLen + xLen + cLen;
                const low = rawName.toLowerCase();
                const base = low.split('/').pop();
                if (!size && !packed) continue;
                if (!base || low.endsWith('/') || low.startsWith('__macosx/') || base.startsWith('._') || base === '.ds_store' || base === 'thumbs.db') continue;
                if (!base.endsWith('.txt')) return true;
            }
            return false;
        } catch {
            return false;
        }
    }

    async function buildStoreZipFile(files, outZipName, totalBytes) {
        const enc = new TextEncoder();
        const parts = [];
        const cdRecords = [];
        const seen = new Set();
        let offset = 0;
        let doneBytes = 0;

        for (let i = 0; i < files.length; i++) {
            const f = files[i];
            if (!f.size) continue;
            let safePath = String(f.webkitRelativePath || f.name || 'file').replace(/\\/g, '/').replace(/^\/+/, '');
            safePath = safePath.split('/').filter(seg => seg && seg !== '.' && seg !== '..').join('/') || ('file_' + i);
            if (seen.has(safePath)) safePath = `${i}_${safePath}`;
            seen.add(safePath);

            const nameBytes = enc.encode(safePath);
            if (nameBytes.length > 512) throw new Error('Filename too long inside folder.');
            if (uploadStatusSubtitle) uploadStatusSubtitle.textContent = 'Preparing folder · ' + (i + 1) + ' of ' + files.length;
            if (uploadPercentCounter) uploadPercentCounter.textContent = 'Preparing';
            if (uploadMbCounter) uploadMbCounter.textContent = Math.floor(doneBytes / 1024 ** 2) + ' MB read';
            uploadProgressBar?.removeAttribute('aria-valuenow');
            const crc = await computeBlobCrc32(f);

            const lfh = new Uint8Array(30 + nameBytes.length);
            const ldv = new DataView(lfh.buffer);
            ldv.setUint32(0, 0x04034b50, true);
            ldv.setUint16(4, 20, true);
            ldv.setUint16(6, 0x0800, true);
            ldv.setUint16(8, 0, true);
            ldv.setUint32(14, crc, true);
            ldv.setUint32(18, f.size, true);
            ldv.setUint32(22, f.size, true);
            ldv.setUint16(26, nameBytes.length, true);
            lfh.set(nameBytes, 30);

            cdRecords.push({ nameBytes, crc, size: f.size, offset });
            parts.push(lfh, f);
            offset += lfh.length + f.size;
            doneBytes += f.size;
        }

        const cdOffset = offset;
        let cdSize = 0;
        for (const rec of cdRecords) {
            const cdh = new Uint8Array(46 + rec.nameBytes.length);
            const cdv = new DataView(cdh.buffer);
            cdv.setUint32(0, 0x02014b50, true);
            cdv.setUint16(4, 20, true);
            cdv.setUint16(6, 20, true);
            cdv.setUint16(8, 0x0800, true);
            cdv.setUint16(10, 0, true);
            cdv.setUint32(16, rec.crc, true);
            cdv.setUint32(20, rec.size, true);
            cdv.setUint32(24, rec.size, true);
            cdv.setUint16(28, rec.nameBytes.length, true);
            cdv.setUint32(42, rec.offset, true);
            cdh.set(rec.nameBytes, 46);
            parts.push(cdh);
            cdSize += cdh.length;
        }

        const eocd = new Uint8Array(22);
        const edv = new DataView(eocd.buffer);
        edv.setUint32(0, 0x06054b50, true);
        edv.setUint16(8, cdRecords.length, true);
        edv.setUint16(10, cdRecords.length, true);
        edv.setUint32(12, cdSize, true);
        edv.setUint32(16, cdOffset, true);
        parts.push(eocd);

        return new File(parts, outZipName, { type: 'application/zip' });
    }

    async function uploadSingleFileChunked(file) {
        if (/\.zip$/i.test(file.name)) {
            const hasMedia = await zipHasMedia(file);
            const storage = await driveRequest('storage', { size: file.size, hasMedia });
            if (storage.cloud) return driveUpload(file, storage.part);
        }
        const totalSize = file.size;
        const slow = navigator.connection?.saveData || /^(slow-2g|2g|3g)$/.test(navigator.connection?.effectiveType);
        const chunkSize = slow ? 2 * 1024 * 1024 : CHUNK_SIZE;
        const totalChunks = Math.max(1, Math.ceil(totalSize / chunkSize));
        const uploadId = 'up_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);

        const rawName = (file.name || '').toLowerCase();
        const fileName = rawName.endsWith('.zip') ? 'whatsapp_chat.zip' : (rawName.endsWith('.txt') ? 'whatsapp_chat.txt' : 'whatsapp_chat.zip');
        const originalName = file.name;

        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
            const start = chunkIndex * chunkSize;
            const end = Math.min(totalSize, start + chunkSize);
            const chunkSlice = file.slice(start, end);

            // Chromium streams Blob slices directly. Keep the WebKit workaround for iOS.
            const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
            const safeChunkBlob = ios ? new Blob([await chunkSlice.arrayBuffer()], {type:'application/octet-stream'}) : chunkSlice;

            await uploadChunkWithRetry({
                uploadId,
                chunkIndex,
                totalChunks,
                fileName,
                originalName,
                totalSize,
                chunkBlob: safeChunkBlob,
                onProgress: (loadedInChunk) => {
                    const loadedBytes = Math.min(end, start + loadedInChunk);
                    updateUploadProgress(loadedBytes, totalSize, `Uploading chunk ${chunkIndex + 1} of ${totalChunks}...`);
                }
            });
        }

        // All chunks uploaded: assemble & process on server (15 minute processing deadline)
        startProcessingUI();

        const abortCtrl = new AbortController();
        const tid = setTimeout(() => abortCtrl.abort(), 900000);
        let completeResp;
        try {
            completeResp = await fetch('/api/upload/chunk-complete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: abortCtrl.signal,
                body: JSON.stringify({
                    uploadId,
                    totalChunks,
                    fileName,
                    originalName,
                    totalSize
                })
            });
        } finally {
            clearTimeout(tid);
        }

        const data = await completeResp.json().catch(() => ({}));
        if (!completeResp.ok || !data.ok) {
            const err = new Error(data.error || `Processing failed (${completeResp.status})`);
            if (data.requireAuth || (completeResp.status === 403 && !data.upgrade)) err.requireAuth = true;
            if (data.upgrade) err.upgrade = true;
            throw err;
        }

        return data;
    }

    // Upload folder / multiple individual files with retry & pacing
    async function uploadMultipleFiles(rawFiles) {
        // Filter out OS junk files (.DS_Store, __MACOSX, AppleDouble ._*, Thumbs.db)
        const files = Array.from(rawFiles).filter(f => {
            const name = f.name.toLowerCase();
            const rel = (f.webkitRelativePath || f.name).toLowerCase();
            return !name.startsWith('.') && !name.startsWith('._') && !rel.includes('__macosx') && name !== 'thumbs.db' && name !== 'desktop.ini';
        });

        if (!files.length) {
            throw new Error("No readable files found in the selected folder.");
        }

        // Check if there is at least one .txt file in the folder
        const hasTxt = files.some(f => f.name.toLowerCase().endsWith('.txt') || f.name.toLowerCase().endsWith('.zip'));
        if (!hasTxt) {
            throw new Error("No WhatsApp chat file (_chat.txt) found in this folder. Please select the folder that contains your chat text file.");
        }

        // Priority: Chat text files (_chat.txt, .txt) must be uploaded FIRST before heavy media
        files.sort((a, b) => {
            const aIsChat = a.name.toLowerCase().endsWith('.txt') || /^.*chat.*\.txt$/i.test(a.name) || a.name.toLowerCase().endsWith('.zip');
            const bIsChat = b.name.toLowerCase().endsWith('.txt') || /^.*chat.*\.txt$/i.test(b.name) || b.name.toLowerCase().endsWith('.zip');
            if (aIsChat && !bIsChat) return -1;
            if (!aIsChat && bIsChat) return 1;
            return 0;
        });

        const uploadId = 'up_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
        let totalBytes = 0;
        for (const f of files) totalBytes += f.size;
        let uploadedBytes = 0, skippedMedia = 0;

        let firstFolder = 'whatsapp_chat';
        for (const f of files) {
            const relPath = f.webkitRelativePath || f.name;
            if (relPath.includes('/')) {
                firstFolder = relPath.split('/')[0];
                break;
            }
        }

        const hasMediaFiles = files.some(f => {
            const low = f.name.toLowerCase();
            return f.size > 0 && !low.endsWith('.txt') && !low.endsWith('.zip');
        });
        if (hasMediaFiles && !window.__IS_GUEST__ && totalBytes > 0 && totalBytes <= 2 * 1024 ** 3 && files.length <= 20000) {
            try {
                const storage = await driveRequest('storage', { size: totalBytes + files.length * 160 + 256, hasMedia: true });
                if (storage.cloud) {
                    const outZipName = `${firstFolder && firstFolder !== 'whatsapp_chat' ? firstFolder : 'whatsapp_chat'}.zip`;
                    const packedZip = await buildStoreZipFile(files, outZipName, totalBytes);
                    transferStarted = performance.now();
                    return driveUpload(packedZip, storage.part);
                }
            } catch (err) {
                if (err.requireAuth || err.upgrade) throw err;
                transferStarted = performance.now();
            }
        }

        for (let i = 0; i < files.length; i++) {
            const f = files[i];
            const relPath = f.webkitRelativePath || f.name;

            const sendFileWithRetry = async (attempt = 1) => {
                const query = `uploadId=${encodeURIComponent(uploadId)}&fileIndex=${i}&totalFiles=${files.length}&relPath=${encodeURIComponent(relPath)}`;
                const formData = new FormData();
                formData.append('file', f, pathBasename(relPath));

                return new Promise((resolve, reject) => {
                    const xhr = new XMLHttpRequest();
                    xhr.open('POST', `/api/upload/file?${query}`);
                    xhr.timeout = 180000;

                    xhr.upload.addEventListener('progress', e => {
                        if (e.lengthComputable) {
                            const totalLoaded = uploadedBytes + e.loaded;
                            updateUploadProgress(totalLoaded, totalBytes, `Uploading file ${i + 1} of ${files.length}...`);
                        }
                    });

                    xhr.onload = () => {
                        let resp = {};
                        try { resp = JSON.parse(xhr.responseText); } catch {}
                        if (xhr.status >= 200 && xhr.status < 300 && resp.ok) {
                            resolve(resp);
                        } else {
                            const err = new Error(resp.error || `Upload failed (${xhr.status})`);
                            if (resp.requireAuth || (xhr.status === 403 && !resp.upgrade)) err.requireAuth = true;
                            if (resp.upgrade) err.upgrade = true;
                            err.status = xhr.status;
                            reject(err);
                        }
                    };
                    xhr.onerror = () => reject(new Error('Network error uploading file'));
                    xhr.ontimeout = () => reject(new Error('Upload connection timed out'));
                    xhr.send(formData);
                }).catch(async err => {
                    if (err.requireAuth || err.upgrade || err.permanent) throw err;
                    if (attempt < 3) {
                        console.warn(`File ${f.name} attempt ${attempt} failed (${err.message}), retrying...`);
                        await new Promise(r => setTimeout(r, attempt * 1000));
                        return sendFileWithRetry(attempt + 1);
                    }
                    // If a non-text media file fails after 3 tries, log warning and continue so chat still imports
                    const isChatTxt = f.name.toLowerCase().endsWith('.txt') || /^.*chat.*\.txt$/i.test(f.name);
                    if (!isChatTxt) {
                        console.warn(`Skipping unreadable media file after retries: ${f.name}`);
                        return { ok: true, skipped: true };
                    }
                    throw err;
                });
            };

            const sent = await sendFileWithRetry();
            if (sent?.skipped) skippedMedia++;
            uploadedBytes += f.size;
            // Pacing delay (25ms) to prevent overflowing server rate limiters
            await new Promise(r => setTimeout(r, 25));
        }

        startProcessingUI();

        const abortCtrl = new AbortController();
        const tid = setTimeout(() => abortCtrl.abort(), 900000);
        let completeResp;
        try {
            completeResp = await fetch('/api/upload/files-complete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: abortCtrl.signal,
                body: JSON.stringify({ uploadId, folderName: firstFolder })
            });
        } finally {
            clearTimeout(tid);
        }

        const data = await completeResp.json().catch(() => ({}));
        if (!completeResp.ok || !data.ok) {
            const err = new Error(data.error || `Processing failed (${completeResp.status})`);
            if (data.requireAuth || (completeResp.status === 403 && !data.upgrade)) err.requireAuth = true;
            if (data.upgrade) err.upgrade = true;
            throw err;
        }

        return { ...data, skippedMedia };
    }

    function pathBasename(p) {
        return (p || '').split(/[\\/]/).pop() || 'file';
    }

    function handleUploadSuccess(resp) {
        finishProcessingUI();
        window.trackKothaEvent?.(resp.duplicate ? 'duplicate_import' : 'import_ready');
        if (!resp.duplicate && window.__IS_GUEST__ && window.__GUEST_STATUS__) {
            window.__GUEST_STATUS__.chatsRemaining = Math.max(0, (window.__GUEST_STATUS__.chatsRemaining || 1) - 1);
            window.__GUEST_STATUS__.chatsImported = (window.__GUEST_STATUS__.chatsImported || 0) + 1;
            const remEl = document.getElementById('guest-chat-rem');
            if (remEl) remEl.textContent = window.__GUEST_STATUS__.chatsRemaining;
        }
        if (typeof window.kothaUpdateUpgradeVisibility === 'function') {
            window.kothaUpdateUpgradeVisibility(true);
        }

        const chatFolder = resp && resp.chat ? resp.chat : null;
        pendingImportedChat = chatFolder;

        // Refresh sidebar list silently in the background so user immediately sees their imported chat listed
        if (chatFolder && typeof window.refreshChats === 'function') {
            window.refreshChats(chatFolder, { listOnly: true });
        }

        const displayTitle = (resp && resp.displayName)
            ? resp.displayName
            : (chatFolder ? chatFolder.replace(/^WhatsApp Chat\s*-\s*/i, '') : 'WhatsApp Chat');
        const msgCountNum = resp && typeof resp.messageCount === 'number' ? resp.messageCount : null;

        setTimeout(() => {
            if (uploadSuccessSection) {
                const summary = document.getElementById('upload-success-summary');
                if (summary) {
                    summary.textContent = resp.duplicate ? 'Already saved. Open your existing chat below.' :
                        moment ? 'Open your chat and pick your name if asked.' : 'Your chat is ready to search, read or explore in Wrapped.';
                    if (resp.skippedMedia) summary.textContent += ' Some media did not upload (' + resp.skippedMedia + ' skipped). Keep your original export.';
                }
                if (uploadActiveSection) uploadActiveSection.classList.add('hidden');
                if (uploadInputSection) uploadInputSection.classList.add('hidden');
                if (closeBtn) closeBtn.classList.remove('hidden');
                if (uploadSuccessChatName) uploadSuccessChatName.textContent = displayTitle;
                if (uploadSuccessMsgCount) {
                    uploadSuccessMsgCount.textContent = msgCountNum
                        ? `${msgCountNum.toLocaleString()} messages imported & ready`
                        : 'Saved to your chats';
                }
                if (uploadSuccessAvatar) {
                    const chars = Array.from((displayTitle || 'W').trim());
                    uploadSuccessAvatar.textContent = (chars[0] || 'W').toUpperCase();
                }
                if (uploadImportMoreBtn) uploadImportMoreBtn.textContent = guestImportUsed() ? 'Sign in to import another chat' : 'Import another chat';
                if (moment && uploadOpenChatBtn) uploadOpenChatBtn.querySelector('span').textContent = plans.get(moment);
                uploadSuccessSection.classList.remove('hidden');
                modal.firstElementChild.scrollTop=0;
                uploadOpenChatBtn?.focus({preventScroll:true});
            } else {
                closeModal();
                if (!chatFolder) window.location.reload();
            }
        }, 450);
    }

    if (uploadOpenChatBtn) {
        uploadOpenChatBtn.addEventListener('click', () => {
            if (moment && pendingImportedChat) window.kothaQueueMoment?.(pendingImportedChat, moment);
            closeModal();
        });
    }

    if (uploadImportMoreBtn) {
        uploadImportMoreBtn.addEventListener('click', () => {
            resetMoment();
            if (guestImportUsed()) {
                signInToImport();
                closeModal();
                return;
            }
            const targetChat = pendingImportedChat;
            resetUI();
            pendingImportedChat = targetChat;
            if (targetChat && typeof window.refreshChats === 'function') {
                window.refreshChats(targetChat, { listOnly: true });
            }
        });
    }

    async function uploadFiles(files) {
        if (uploading) return;
        if (!files || !files.length) return;
        window.trackKothaEvent?.('import_selected');

        if (guestImportUsed()) {
            signInToImport();
            closeModal();
            return;
        }

        let totalSize = 0;
        for (const f of files) totalSize += f.size;

        if (files.length === 1) {
            const f0 = files[0];
            const low0 = (f0.name || '').toLowerCase();
            if (f0.size === 0) {
                showError('This file is empty (0 bytes). Please export your chat again from WhatsApp.');
                return;
            }
            if (/\.(crypt\d+|db|sqlite)$/i.test(low0)) {
                showError('Encrypted WhatsApp database files cannot be imported directly. In WhatsApp, open a chat -> Menu -> More -> Export chat to get a .txt or .zip file.');
                return;
            }
            if (!low0.endsWith('.zip') && !low0.endsWith('.txt')) {
                showError('Please upload an exported WhatsApp .zip archive or .txt chat file.');
                return;
            }
        } else {
            const names = Array.from(files, f => f.name.toLowerCase()).filter(n => !n.startsWith('._'));
            if (names.some(n => n.endsWith('.zip'))) {
                showError('Select one ZIP by itself. To add another export, choose Import Another Chat after the first finishes.');
                return;
            }
            const logs = names.filter(n => n.endsWith('.txt'));
            if (logs.length > 1 && logs.length === names.length) {
                showError('Select one chat transcript at a time. You can import the next chat separately.');
                return;
            }
            if (!logs.length) {
                showError('No WhatsApp .txt chat log found in your selection.');
                return;
            }
        }

        const oneZip=files.length===1 && /\.zip$/i.test(files[0].name);
        if (totalSize > (oneZip?7:2)*1024**3) {
            showError('Choose one ZIP up to 7 GB. TXT and folder imports are limited to 2 GB.');
            return;
        }

        resetUI();
        startUploadingUI(totalSize);
        uploading = true;
        let lock;
        let finished = false;
        if (totalSize >= 10 * 1024 ** 2 && navigator.wakeLock) {
            navigator.wakeLock.request('screen').then(value => {
                if (finished) return value.release();
                lock = value;
            }).catch(() => {});
        }

        try {
            let resp;
            if (files.length === 1) {
                resp = await uploadSingleFileChunked(files[0]);
            } else {
                // Multiple extracted files / folder drop
                resp = await uploadMultipleFiles(files);
            }
            handleUploadSuccess(resp);
        } catch (err) {
            console.error('Upload error:', err);
            if (err.requireAuth) {
                signInToImport(err.message);
                closeModal();
            } else if (err.upgrade) {
                if (window.openUpgradeModal) {
                    closeModal();
                    window.openUpgradeModal(err.message);
                } else {
                    showError(err.message || 'Free plan limit reached. Upgrade to Pro for unlimited chats!');
                }
            } else {
                showError(err.name === 'AbortError' ? 'The server is still processing or the request timed out. Check your chat list before retrying.' : err.message || 'Upload failed. Check your connection and choose the file again.');
            }
        } finally {
            finished = true;
            uploading = false;
            lock?.release().catch(() => {});
        }
    }

    // Android share target. Support a pending share from the previous worker too.
    async function handleSharedFile() {
        const id = new URLSearchParams(location.search).get('shared');
        if (!id) return;
        try {
            if (id !== '1' && !/^[0-9a-f]{32}$/.test(id)) throw new Error('Missing file');
            const cache = await caches.open('kotha-share');
            const key = '/__shared_chat';
            const res = await cache.match(key);
            if (!res || (res.headers.get('x-share-id') || '1') !== id) throw new Error('Missing share');
            const encoded = res.headers.get('x-name-encoded');
            const name = encoded ? decodeURIComponent(encoded) : res.headers.get('x-filename') || 'shared_chat.zip';
            const blob = await res.blob();
            const file = new File([blob], name, {type:blob.type || 'application/zip'});
            await cache.delete(key);
            openModal();
            uploadFiles([file]);
        } catch {
            openModal();
            showError('Could not open this share. Save the WhatsApp ZIP or TXT to Files, then select it here (one ZIP up to 7 GB).');
        }
        history.replaceState({}, '', '/app');
    }

    // ── IndexedDB Handoff from SEO Tools (/whatsapp-chat-viewer, /whatsapp-wrapped, etc.) ──
    async function handlePendingIndexedDBImport() {
        const params = new URLSearchParams(location.search);
        if (params.get('action') !== 'import' && params.get('handoff') !== '1') return;
        if (!window.indexedDB) return;
        try {
            const db = await new Promise((resolve, reject) => {
                const req = indexedDB.open('kotha_handoff', 1);
                req.onupgradeneeded = () => {
                    if (!req.result.objectStoreNames.contains('pending')) {
                        req.result.createObjectStore('pending');
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
            const record = await new Promise((resolve) => {
                const tx = db.transaction('pending', 'readonly');
                const getReq = tx.objectStore('pending').get('ok_pending_import');
                getReq.onsuccess = () => resolve(getReq.result || null);
                getReq.onerror = () => resolve(null);
            });
            if (record && (record.blob || record.buffer || record instanceof File)) {
                const delTx = db.transaction('pending', 'readwrite');
                delTx.objectStore('pending').delete('ok_pending_import');
                const file = record instanceof File
                    ? record
                    : new File([record.blob || record.buffer], record.name || 'whatsapp_chat.txt', { type: record.type || 'text/plain' });
                db.close();
                openModal();
                uploadFiles([file]);
                clearImportUrlParams();
            } else {
                db.close();
            }
        } catch (_) {}
    }

    // The upload module owns startup, rather than a timer racing the auth and sidebar scripts.
    const startupParams = new URLSearchParams(location.search);
    const hasExplicitChat = Boolean(startupParams.get('chat'));
    Promise.resolve(window.__AUTH_READY__).catch(() => {}).then(async () => {
        if (startupParams.has('shared')) return handleSharedFile();
        if (startupParams.get('handoff') === '1') {
            await handlePendingIndexedDBImport();
            clearImportUrlParams();
            // A missed local handoff should still allow the visitor to pick a file.
            if (!hasExplicitChat && !uploading && modal.classList.contains('hidden')) openModal();
            return;
        }
        if (startupParams.get('action') === 'import') {
            clearImportUrlParams();
            if (!hasExplicitChat && !startupParams.has('auth') && !startupParams.has('demo')) {
                openModal();
            }
        }
    });
})();
