const express = require('express');
const path = require('path');
const fs = require('fs');
const archiver = require('archiver');
const { db, getSetting, setSetting } = require('./db');
const { encrypt, decrypt, maskKey, getProviderApiKey, PROVIDER_ENV_MAP } = require('./crypto');
const { requireAdmin } = require('./auth');
const { userDir, SRC_DIR } = require('./upload');
const { getMessages } = require('./cache');
const integ = require('./integrations');
const email = require('./email');

const oauth = require('./oauth');
const { callLLM, callModelDirectly } = require('./llm');
const firewall = require('./firewall');
let geoip;
try { geoip = require('geoip-lite'); } catch (e) {}

const router = express.Router();
router.use(requireAdmin);

// Short-TTL in-memory cache for expensive admin overview/user reads (max 5s)
const _adminMemo = new Map();
function memoGet(key, ttlMs, fn) {
    const hit = _adminMemo.get(key);
    if (hit && (Date.now() - hit.ts) < ttlMs) return hit.val;
    const val = fn();
    _adminMemo.set(key, { ts: Date.now(), val });
    return val;
}
function invalidateAdminCache() {
    _adminMemo.clear();
}

function resolveAdminActorId(req) {
    return (req.user && (req.user.original_admin_id || req.user.id)) || 0;
}

function getIstDayStartMs(offsetDays = 0) {
    const istOffsetMs = 5.5 * 3600 * 1000;
    const nowIst = new Date(Date.now() + istOffsetMs);
    nowIst.setUTCHours(0, 0, 0, 0);
    return nowIst.getTime() - istOffsetMs + (offsetDays * 86400000);
}

const SETTINGS_ALLOWLIST = new Set([
    'daily_spend_cap_usd',
    'trial_duration_hours',
    'free_user_daily_messages',
    'paid_user_daily_messages',
    'trial_user_daily_messages',
    'free_lifetime_messages',
    'free_max_chats',
    'guest_max_messages',
    'guest_max_chats',
    'burst_limit_messages',
    'burst_limit_seconds',
    'max_words_per_message',
]);

// Known providers with default models suggestion
const KNOWN_PROVIDERS = {
    anthropic: {
        label: 'Anthropic Claude',
        description: 'Claude family — best for nuanced conversation, coding, and long-context tasks.',
        keyHint: 'Get key at console.anthropic.com',
        baseUrl: 'https://api.anthropic.com/v1',
        models: [
            { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', in: 3, out: 15 },
            { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', in: 1, out: 5 },
            { id: 'claude-opus-4-5', name: 'Claude Opus 4.5', in: 15, out: 75 },
        ],
    },
    openai: {
        label: 'OpenAI',
        description: 'GPT family — versatile general-purpose models with strong reasoning.',
        keyHint: 'Get key at platform.openai.com/api-keys',
        baseUrl: 'https://api.openai.com/v1',
        models: [
            { id: 'gpt-4o', name: 'GPT-4o', in: 2.5, out: 10 },
            { id: 'gpt-4o-mini', name: 'GPT-4o mini', in: 0.15, out: 0.6 },
            { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', in: 10, out: 30 },
        ],
    },
    google: {
        label: 'Google Gemini',
        description: 'Gemini family — fast, reliable multimodal models with huge context windows.',
        keyHint: 'Get key at aistudio.google.com/apikey',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        models: [
            { id: 'gemini-flash-latest', name: 'Gemini Flash (Latest)', in: 0.1, out: 0.4 },
            { id: 'gemini-flash-lite-latest', name: 'Gemini Flash Lite (Latest)', in: 0.075, out: 0.3 },
        ],
    },
    groq: {
        label: 'Groq',
        description: 'Ultra-fast inference (LPU hardware) — Llama, Mixtral, Qwen models at low latency.',
        keyHint: 'Get key at console.groq.com/keys',
        baseUrl: 'https://api.groq.com/openai/v1',
        models: [
            { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', in: 0.59, out: 0.79 },
            { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B', in: 0.05, out: 0.08 },
            { id: 'qwen-2.5-32b', name: 'Qwen 2.5 32B', in: 0.79, out: 0.79 },
        ],
    },
    openrouter: {
        label: 'OpenRouter',
        description: 'Single API for 300+ models from all major providers. Pay-per-token, no commitment.',
        keyHint: 'Get key at openrouter.ai/keys',
        baseUrl: 'https://openrouter.ai/api/v1',
        models: [
            { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet (via OR)', in: 3, out: 15 },
            { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B (via OR)', in: 0.13, out: 0.4 },
            { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro (via OR)', in: 1.25, out: 5.0 },
            { id: 'google/gemini-2.5-flash', name: 'Gemini 2.5 Flash (via OR)', in: 0.075, out: 0.3 },
            { id: 'openai/gpt-4o', name: 'GPT-4o (via OR)', in: 2.5, out: 10.0 },
            { id: 'deepseek/deepseek-chat', name: 'DeepSeek V3 (via OR)', in: 0.14, out: 0.28 },
            { id: 'meta-llama/llama-3.1-8b-instruct', name: 'Llama 3.1 8B (via OR)', in: 0.05, out: 0.05 },
        ],
    },
    deepseek: {
        label: 'DeepSeek',
        description: 'Cost-effective Chinese models with strong coding and reasoning capabilities.',
        keyHint: 'Get key at platform.deepseek.com',
        baseUrl: 'https://api.deepseek.com/v1',
        models: [
            { id: 'deepseek-chat', name: 'DeepSeek V3 Chat', in: 0.27, out: 1.1 },
            { id: 'deepseek-reasoner', name: 'DeepSeek R1 Reasoner', in: 0.55, out: 2.19 },
        ],
    },
    qwen: {
        label: 'Alibaba Qwen',
        description: 'Alibaba\'s Qwen models via DashScope — strong multilingual support, esp. Asian languages.',
        keyHint: 'Get key at dashscope.console.aliyun.com',
        baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
        models: [
            { id: 'qwen-max', name: 'Qwen Max', in: 1.6, out: 6.4 },
            { id: 'qwen-plus', name: 'Qwen Plus', in: 0.4, out: 1.2 },
            { id: 'qwen-turbo', name: 'Qwen Turbo', in: 0.05, out: 0.2 },
        ],
    },
    mistral: {
        label: 'Mistral AI',
        description: 'European AI lab — open-weight models with strong multilingual European language support.',
        keyHint: 'Get key at console.mistral.ai/api-keys',
        baseUrl: 'https://api.mistral.ai/v1',
        models: [
            { id: 'mistral-large-latest', name: 'Mistral Large', in: 2, out: 6 },
            { id: 'mistral-small-latest', name: 'Mistral Small', in: 0.2, out: 0.6 },
        ],
    },
    xai: {
        label: 'xAI Grok',
        description: 'Grok models from xAI — large context, real-time information access.',
        keyHint: 'Get key at console.x.ai',
        baseUrl: 'https://api.x.ai/v1',
        models: [
            { id: 'grok-2-latest', name: 'Grok 2', in: 2, out: 10 },
            { id: 'grok-2-mini', name: 'Grok 2 Mini', in: 0.2, out: 1 },
        ],
    },
    together: {
        label: 'Together AI',
        description: 'Hosted open-source models — Llama, Qwen, Mixtral with competitive pricing.',
        keyHint: 'Get key at api.together.xyz/settings/api-keys',
        baseUrl: 'https://api.together.xyz/v1',
        models: [
            { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', name: 'Llama 3.3 70B Turbo', in: 0.88, out: 0.88 },
        ],
    },
    ollama: {
        label: 'Ollama (Local)',
        description: 'Run models locally on your own machine — zero cost, full privacy.',
        keyHint: 'Use "ollama" as key. Ollama must be running on localhost:11434',
        baseUrl: 'http://localhost:11434/v1',
        models: [
            { id: 'llama3.1', name: 'Llama 3.1 8B (local)', in: 0, out: 0 },
            { id: 'qwen2.5', name: 'Qwen 2.5 7B (local)', in: 0, out: 0 },
        ],
    },
    custom: {
        label: 'Custom (OpenAI-compatible)',
        description: 'Any OpenAI-compatible API endpoint — bring your own provider.',
        keyHint: 'Provide your custom API key and base URL',
        baseUrl: '',
        models: [],
    },
};

function syncProvidersFromEnv(forceUpdateKeys = false) {
    try {
        for (const [name, envVars] of Object.entries(PROVIDER_ENV_MAP)) {
            let val = null;
            for (const v of envVars) {
                const envVal = process.env[v];
                if (envVal && typeof envVal === 'string' && envVal.trim()) {
                    val = envVal.trim();
                    break;
                }
            }
            if (!val) continue;

            const known = KNOWN_PROVIDERS[name];
            const existing = db.prepare('SELECT id, api_key_encrypted, enabled, base_url FROM providers WHERE name = ?').get(name);
            const enc = encrypt(val);

            if (existing) {
                // Repair missing base_url (e.g. openrouter) without overriding manual admin enable/disable toggle!
                if (!existing.base_url && known && known.baseUrl) {
                    db.prepare('UPDATE providers SET base_url = ? WHERE id = ?').run(known.baseUrl, existing.id);
                }
                if (forceUpdateKeys) {
                    db.prepare('UPDATE providers SET api_key_encrypted = ? WHERE id = ?').run(enc, existing.id);
                }
            } else {
                const label = known ? known.label : name;
                const baseUrl = known ? known.baseUrl : null;
                const info = db.prepare(
                    'INSERT INTO providers (name, label, api_key_encrypted, base_url, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)'
                ).run(name, label, enc, baseUrl, Date.now());

                if (known && known.models && known.models.length) {
                    const stmt = db.prepare(
                        `INSERT OR IGNORE INTO models (provider_id, model_id, display_name, input_price_per_1m, output_price_per_1m, enabled)
                         VALUES (?, ?, ?, ?, ?, 1)`
                    );
                    for (const m of known.models) {
                        stmt.run(info.lastInsertRowid, m.id, m.name, m.in, m.out);
                    }
                }
            }
        }
    } catch (err) {
        console.error('Failed to sync providers from .env:', err);
    }
}

// Automatically seed env providers on initial boot (never clobbers admin toggles later)
syncProvidersFromEnv(true);

router.get('/known-providers', (req, res) => {
    res.json(KNOWN_PROVIDERS);
});

// ---------- Providers ----------
router.get('/providers', (req, res) => {
    const rows = db
        .prepare('SELECT id, name, label, base_url, api_key_encrypted, enabled, created_at, last_tested_at, last_test_ok, last_test_error FROM providers ORDER BY id')
        .all();
    const withKey = rows.map(r => {
        let masked = '';
        try {
            const apiKey = getProviderApiKey(r.name, r.api_key_encrypted);
            masked = maskKey(apiKey);
        } catch {
            masked = '••••';
        }
        const { api_key_encrypted, ...safeRow } = r;
        return { ...safeRow, key_masked: masked };
    });
    res.json(withKey);
});

router.post('/providers', (req, res) => {
    const { name, label, api_key, base_url } = req.body || {};
    if (!name || !api_key) return res.status(400).json({ error: 'name + api_key required' });
    const cleanName = String(name).trim().toLowerCase();
    const known = KNOWN_PROVIDERS[cleanName];
    const finalBaseUrl = (base_url ? String(base_url).trim() : null) || (known ? known.baseUrl : null);
    if (finalBaseUrl && !/^https?:\/\/.+/i.test(finalBaseUrl)) {
        return res.status(400).json({ error: 'base_url must be a valid http/https URL' });
    }
    try {
        const dup = db.prepare('SELECT id FROM providers WHERE LOWER(name) = ? AND name != ?').get(cleanName, 'custom');
        if (dup) {
            return res.status(409).json({ error: `Provider "${cleanName}" already exists` });
        }
        const finalLabel = label || (known ? known.label : cleanName);
        const enc = encrypt(api_key);
        const info = db
            .prepare(
                `INSERT INTO providers (name, label, api_key_encrypted, base_url, enabled, created_at)
                 VALUES (?, ?, ?, ?, 1, ?)`
            )
            .run(cleanName, finalLabel, enc, finalBaseUrl, Date.now());

        // Auto-seed known models
        if (known && known.models.length) {
            const stmt = db.prepare(
                `INSERT OR IGNORE INTO models (provider_id, model_id, display_name, input_price_per_1m, output_price_per_1m, enabled)
                 VALUES (?, ?, ?, ?, ?, 1)`
            );
            for (const m of known.models) {
                stmt.run(info.lastInsertRowid, m.id, m.name, m.in, m.out);
            }
        }
        res.json({ ok: true, id: info.lastInsertRowid });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.patch('/providers/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid provider id' });
    try {
        const { api_key, base_url, label, enabled } = req.body || {};
        const fields = [];
        const values = [];
        if (api_key) { fields.push('api_key_encrypted = ?'); values.push(encrypt(api_key)); }
        if (base_url !== undefined) {
            const trimmed = base_url ? String(base_url).trim() : null;
            if (trimmed && !/^https?:\/\/.+/i.test(trimmed)) return res.status(400).json({ error: 'Invalid base_url' });
            fields.push('base_url = ?');
            values.push(trimmed);
        }
        if (label !== undefined) { fields.push('label = ?'); values.push(label); }
        if (enabled !== undefined) { fields.push('enabled = ?'); values.push(enabled ? 1 : 0); }
        if (!fields.length) return res.status(400).json({ error: 'no fields' });
        values.push(id);
        const info = db.prepare(`UPDATE providers SET ${fields.join(', ')} WHERE id = ?`).run(...values);
        if (info.changes === 0) return res.status(404).json({ error: 'Provider not found' });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/providers/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid provider id' });
    const info = db.prepare('DELETE FROM providers WHERE id = ?').run(id);
    if (info.changes === 0) return res.status(404).json({ error: 'Provider not found' });
    res.json({ ok: true });
});

router.post('/providers/:id/test', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid provider id' });
    const row = db.prepare('SELECT * FROM providers WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'not found' });

    let ok = false;
    let error = null;
    try {
        const apiKey = getProviderApiKey(row.name, row.api_key_encrypted);
        if (!apiKey) throw new Error(`API key missing for provider ${row.name}`);
        const effectiveBase = row.base_url || (KNOWN_PROVIDERS[row.name] && KNOWN_PROVIDERS[row.name].baseUrl) || '';
        const result = await testProvider(row.name, apiKey, effectiveBase);
        ok = result.ok;
        error = result.error || null;
    } catch (err) {
        error = err.message;
    }

    db.prepare(
        'UPDATE providers SET last_tested_at = ?, last_test_ok = ?, last_test_error = ? WHERE id = ?'
    ).run(Date.now(), ok ? 1 : 0, error, id);

    res.json({ ok, error });
});

async function testProvider(name, apiKey, baseUrl) {
    try {
        const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
        const signal = AbortSignal.timeout(10000);
        if (name === 'anthropic') {
            const url = `${cleanBase || 'https://api.anthropic.com/v1'}/messages`;
            const r = await fetch(url, {
                method: 'POST',
                signal,
                headers: {
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                    'content-type': 'application/json',
                },
                body: JSON.stringify({
                    model: 'claude-haiku-4-5',
                    max_tokens: 5,
                    messages: [{ role: 'user', content: 'hi' }],
                }),
            });
            if (r.ok) return { ok: true };
            const text = await r.text();
            return { ok: false, error: `${r.status}: ${text.slice(0, 200)}` };
        }
        if (name === 'google') {
            const url = `${cleanBase || 'https://generativelanguage.googleapis.com/v1beta'}/models`;
            const r = await fetch(url, {
                signal,
                headers: { 'x-goog-api-key': apiKey },
            });
            if (r.ok) return { ok: true };
            const text = await r.text();
            return { ok: false, error: `${r.status}: ${text.slice(0, 160)}` };
        }
        if (cleanBase) {
            const r = await fetch(`${cleanBase}/models`, {
                signal,
                headers: { Authorization: `Bearer ${apiKey}` },
            });
            if (r.ok) return { ok: true };
            const text = await r.text();
            return { ok: false, error: `${r.status}: ${text.slice(0, 160)}` };
        }
        return { ok: false, error: 'Base URL missing for this provider — cannot verify connectivity' };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

// ---------- Models ----------
router.get('/models', (req, res) => {
    const rows = db
        .prepare(
            `SELECT m.*, p.name AS provider_name, p.label AS provider_label, p.enabled AS provider_enabled
             FROM models m JOIN providers p ON p.id = m.provider_id
             ORDER BY p.id, m.id`
        )
        .all();
    res.json(rows);
});

router.post('/models', (req, res) => {
    const { provider_id, model_id, display_name, input_price_per_1m, output_price_per_1m, context_window } = req.body || {};
    const pid = Number(provider_id);
    if (!Number.isInteger(pid) || pid <= 0 || !model_id) return res.status(400).json({ error: 'Valid provider_id + model_id required' });
    const prov = db.prepare('SELECT id FROM providers WHERE id = ?').get(pid);
    if (!prov) return res.status(404).json({ error: 'Provider not found' });
    try {
        const info = db
            .prepare(
                `INSERT OR IGNORE INTO models (provider_id, model_id, display_name, input_price_per_1m, output_price_per_1m, context_window, enabled)
                 VALUES (?, ?, ?, ?, ?, ?, 1)`
            )
            .run(pid, String(model_id).trim(), (display_name || model_id).trim(), Math.max(0, Number(input_price_per_1m) || 0), Math.max(0, Number(output_price_per_1m) || 0), context_window ? Number(context_window) : null);
        if (info.changes === 0) return res.status(409).json({ error: 'Model already exists for this provider' });
        res.json({ ok: true, id: info.lastInsertRowid });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.patch('/models/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid model id' });
    try {
        const allowed = ['display_name', 'input_price_per_1m', 'output_price_per_1m', 'context_window', 'enabled'];
        const fields = [];
        const values = [];
        for (const k of allowed) {
            if (req.body[k] !== undefined) {
                fields.push(`${k} = ?`);
                if (k === 'enabled') values.push(req.body[k] ? 1 : 0);
                else if (k.includes('price') || k === 'context_window') values.push(req.body[k] === null ? null : Math.max(0, Number(req.body[k]) || 0));
                else values.push(req.body[k]);
            }
        }
        if (!fields.length) return res.status(400).json({ error: 'no fields' });
        values.push(id);
        const info = db.prepare(`UPDATE models SET ${fields.join(', ')} WHERE id = ?`).run(...values);
        if (info.changes === 0) return res.status(404).json({ error: 'Model not found' });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/models/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid model id' });
    const info = db.prepare('DELETE FROM models WHERE id = ?').run(id);
    if (info.changes === 0) return res.status(404).json({ error: 'Model not found' });
    res.json({ ok: true });
});

// ---------- Playground (True SSE Streaming + Abort Support) ----------
router.post('/playground', async (req, res) => {
    const { model_id, system_prompt, message, stream } = req.body || {};
    if (!model_id || !message) return res.status(400).json({ error: 'model_id and message required' });

    const wantsStream = stream !== false && (req.headers.accept || '').includes('text/event-stream');
    const actorUserId = resolveAdminActorId(req);
    const ac = new AbortController();
    req.on('close', () => ac.abort());

    if (wantsStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
    }

    let fullResponse = '';
    const startedAt = Date.now();
    try {
        const messages = [{ role: 'user', content: message }];
        const result = await callModelDirectly({
            modelId: Number(model_id),
            messages,
            systemPrompt: system_prompt || '',
            userId: actorUserId,
            maxTokens: 1024,
            temperature: 0.7,
            signal: ac.signal,
            onToken: (text) => {
                fullResponse += text;
                if (wantsStream && !ac.signal.aborted) {
                    res.write(`data: ${JSON.stringify({ token: text })}\n\n`);
                }
            }
        });
        const stats = {
            model: result.model,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            cost: result.cost,
            latencyMs: Date.now() - startedAt,
        };
        if (typeof req.app?.locals?.emitAdminEvent === 'function') {
            req.app.locals.emitAdminEvent('admin:usage', { source: 'playground', ...stats });
        }
        if (wantsStream) {
            res.write(`data: ${JSON.stringify({ done: true, stats })}\n\n`);
            res.end();
        } else {
            res.json({ ok: true, response: fullResponse, stats });
        }
    } catch (err) {
        if (ac.signal.aborted) return;
        console.error('Playground error:', err.message);
        if (wantsStream) {
            res.write(`data: ${JSON.stringify({ error: err.message || 'LLM call failed' })}\n\n`);
            res.end();
        } else {
            res.status(500).json({ error: err.message || 'LLM call failed' });
        }
    }
});

router.post('/providers/:id/fetch-models', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid provider id' });
    const row = db.prepare('SELECT * FROM providers WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'not found' });

    try {
        const apiKey = getProviderApiKey(row.name, row.api_key_encrypted);
        if (!apiKey) throw new Error(`API key missing for provider ${row.name}`);
        const baseUrl = row.base_url || (KNOWN_PROVIDERS[row.name] && KNOWN_PROVIDERS[row.name].baseUrl) || 'https://openrouter.ai/api/v1';
        const r = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
            signal: AbortSignal.timeout(12000),
            headers: { Authorization: `Bearer ${apiKey}` },
        });
        if (!r.ok) throw new Error(`Provider returned ${r.status}`);
        const data = await r.json();
        const models = data.data || [];

        const candidates = row.name === 'openrouter'
            ? models.filter(m => String(m.id || '').includes(':free') || (m.pricing && (m.pricing.prompt === '0' || Number(m.pricing.prompt) === 0)))
            : models.slice(0, 40);

        const insertStmt = db.prepare(`
            INSERT OR IGNORE INTO models (provider_id, model_id, display_name, input_price_per_1m, output_price_per_1m, context_window, enabled)
            VALUES (?, ?, ?, ?, ?, ?, 1)
        `);

        let added = 0;
        for (const m of candidates) {
            const displayName = m.name || m.id;
            const inPrice = Number(m.pricing?.prompt || 0) * 1000000;
            const outPrice = Number(m.pricing?.completion || 0) * 1000000;
            const info = insertStmt.run(id, m.id, displayName, inPrice, outPrice, m.context_length || null);
            if (info.changes > 0) added++;
        }

        res.json({ ok: true, added, total: candidates.length });
    } catch (err) {
        console.error('fetch-models error:', err);
        res.status(500).json({ error: err.message });
    }
});

const { KOTHA_ASSISTANT_SYSTEM_PROMPT } = require('./assistant_prompt');

// ---------- Routes (feature → model) ----------
const FEATURES = ['chat', 'assistant', 'embedding', 'wrapped', 'suggestions', 'compatibility'];

router.get('/routes', (req, res) => {
    const rows = db.prepare('SELECT * FROM routes').all();
    const map = {};
    for (const f of FEATURES) {
        const found = rows.find(r => r.feature === f);
        if (found) {
            map[f] = found;
        } else {
            map[f] = {
                feature: f,
                primary_model_id: null,
                fallback_model_id: null,
                fallback_model_id_2: null,
                fallback_model_id_3: null, fallback_model_id_4: null, fallback_model_id_5: null,
                system_prompt: f === 'assistant' ? KOTHA_ASSISTANT_SYSTEM_PROMPT : null,
                max_tokens: 1024,
                temperature: 0.7,
            };
        }
    }
    res.json(map);
});

router.put('/routes/:feature', (req, res) => {
    const feature = req.params.feature;
    if (!FEATURES.includes(feature)) return res.status(400).json({ error: 'bad feature' });
    const { primary_model_id, fallback_model_id, fallback_model_id_2, fallback_model_id_3, fallback_model_id_4, fallback_model_id_5, system_prompt, max_tokens, temperature } = req.body || {};
    const parsedMaxTokens = Math.min(32768, Math.max(64, Number(max_tokens) || 1024));
    const parsedTemp = Number.isFinite(Number(temperature)) ? Math.min(2, Math.max(0, Number(temperature))) : 0.7;
    try {
        db.prepare(
            `INSERT INTO routes (feature, primary_model_id, fallback_model_id, fallback_model_id_2, fallback_model_id_3, fallback_model_id_4, fallback_model_id_5, system_prompt, max_tokens, temperature)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(feature) DO UPDATE SET
               primary_model_id=excluded.primary_model_id,
               fallback_model_id=excluded.fallback_model_id,
               fallback_model_id_2=excluded.fallback_model_id_2,
               fallback_model_id_3=excluded.fallback_model_id_3,
               fallback_model_id_4=excluded.fallback_model_id_4,
               fallback_model_id_5=excluded.fallback_model_id_5,
               system_prompt=excluded.system_prompt,
               max_tokens=excluded.max_tokens,
               temperature=excluded.temperature`
        ).run(
            feature,
            primary_model_id || null,
            fallback_model_id || null,
            fallback_model_id_2 || null,
            fallback_model_id_3 || null,
            fallback_model_id_4 || null,
            fallback_model_id_5 || null,
            system_prompt || null,
            parsedMaxTokens,
            parsedTemp
        );
        res.json({ ok: true });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// ---------- Settings ----------
router.get('/settings', (req, res) => {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    const obj = {};
    for (const r of rows) {
        if (SETTINGS_ALLOWLIST.has(r.key)) obj[r.key] = r.value;
    }
    res.json(obj);
});

router.put('/settings', (req, res) => {
    const updates = req.body || {};
    for (const [k, v] of Object.entries(updates)) {
        if (!SETTINGS_ALLOWLIST.has(k)) continue;
        const num = Number(v);
        if (!Number.isFinite(num) || num < 0) {
            return res.status(400).json({ error: `Invalid numeric value for ${k}` });
        }
        setSetting(k, String(num));
    }
    res.json({ ok: true });
});

// ---------- Real-Time Telemetry Snapshot ----------
router.get('/realtime/snapshot', (req, res) => {
    try {
        const presence = typeof req.app?.locals?.getPresenceSnapshot === 'function'
            ? req.app.locals.getPresenceSnapshot()
            : { onlineUserIds: [], onlineGuestIds: [], onlineUsersCount: 0, onlineGuestsCount: 0, totalLive: 0 };
        const todayMs = getIstDayStartMs(0);
        const liveThreshold = Date.now() - (5 * 60 * 1000);

        const summary = memoGet('rt_summary', 4000, () => {
            const todayCost = db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_log WHERE created_at >= ?').get(todayMs).c;
            const totalCost = db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_log').get().c;
            const totalCalls = db.prepare('SELECT COUNT(*) AS n FROM usage_log').get().n;
            const dailyCap = Number(getSetting('daily_spend_cap_usd', '5'));
            const revRows = db.prepare("SELECT COALESCE(UPPER(currency), 'USD') AS cur, COALESCE(SUM(amount), 0) AS amt FROM payments WHERE status IN ('success', 'captured', 'succeeded') GROUP BY UPPER(currency)").all();
            let revenueUsd = 0, revenueInr = 0;
            for (const r of revRows) {
                if (r.cur === 'INR') revenueInr += r.amt / 100;
                else revenueUsd += r.amt / 100;
            }
            const totalRevenue = revenueUsd + (revenueInr / 84);
            const liveAnalytics = db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM analytics_sessions WHERE last_active >= ?').get(liveThreshold).c;
            const todayViews = db.prepare("SELECT COUNT(*) as c FROM analytics_events WHERE event_type = 'page_view' AND created_at >= ?").get(todayMs).c;
            const registeredCount = db.prepare("SELECT COUNT(*) AS n FROM users WHERE id > 0 AND plan != 'guest' AND LOWER(email) != 'guest@onlinekotha.com'").get().n;
            const guestsCount = db.prepare("SELECT COUNT(*) AS n FROM guest_sessions").get().n;
            return {
                todayCost, totalCost, totalCalls, dailyCap,
                totalRevenue, revenueUsd, revenueInr,
                liveAnalytics, todayViews, registeredCount, guestsCount,
            };
        });

        const effectiveLive = Math.max(summary.liveAnalytics || 0, presence.totalLive || 0);
        res.json({ ok: true, presence, ...summary, liveVisitors: effectiveLive, ts: Date.now() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ---------- Users + Usage ----------
router.get('/users', (req, res) => {
    try {
        const activeImpersonateUid = req.cookies && req.cookies.admin_impersonate_uid;
        const typeFilter = req.query.type || 'all';

        const base = memoGet('admin_users_base', 3000, () => {
            const users = db.prepare(
                `SELECT u.id, u.email, u.plan, u.trial_expires_at, u.created_at, u.is_admin,
                        COALESCE(u.is_suspended, 0) AS is_suspended,
                        u.google_id, u.display_name, u.avatar_url, u.ip_address, u.country, u.last_active_at,
                        u.phone, u.phone_country_code, u.admin_inspected_at,
                        (SELECT COUNT(*) FROM chats WHERE user_id = u.id AND COALESCE(deleted_by_user, 0) = 0) AS chat_count,
                        (SELECT COALESCE(SUM(cost_usd), 0) FROM usage_log WHERE user_id = u.id) AS total_cost
                 FROM users u
                 WHERE u.id > 0 AND u.plan != 'guest' AND LOWER(u.email) != 'guest@onlinekotha.com'`
            ).all();

            const guestChatCounts = new Map();
            for (const c of db.prepare(`SELECT guest_id, COUNT(*) AS c FROM chats WHERE guest_id IS NOT NULL AND guest_id != '' GROUP BY guest_id`).all()) {
                guestChatCounts.set(c.guest_id, c.c);
            }

            const guests = db.prepare(`
                SELECT id, ip AS ip_address, created_at, updated_at AS last_active_at, chats_imported, ai_messages_count, admin_inspected_at
                FROM guest_sessions
            `).all();

            const mappedGuests = guests.map(g => {
                let guestCountry = null;
                if (geoip && g.ip_address) {
                    try {
                        const geo = geoip.lookup(String(g.ip_address).replace(/^::ffff:/i, ''));
                        if (geo && geo.country) guestCountry = geo.country;
                    } catch (_) {}
                }
                return {
                    id: g.id,
                    email: 'Guest (' + String(g.id).substring(4, 12) + ')',
                    display_name: 'Guest User',
                    plan: 'guest',
                    is_admin: 0,
                    is_suspended: false,
                    google_id: null,
                    avatar_url: null,
                    ip_address: g.ip_address,
                    country: guestCountry,
                    phone: null,
                    phone_country_code: null,
                    trial_expires_at: null,
                    created_at: g.created_at,
                    last_active_at: g.last_active_at || g.created_at,
                    admin_inspected_at: g.admin_inspected_at || null,
                    chat_count: guestChatCounts.get(g.id) || 0,
                    ai_messages_count: g.ai_messages_count || 0,
                    total_cost: 0,
                    is_guest: true,
                };
            });

            return { users, mappedGuests };
        });

        const isRealUserOnline = req.app.locals.isRealUserOnline;
        const isGuestOnline = req.app.locals.isGuestOnline;
        const onlineUsersMap = req.app.locals.onlineUsers;

        function checkUserOnline(id) {
            if (typeof isRealUserOnline === 'function') return Boolean(isRealUserOnline(id));
            const s = onlineUsersMap && (onlineUsersMap.get(id) || onlineUsersMap.get(Number(id)));
            return Boolean(s && s.size > 0);
        }

        const users = base.users.map(u => ({
            ...u,
            is_guest: false,
            is_suspended: Boolean(u.is_suspended),
            total_cost: Number(u.total_cost || 0),
            is_being_inspected: Boolean(activeImpersonateUid && String(activeImpersonateUid) === String(u.id)),
            is_online: checkUserOnline(u.id),
        }));

        const guestUsers = base.mappedGuests.map(g => ({
            ...g,
            is_being_inspected: Boolean(activeImpersonateUid && String(activeImpersonateUid) === String(g.id)),
            is_online: typeof isGuestOnline === 'function' ? Boolean(isGuestOnline(g.id)) : false,
        }));

        function parseTs(v) {
            if (!v) return 0;
            if (typeof v === 'number') return v;
            const n = Number(v);
            if (!isNaN(n) && n > 0) return n;
            const p = Date.parse(v);
            return isNaN(p) ? 0 : p;
        }

        let rows;
        if (typeFilter === 'registered') rows = users;
        else if (typeFilter === 'guests') rows = guestUsers;
        else rows = [...users, ...guestUsers];

        rows.sort((a, b) => {
            if (a.is_online !== b.is_online) return a.is_online ? -1 : 1;
            const dCreated = parseTs(b.created_at) - parseTs(a.created_at);
            if (dCreated !== 0) return dCreated;
            const dActive = parseTs(b.last_active_at) - parseTs(a.last_active_at);
            if (dActive !== 0) return dActive;
            return String(b.id || '').localeCompare(String(a.id || ''));
        });

        res.json(rows);
    } catch (err) {
        console.error('GET /users error:', err);
        res.status(500).json({ error: 'Failed to load users' });
    }
});

// Safe strictly owner-scoped chat folder resolution (zero cross-user leakage or blind renames)
function resolveChatDir(userIdOrGuestId, chat) {
    if (!chat || !chat.folder_name) return null;
    const candidates = [
        path.join(SRC_DIR, `u_${userIdOrGuestId}`, chat.folder_name),
        chat.user_id && chat.user_id > 0 ? path.join(SRC_DIR, `u_${chat.user_id}`, chat.folder_name) : null,
        chat.guest_id ? path.join(SRC_DIR, `u_${chat.guest_id}`, chat.folder_name) : null,
    ].filter(Boolean);

    for (const dir of candidates) {
        if (fs.existsSync(dir)) return dir;
    }

    // Exact cleaned folder match strictly inside target user/guest's own dir
    const ownParents = [
        path.join(SRC_DIR, `u_${userIdOrGuestId}`),
        chat.user_id && chat.user_id > 0 ? path.join(SRC_DIR, `u_${chat.user_id}`) : null,
        chat.guest_id ? path.join(SRC_DIR, `u_${chat.guest_id}`) : null,
    ].filter(Boolean);

    const targetClean = String(chat.folder_name).toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const parent of ownParents) {
        if (!fs.existsSync(parent)) continue;
        try {
            const subdirs = fs.readdirSync(parent, { withFileTypes: true }).filter(d => d.isDirectory());
            for (const sub of subdirs) {
                if (sub.name.toLowerCase().replace(/[^a-z0-9]/g, '') === targetClean) {
                    return path.join(parent, sub.name);
                }
            }
        } catch (_) {}
    }

    return candidates[0];
}

// Helper to get folder size (bounded depth + 15s short cache to avoid blocking event loop)
function computeDirSize(dirPath, depth = 0) {
    if (!dirPath || depth > 4 || !fs.existsSync(dirPath)) return 0;
    let totalSize = 0;
    try {
        const stat = fs.statSync(dirPath);
        if (!stat.isDirectory()) return stat.size;
        const files = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const file of files) {
            const fullPath = path.join(dirPath, file.name);
            if (file.isDirectory()) {
                totalSize += computeDirSize(fullPath, depth + 1);
            } else {
                try { totalSize += fs.statSync(fullPath).size; } catch (_) {}
            }
        }
    } catch (_) {}
    return totalSize;
}

function getFolderSize(dirPath) {
    if (!dirPath) return 0;
    return memoGet(`dirsize:${dirPath}`, 15000, () => computeDirSize(dirPath, 0));
}

// Get user's chats list
router.get('/users/:id/chats', (req, res) => {
    try {
        const idParam = req.params.id;
        const isGuest = typeof idParam === 'string' && idParam.startsWith('gst_');
        let chats = [];
        let userId = idParam;
        
        if (isGuest) {
            chats = db.prepare(`
                SELECT c.id, c.user_id, c.guest_id, c.folder_name, c.display_name, c.message_count, c.created_at, c.deleted_by_user,
                       u.email AS claimed_by_email, u.display_name AS claimed_by_name
                FROM chats c
                LEFT JOIN users u ON u.id = c.user_id AND c.user_id > 0
                WHERE c.guest_id = ?
                ORDER BY c.created_at DESC
            `).all(idParam);
        } else {
            userId = Number(idParam);
            const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
            if (!user) return res.status(404).json({ error: 'User not found' });
            chats = db.prepare(
                'SELECT id, user_id, guest_id, folder_name, display_name, message_count, created_at, deleted_by_user FROM chats WHERE user_id = ? ORDER BY created_at DESC'
            ).all(userId);
        }
        
        const chatsWithSize = chats.map(chat => {
            const chatDir = resolveChatDir(req.params.id, chat);
            chat.size_bytes = getFolderSize(chatDir);
            return chat;
        });

        res.json(chatsWithSize);
    } catch (err) {
        console.error(`Error fetching chats for ${req.params.id}:`, err);
        res.status(500).json({ error: err.message });
    }
});

// Restore a deleted chat
router.patch('/users/:id/chats/:chatId/restore', (req, res) => {
    const idParam = req.params.id;
    const isGuest = typeof idParam === 'string' && idParam.startsWith('gst_');
    const chatId = Number(req.params.chatId);
    
    const info = isGuest 
        ? db.prepare('UPDATE chats SET deleted_by_user = 0 WHERE id = ? AND guest_id = ?').run(chatId, idParam)
        : db.prepare('UPDATE chats SET deleted_by_user = 0 WHERE id = ? AND user_id = ?').run(chatId, Number(idParam));
    
    if (info.changes === 0) return res.status(404).json({ error: 'Chat not found' });
    res.json({ ok: true });
});

// Permanently delete a user's chat (files + DB)
router.delete('/users/:id/chats/:chatId', (req, res) => {
    try {
        const idParam = req.params.id;
        const isGuest = typeof idParam === 'string' && idParam.startsWith('gst_');
        const chatId = Number(req.params.chatId);
        
        const chat = isGuest
            ? db.prepare('SELECT * FROM chats WHERE id = ? AND guest_id = ?').get(chatId, idParam)
            : db.prepare('SELECT * FROM chats WHERE id = ? AND user_id = ?').get(chatId, Number(idParam));
        if (!chat) return res.status(404).json({ error: 'Chat not found' });

        // Remove files from disk
        const chatDir = resolveChatDir(idParam, chat);
        try {
            if (chatDir && fs.existsSync(chatDir)) {
                fs.rmSync(chatDir, { recursive: true, force: true });
            }
        } catch (e) {
            console.error('Error removing chat dir:', e.message);
        }

        // Remove AI conversations + chat record atomically
        const removeChatTx = db.transaction(() => {
            if (isGuest) {
                const convs = db.prepare('SELECT id FROM conversations WHERE guest_id = ? AND chat_folder = ?').all(idParam, chat.folder_name);
                for (const c of convs) {
                    db.prepare('DELETE FROM conv_messages WHERE conversation_id = ?').run(c.id);
                }
                db.prepare('DELETE FROM conversations WHERE guest_id = ? AND chat_folder = ?').run(idParam, chat.folder_name);
            } else {
                const userId = Number(idParam);
                const convs = db.prepare('SELECT id FROM conversations WHERE user_id = ? AND chat_folder = ?').all(userId, chat.folder_name);
                for (const c of convs) {
                    db.prepare('DELETE FROM conv_messages WHERE conversation_id = ?').run(c.id);
                }
                db.prepare('DELETE FROM conversations WHERE user_id = ? AND chat_folder = ?').run(userId, chat.folder_name);
            }
            db.prepare('DELETE FROM chats WHERE id = ?').run(chatId);
        });
        removeChatTx();
        invalidateAdminCache();
        res.json({ ok: true });
    } catch (err) {
        console.error(`Error deleting chat:`, err);
        res.status(500).json({ error: err.message });
    }
});

// Download a user's chat folder as zip
router.get('/users/:id/chats/:chatId/download', (req, res) => {
    const idParam = req.params.id;
    const isGuest = typeof idParam === 'string' && idParam.startsWith('gst_');
    const chatId = Number(req.params.chatId);
    
    const chat = isGuest
        ? db.prepare('SELECT * FROM chats WHERE id = ? AND guest_id = ?').get(chatId, idParam)
        : db.prepare('SELECT * FROM chats WHERE id = ? AND user_id = ?').get(chatId, Number(idParam));
    if (!chat) return res.status(404).json({ error: 'Chat not found in database' });

    const chatDir = resolveChatDir(idParam, chat);
    if (!chatDir || !fs.existsSync(chatDir)) return res.status(404).json({ error: 'Chat folder not found on disk' });

    const safeName = ((chat.display_name || chat.folder_name || 'chat').replace(/[^a-zA-Z0-9_\-]/g, '_')) || 'chat_export';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.zip"`);

    const archive = archiver('zip', { zlib: { level: 5 } });
    req.on('close', () => { try { archive.abort(); } catch (_) {} });
    archive.on('error', (err) => { 
        console.error('Archiver error:', err);
        if (!res.headersSent) res.status(500).end(); 
    });
    archive.pipe(res);
    archive.directory(chatDir, safeName);
    archive.finalize();
});

// Get a user's chat messages for built-in Admin Chat Viewer (paginated)
router.get('/users/:id/chats/:chatId/messages', async (req, res) => {
    const idParam = req.params.id;
    const isGuest = typeof idParam === 'string' && idParam.startsWith('gst_');
    const chatId = Number(req.params.chatId);
    if (!Number.isInteger(chatId) || chatId <= 0) return res.status(400).json({ error: 'Invalid chat id' });

    const chat = isGuest
        ? db.prepare('SELECT * FROM chats WHERE id = ? AND guest_id = ?').get(chatId, idParam)
        : db.prepare('SELECT * FROM chats WHERE id = ? AND user_id = ?').get(chatId, Number(idParam));
    if (!chat) return res.status(404).json({ error: 'Chat not found' });

    const chatDir = resolveChatDir(idParam, chat);
    if (!chatDir || !fs.existsSync(chatDir)) return res.status(404).json({ error: 'Chat folder not found on disk' });

    try {
        const result = await getMessages(chatDir);
        const total = result.messages.length;
        if (req.query.all === '1') {
            return res.json(result.messages);
        }
        const limit = Math.min(500, Math.max(20, Number(req.query.limit) || 150));
        const page = Math.max(1, Number(req.query.page) || 1);
        const end = Math.max(0, total - ((page - 1) * limit));
        const start = Math.max(0, end - limit);
        const slice = result.messages.slice(start, end);
        res.json({
            ok: true,
            chat: {
                id: chat.id,
                display_name: chat.display_name || chat.folder_name,
                folder_name: chat.folder_name,
                participants: result.participants || [],
                isGroup: Boolean(result.isGroup),
            },
            total,
            page,
            limit,
            hasMore: start > 0,
            messages: slice,
        });
    } catch (err) {
        if (err.code === 'NO_CHAT_FILE') return res.status(404).json({ error: 'Chat file not found' });
        res.status(500).json({ error: err.message });
    }
});

// ---------- Impersonation ----------
router.get('/impersonate/start', (req, res) => {
    const uid = req.query.uid;
    const chat = req.query.chat || '';
    if (!uid) return res.status(400).send('UID required');

    const isGuestTarget = String(uid).startsWith('gst_');
    if (isGuestTarget) {
        const guest = db.prepare('SELECT id FROM guest_sessions WHERE id = ?').get(String(uid));
        if (!guest) return res.status(404).send('Guest session not found');
    } else {
        const numUid = Number(uid);
        if (!Number.isInteger(numUid) || numUid <= 0) return res.status(400).send('Invalid UID');
        const userRow = db.prepare('SELECT id FROM users WHERE id = ?').get(numUid);
        if (!userRow) return res.status(404).send('User not found');
    }

    const IS_PROD = process.env.NODE_ENV === 'production' || (process.env.PUBLIC_BASE_URL || '').includes('onlinekotha.com');
    res.cookie('admin_impersonate_uid', String(uid), {
        httpOnly: true,
        sameSite: 'lax',
        secure: IS_PROD,
        path: '/'
    });

    const now = Date.now();
    try {
        if (isGuestTarget) {
            db.prepare('UPDATE guest_sessions SET admin_inspected_at = ? WHERE id = ?').run(now, String(uid));
            res.cookie('kotha_guest_id', String(uid), {
                maxAge: 365 * 24 * 60 * 60 * 1000,
                httpOnly: false,
                sameSite: 'lax',
                path: '/',
                ...(IS_PROD && { secure: true }),
            });
        } else {
            db.prepare('UPDATE users SET admin_inspected_at = ? WHERE id = ?').run(now, Number(uid));
            res.clearCookie('kotha_guest_id', { path: '/' });
        }
    } catch (e) {}

    let targetChat = chat;
    if (!targetChat) {
        try {
            const row = isGuestTarget
                ? db.prepare('SELECT folder_name FROM chats WHERE guest_id = ? ORDER BY created_at DESC LIMIT 1').get(String(uid))
                : db.prepare('SELECT folder_name FROM chats WHERE user_id = ? AND COALESCE(deleted_by_user, 0) = 0 ORDER BY created_at DESC LIMIT 1').get(Number(uid));
            if (row && row.folder_name) targetChat = row.folder_name;
        } catch (e) {}
    }
    invalidateAdminCache();

    if (targetChat) {
        res.redirect(`/app?chat=${encodeURIComponent(targetChat)}`);
    } else {
        res.redirect('/app');
    }
});

router.get('/impersonate/stop', (req, res) => {
    res.clearCookie('admin_impersonate_uid', { path: '/' });
    res.clearCookie('kotha_guest_id', { path: '/' });
    res.redirect('/admin.html');
});

router.post('/impersonate/toggle-ai', (req, res) => {
    const { conversationId, paused } = req.body;
    if (!conversationId) return res.status(400).json({ error: 'conversationId required' });
    try {
        db.prepare('UPDATE conversations SET ai_paused = ? WHERE id = ?').run(paused ? 1 : 0, conversationId);
        res.json({ success: true, ai_paused: paused });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});



// ---------- Manage user plan / trial ----------
router.patch('/users/:id/plan', (req, res) => {
    if (String(req.params.id).startsWith('gst_')) return res.status(400).json({ error: 'Cannot assign paid plan to a guest session' });
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user id' });
    const user = db.prepare('SELECT id, plan, trial_expires_at FROM users WHERE id = ?').get(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const { plan, trial_extends_hours, trial_expires_at } = req.body || {};
    const fields = [];
    const values = [];

    if (plan) {
        const cleanPlan = plan === 'pro' ? 'paid' : plan;
        if (!['free', 'trial', 'paid'].includes(cleanPlan)) {
            return res.status(400).json({ error: 'Invalid plan (expected free, trial, or paid)' });
        }
        fields.push('plan = ?');
        values.push(cleanPlan);
        if (cleanPlan === 'free') {
            fields.push('plan_renews_at = NULL', 'subscription_status = NULL', 'cancel_at_period_end = 0');
        }
    }

    if (trial_expires_at !== undefined) {
        if (trial_expires_at === null || trial_expires_at === '') {
            fields.push('trial_expires_at = NULL');
        } else {
            const ts = Number(trial_expires_at);
            if (!Number.isFinite(ts) || ts <= 0) return res.status(400).json({ error: 'Invalid trial_expires_at' });
            fields.push('trial_expires_at = ?');
            values.push(ts);
        }
    } else if (trial_extends_hours !== undefined && trial_extends_hours !== null && trial_extends_hours !== '') {
        const hrs = Number(trial_extends_hours);
        if (!Number.isFinite(hrs) || hrs <= 0) return res.status(400).json({ error: 'trial_extends_hours must be > 0' });
        const base = (user.trial_expires_at && user.trial_expires_at > Date.now())
            ? user.trial_expires_at
            : Date.now();
        fields.push('trial_expires_at = ?');
        values.push(base + hrs * 3600000);
    }

    if (!fields.length) return res.status(400).json({ error: 'Provide plan or trial_extends_hours' });

    values.push(userId);
    db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    invalidateAdminCache();

    const updated = db.prepare('SELECT id, email, plan, trial_expires_at FROM users WHERE id = ?').get(userId);
    if (typeof req.app?.locals?.emitAdminEvent === 'function') {
        req.app.locals.emitAdminEvent('admin:activity', { action: 'plan_updated', userId, plan: updated.plan });
    }
    res.json({ ok: true, user: updated });
});

// Delete user account + all data
router.delete('/users/:id', (req, res) => {
    const idParam = req.params.id;
    const isGuest = typeof idParam === 'string' && idParam.startsWith('gst_');

    if (isGuest) {
        const uDir = path.join(SRC_DIR, `u_${idParam}`);
        if (fs.existsSync(uDir)) {
            try { fs.rmSync(uDir, { recursive: true, force: true }); } catch (e) {}
        }
        const delGuestTx = db.transaction(() => {
            db.prepare('DELETE FROM conv_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE guest_id = ?)').run(idParam);
            db.prepare('DELETE FROM conversations WHERE guest_id = ?').run(idParam);
            db.prepare('DELETE FROM kotha_assistant_messages WHERE guest_id = ?').run(idParam);
            db.prepare('DELETE FROM chats WHERE guest_id = ?').run(idParam);
            db.prepare('DELETE FROM guest_sessions WHERE id = ?').run(idParam);
        });
        delGuestTx();
        if (typeof req.app?.locals?.disconnectUserSockets === 'function') req.app.locals.disconnectUserSockets(idParam);
        invalidateAdminCache();
        return res.json({ ok: true });
    }

    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user id' });
    const user = db.prepare('SELECT id, email, is_admin FROM users WHERE id = ?').get(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.id === resolveAdminActorId(req) || user.id === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });

    const claimedGuestIds = db.prepare('SELECT DISTINCT guest_id FROM chats WHERE user_id = ? AND guest_id IS NOT NULL AND guest_id != ""').all(userId).map(r => r.guest_id);

    const delUserTx = db.transaction(() => {
        db.prepare('DELETE FROM usage_log WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM kotha_assistant_messages WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM conv_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)').run(userId);
        db.prepare('DELETE FROM conversations WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM chats WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM dm_messages WHERE conv_id IN (SELECT id FROM dm_conversations WHERE user_a = ? OR user_b = ?)').run(userId, userId);
        db.prepare('DELETE FROM dm_conversations WHERE user_a = ? OR user_b = ?').run(userId, userId);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    });
    delUserTx();

    const uDir = path.join(SRC_DIR, `u_${userId}`);
    if (fs.existsSync(uDir)) { try { fs.rmSync(uDir, { recursive: true, force: true }); } catch (_) {} }
    for (const gid of claimedGuestIds) {
        const gDir = path.join(SRC_DIR, `u_${gid}`);
        const stillUsed = db.prepare('SELECT COUNT(*) AS c FROM chats WHERE guest_id = ?').get(gid)?.c || 0;
        if (!stillUsed && fs.existsSync(gDir)) { try { fs.rmSync(gDir, { recursive: true, force: true }); } catch (_) {} }
    }

    if (typeof req.app?.locals?.disconnectUserSockets === 'function') req.app.locals.disconnectUserSockets(userId);
    invalidateAdminCache();
    res.json({ ok: true });
});

// Purge empty inactive guest sessions (never deletes sessions active in last 15 min or with assistant/chat activity)
router.post('/purge-guests', (req, res) => {
    try {
        const staleBefore = Date.now() - (15 * 60 * 1000);
        const emptyGuests = db.prepare(`
            SELECT gs.id FROM guest_sessions gs
            WHERE COALESCE(gs.updated_at, gs.created_at, 0) < ?
              AND COALESCE(gs.ai_messages_count, 0) = 0
              AND NOT EXISTS (SELECT 1 FROM chats c WHERE c.guest_id = gs.id)
              AND NOT EXISTS (SELECT 1 FROM conversations cv WHERE cv.guest_id = gs.id)
              AND NOT EXISTS (SELECT 1 FROM kotha_assistant_messages ka WHERE ka.guest_id = gs.id)
        `).all(staleBefore);

        let deleted = 0;
        const delTx = db.transaction((list) => {
            for (const g of list) {
                db.prepare('DELETE FROM guest_sessions WHERE id = ?').run(g.id);
                deleted++;
            }
        });
        delTx(emptyGuests);

        for (const g of emptyGuests) {
            const uDir = path.join(SRC_DIR, `u_${g.id}`);
            if (fs.existsSync(uDir)) {
                try { fs.rmSync(uDir, { recursive: true, force: true }); } catch (_) {}
            }
        }
        invalidateAdminCache();
        res.json({ ok: true, deleted });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Purge spam accounts — strictly checks zero chats/AI/DMs/payments before deleting
router.post('/purge-spam', (req, res) => {
    const spam = db.prepare(`
        SELECT u.id FROM users u
        WHERE u.is_admin = 0
          AND u.google_id IS NULL
          AND LOWER(u.email) LIKE '%@example.com'
          AND NOT EXISTS (SELECT 1 FROM chats c WHERE c.user_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM conversations cv WHERE cv.user_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM dm_messages dm WHERE dm.sender_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id)
    `).all();

    const ids = spam.map(r => r.id);
    if (ids.length === 0) return res.json({ ok: true, deleted: 0 });

    const CHUNK = 200;
    const purgeChunk = db.transaction((chunk) => {
        const ph = chunk.map(() => '?').join(',');
        db.prepare(`DELETE FROM conv_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id IN (${ph}))`).run(...chunk);
        db.prepare(`DELETE FROM conversations WHERE user_id IN (${ph})`).run(...chunk);
        db.prepare(`DELETE FROM usage_log WHERE user_id IN (${ph})`).run(...chunk);
        db.prepare(`DELETE FROM chats WHERE user_id IN (${ph})`).run(...chunk);
        db.prepare(`DELETE FROM sessions WHERE user_id IN (${ph})`).run(...chunk);
        db.prepare(`DELETE FROM dm_messages WHERE conv_id IN (SELECT id FROM dm_conversations WHERE user_a IN (${ph}) OR user_b IN (${ph}))`).run(...chunk, ...chunk);
        db.prepare(`DELETE FROM dm_conversations WHERE user_a IN (${ph}) OR user_b IN (${ph})`).run(...chunk, ...chunk);
        db.prepare(`DELETE FROM users WHERE id IN (${ph})`).run(...chunk);
    });

    const deletedIds = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        try { purgeChunk(chunk); deletedIds.push(...chunk); } catch (e) { console.error('purge chunk failed:', e.message); }
    }

    for (const id of deletedIds) {
        const uDir = path.join(SRC_DIR, `u_${id}`);
        try { if (fs.existsSync(uDir)) fs.rmSync(uDir, { recursive: true, force: true }); } catch (_) {}
        if (typeof req.app?.locals?.disconnectUserSockets === 'function') req.app.locals.disconnectUserSockets(id);
    }

    invalidateAdminCache();
    res.json({ ok: true, deleted: deletedIds.length });
});

// ---------- Super Admin: User Suspension & Force Logout ----------
router.post('/users/:id/suspend', (req, res) => {
    const rawId = req.params.id;
    if (String(rawId).startsWith('gst_')) return res.status(400).json({ error: 'Cannot suspend guest account' });
    const userId = Number(rawId);
    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user id' });
    try {
        const user = db.prepare('SELECT id, is_admin, is_suspended FROM users WHERE id = ?').get(userId);
        if (!user) return res.status(404).json({ error: 'User not found' });
        if (user.is_admin) return res.status(400).json({ error: 'Cannot suspend admin account' });

        const newStatus = user.is_suspended ? 0 : 1;
        db.prepare('UPDATE users SET is_suspended = ? WHERE id = ?').run(newStatus, userId);
        if (newStatus === 1) {
            db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
            if (typeof req.app?.locals?.disconnectUserSockets === 'function') {
                req.app.locals.disconnectUserSockets(userId);
            }
        }
        invalidateAdminCache();
        if (typeof req.app?.locals?.emitAdminEvent === 'function') {
            req.app.locals.emitAdminEvent('admin:activity', { action: newStatus ? 'user_suspended' : 'user_unsuspended', userId });
        }
        res.json({ ok: true, is_suspended: Boolean(newStatus) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/users/:id/revoke-sessions', (req, res) => {
    const rawId = req.params.id;
    if (String(rawId).startsWith('gst_')) return res.status(400).json({ error: 'Cannot revoke sessions for guest' });
    const userId = Number(rawId);
    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user id' });
    try {
        const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
        if (!user) return res.status(404).json({ error: 'User not found' });
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
        if (typeof req.app?.locals?.disconnectUserSockets === 'function') {
            req.app.locals.disconnectUserSockets(userId);
        }
        invalidateAdminCache();
        res.json({ ok: true, message: 'All active sessions revoked' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ---------- AI Conversation Logs (Admin) ----------
router.get('/users/:id/conversations', (req, res) => {
    const rawId = req.params.id;
    const isGuest = String(rawId).startsWith('gst_');
    const sql = isGuest
        ? `SELECT c.id, c.chat_folder, c.title, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM conv_messages WHERE conversation_id = c.id) AS msg_count
           FROM conversations c WHERE c.guest_id = ? ORDER BY c.updated_at DESC`
        : `SELECT c.id, c.chat_folder, c.title, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM conv_messages WHERE conversation_id = c.id) AS msg_count
           FROM conversations c WHERE c.user_id = ? ORDER BY c.updated_at DESC`;
    const rawRows = db.prepare(sql).all(isGuest ? rawId : Number(rawId));
    const rows = rawRows.map(r => ({ ...r, type: 'chat_ai', is_assistant: false }));

    try {
        const asstCount = isGuest
            ? db.prepare('SELECT COUNT(*) as c, MAX(created_at) as last_at FROM kotha_assistant_messages WHERE guest_id = ?').get(rawId)
            : db.prepare('SELECT COUNT(*) as c, MAX(created_at) as last_at FROM kotha_assistant_messages WHERE user_id = ?').get(Number(rawId));
        if (asstCount && asstCount.c > 0) {
            rows.unshift({
                id: 'kotha_assistant',
                chat_folder: 'kotha_assistant',
                title: 'Kotha Assistant (Support & Inquiries)',
                created_at: asstCount.last_at || Date.now(),
                updated_at: asstCount.last_at || Date.now(),
                msg_count: asstCount.c,
                type: 'assistant_support',
                is_assistant: true
            });
        }
    } catch (e) {}

    res.json(rows);
});

router.get('/users/:id/conversations/:convId', (req, res) => {
    const rawId = req.params.id;
    const isGuest = String(rawId).startsWith('gst_');

    if (req.params.convId === 'kotha_assistant') {
        const msgs = isGuest
            ? db.prepare('SELECT id, role, text as content, created_at FROM kotha_assistant_messages WHERE guest_id = ? ORDER BY id ASC').all(rawId)
            : db.prepare('SELECT id, role, text as content, created_at FROM kotha_assistant_messages WHERE user_id = ? ORDER BY id ASC').all(Number(rawId));
        return res.json({
            id: 'kotha_assistant',
            chat_folder: 'kotha_assistant',
            title: 'Kotha Assistant (Support & Inquiries)',
            messages: msgs
        });
    }

    const convId = Number(req.params.convId);
    const conv = isGuest
        ? db.prepare('SELECT * FROM conversations WHERE id = ? AND guest_id = ?').get(convId, rawId)
        : db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(convId, Number(rawId));
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const msgs = db.prepare(
        'SELECT id, role, content, citations, created_at FROM conv_messages WHERE conversation_id = ? ORDER BY id'
    ).all(convId);
    res.json({ ...conv, messages: msgs });
});

// Delete single AI conversation
router.delete('/users/:id/conversations/:convId', (req, res) => {
    const rawId = req.params.id;
    const isGuest = String(rawId).startsWith('gst_');

    if (req.params.convId === 'kotha_assistant') {
        if (isGuest) {
            db.prepare('DELETE FROM kotha_assistant_messages WHERE guest_id = ?').run(rawId);
        } else {
            db.prepare('DELETE FROM kotha_assistant_messages WHERE user_id = ?').run(Number(rawId));
        }
        return res.json({ ok: true, deleted: 'kotha_assistant' });
    }

    const convId = Number(req.params.convId);
    const conv = isGuest
        ? db.prepare('SELECT id FROM conversations WHERE id = ? AND guest_id = ?').get(convId, rawId)
        : db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(convId, Number(rawId));
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    db.prepare('DELETE FROM conv_messages WHERE conversation_id = ?').run(conv.id);
    db.prepare('DELETE FROM conversations WHERE id = ?').run(conv.id);
    res.json({ ok: true, deleted: conv.id });
});

// Delete ALL AI conversations for a user
router.delete('/users/:id/conversations', (req, res) => {
    const rawId = req.params.id;
    const isGuest = String(rawId).startsWith('gst_');
    if (isGuest) {
        db.prepare('DELETE FROM conv_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE guest_id = ?)').run(rawId);
        db.prepare('DELETE FROM conversations WHERE guest_id = ?').run(rawId);
        db.prepare('DELETE FROM kotha_assistant_messages WHERE guest_id = ?').run(rawId);
    } else {
        const userId = Number(rawId);
        db.prepare('DELETE FROM conv_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)').run(userId);
        db.prepare('DELETE FROM conversations WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM kotha_assistant_messages WHERE user_id = ?').run(userId);
    }
    res.json({ ok: true, message: 'All AI conversations cleared for this user' });
});

router.get('/users/:id/conversations/:convId/download', (req, res) => {
    const rawId = req.params.id;
    const isGuest = String(rawId).startsWith('gst_');

    if (req.params.convId === 'kotha_assistant') {
        const msgs = isGuest
            ? db.prepare('SELECT role, text as content, created_at FROM kotha_assistant_messages WHERE guest_id = ? ORDER BY id ASC').all(rawId)
            : db.prepare('SELECT role, text as content, created_at FROM kotha_assistant_messages WHERE user_id = ? ORDER BY id ASC').all(Number(rawId));

        let log = `Kotha Assistant Conversation Log\n`;
        log += `User ID: ${rawId}\n`;
        log += `Chat: kotha_assistant\n`;
        log += `Generated: ${new Date().toISOString()}\n`;
        log += `${'='.repeat(50)}\n\n`;

        for (const m of msgs) {
            const time = new Date(m.created_at).toLocaleString();
            const label = m.role === 'user' ? 'USER' : 'KOTHA ASSISTANT';
            log += `[${time}] ${label}:\n${m.content}\n\n`;
        }

        const safeName = `assistant_log_user${rawId}`;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.txt"`);
        return res.send(log);
    }

    const convId = Number(req.params.convId);
    const conv = isGuest
        ? db.prepare('SELECT * FROM conversations WHERE id = ? AND guest_id = ?').get(convId, rawId)
        : db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(convId, Number(rawId));
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const msgs = db.prepare(
        'SELECT role, content, created_at FROM conv_messages WHERE conversation_id = ? ORDER BY id'
    ).all(convId);

    // Build readable text log
    let log = `AI Conversation Log\n`;
    log += `User ID: ${rawId}\n`;
    log += `Chat: ${conv.chat_folder}\n`;
    log += `Title: ${conv.title || 'Untitled'}\n`;
    log += `Created: ${new Date(conv.created_at).toISOString()}\n`;
    log += `${'='.repeat(50)}\n\n`;

    for (const m of msgs) {
        const time = new Date(m.created_at).toLocaleString();
        const label = m.role === 'user' ? 'USER' : 'AI';
        log += `[${time}] ${label}:\n${m.content}\n\n`;
    }

    const safeName = `ai_log_user${rawId}_conv${convId}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.txt"`);
    res.send(log);
});

// ─── DM Logs (government compliance / admin oversight) ────────────────────────

// List all DM conversations (paginated)
router.get('/dm/conversations', (req, res) => {
    try {
        const page  = Math.max(1, Number(req.query.page)  || 1);
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
        const offset = (page - 1) * limit;
        const search = (req.query.search || '').toLowerCase().trim();

        let rows, total;
        if (search) {
            const like = `%${search}%`;
            rows = db.prepare(`
                SELECT dc.id, dc.created_at,
                       ua.id AS user_a_id, ua.email AS user_a_email, ua.display_name AS user_a_name,
                       ub.id AS user_b_id, ub.email AS user_b_email, ub.display_name AS user_b_name,
                       (SELECT COUNT(*) FROM dm_messages WHERE conv_id = dc.id) AS msg_count,
                       (SELECT created_at FROM dm_messages WHERE conv_id = dc.id ORDER BY id DESC LIMIT 1) AS last_at
                FROM dm_conversations dc
                JOIN users ua ON ua.id = dc.user_a
                JOIN users ub ON ub.id = dc.user_b
                WHERE LOWER(ua.email) LIKE ? OR LOWER(ub.email) LIKE ?
                   OR LOWER(COALESCE(ua.display_name, '')) LIKE ? OR LOWER(COALESCE(ub.display_name, '')) LIKE ?
                ORDER BY last_at DESC NULLS LAST
                LIMIT ? OFFSET ?
            `).all(like, like, like, like, limit, offset);
            total = db.prepare(`
                SELECT COUNT(*) AS n FROM dm_conversations dc
                JOIN users ua ON ua.id = dc.user_a
                JOIN users ub ON ub.id = dc.user_b
                WHERE LOWER(ua.email) LIKE ? OR LOWER(ub.email) LIKE ?
                   OR LOWER(COALESCE(ua.display_name, '')) LIKE ? OR LOWER(COALESCE(ub.display_name, '')) LIKE ?
            `).get(like, like, like, like).n;
        } else {
            rows = db.prepare(`
                SELECT dc.id, dc.created_at,
                       ua.id AS user_a_id, ua.email AS user_a_email, ua.display_name AS user_a_name,
                       ub.id AS user_b_id, ub.email AS user_b_email, ub.display_name AS user_b_name,
                       (SELECT COUNT(*) FROM dm_messages WHERE conv_id = dc.id) AS msg_count,
                       (SELECT created_at FROM dm_messages WHERE conv_id = dc.id ORDER BY id DESC LIMIT 1) AS last_at
                FROM dm_conversations dc
                JOIN users ua ON ua.id = dc.user_a
                JOIN users ub ON ub.id = dc.user_b
                ORDER BY last_at DESC NULLS LAST
                LIMIT ? OFFSET ?
            `).all(limit, offset);
            total = db.prepare('SELECT COUNT(*) AS n FROM dm_conversations').get().n;
        }

        res.json({ rows, total, page, limit });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get messages in a DM conversation (bounded recent window up to 500 by default)
router.get('/dm/conversations/:id/messages', (req, res) => {
    try {
        const convId = Number(req.params.id);
        if (!Number.isInteger(convId) || convId <= 0) return res.status(400).json({ error: 'Invalid conversation id' });
        const conv = db.prepare(`
            SELECT dc.*,
                   ua.email AS user_a_email, ua.display_name AS user_a_name,
                   ub.email AS user_b_email, ub.display_name AS user_b_name
            FROM dm_conversations dc
            LEFT JOIN users ua ON ua.id = dc.user_a
            LEFT JOIN users ub ON ub.id = dc.user_b
            WHERE dc.id = ?
        `).get(convId);
        if (!conv) return res.status(404).json({ error: 'Conversation not found' });

        const limit = Math.min(500, Math.max(20, Number(req.query.limit) || 250));
        const msgs = db.prepare(`
            SELECT * FROM (
                SELECT dm.*, u.email AS sender_email, u.display_name AS sender_name
                FROM dm_messages dm
                LEFT JOIN users u ON u.id = dm.sender_id
                WHERE dm.conv_id = ?
                ORDER BY dm.created_at DESC
                LIMIT ?
            ) sub ORDER BY created_at ASC
        `).all(convId, limit);

        res.json({ conv, messages: msgs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Download DM conversation as plain text log
router.get('/dm/conversations/:id/download', (req, res) => {
    const convId = Number(req.params.id);
    const conv = db.prepare(`
        SELECT dc.*,
               ua.email AS user_a_email, COALESCE(ua.display_name, ua.email) AS user_a_name,
               ub.email AS user_b_email, COALESCE(ub.display_name, ub.email) AS user_b_name
        FROM dm_conversations dc
        JOIN users ua ON ua.id = dc.user_a
        JOIN users ub ON ub.id = dc.user_b
        WHERE dc.id = ?
    `).get(convId);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const msgs = db.prepare(`
        SELECT dm.*, COALESCE(u.display_name, u.email) AS sender_name, u.email AS sender_email
        FROM dm_messages dm
        JOIN users u ON u.id = dm.sender_id
        WHERE dm.conv_id = ?
        ORDER BY dm.created_at ASC
    `).all(convId);

    let log = `DM CONVERSATION LOG — KOTHA ADMIN EXPORT\n`;
    log += `Generated: ${new Date().toISOString()}\n`;
    log += `Conversation ID: ${convId}\n`;
    log += `Participants:\n`;
    log += `  - ${conv.user_a_name} <${conv.user_a_email}>\n`;
    log += `  - ${conv.user_b_name} <${conv.user_b_email}>\n`;
    log += `Started: ${new Date(conv.created_at).toISOString()}\n`;
    log += `Total messages: ${msgs.length}\n`;
    log += `${'='.repeat(60)}\n\n`;

    for (const m of msgs) {
        const time = new Date(m.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        log += `[${time} IST] ${m.sender_name} <${m.sender_email}>:\n`;
        if (m.media_url) {
            log += `[Attachment (${m.type || 'file'}): https://www.onlinekotha.com${m.media_url}]\n`;
        }
        if (m.body) {
            log += `${m.body}\n`;
        }
        log += `\n`;
    }

    const safeName = `dm_log_conv${convId}_${Date.now()}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.txt"`);
    res.send(log);
});

// Download ALL DM conversations as a single zip
router.get('/dm/export-all', (req, res) => {
    const convs = db.prepare(`
        SELECT dc.*,
               COALESCE(ua.email, 'user_' || dc.user_a) AS user_a_email, COALESCE(ua.display_name, ua.email, 'User A') AS user_a_name,
               COALESCE(ub.email, 'user_' || dc.user_b) AS user_b_email, COALESCE(ub.display_name, ub.email, 'User B') AS user_b_name
        FROM dm_conversations dc
        LEFT JOIN users ua ON ua.id = dc.user_a
        LEFT JOIN users ub ON ub.id = dc.user_b
    `).all();

    const msgs = db.prepare(`
        SELECT dm.*, COALESCE(u.display_name, u.email, 'Unknown') AS sender_name, COALESCE(u.email, '') AS sender_email
        FROM dm_messages dm
        LEFT JOIN users u ON u.id = dm.sender_id
        ORDER BY dm.conv_id ASC, dm.created_at ASC
    `).all();

    const msgMap = {};
    for (const m of msgs) {
        if (!msgMap[m.conv_id]) msgMap[m.conv_id] = [];
        msgMap[m.conv_id].push(m);
    }

    const baseHost = (process.env.PUBLIC_BASE_URL || 'https://www.onlinekotha.com').replace(/\/+$/, '');
    const safeName = `kotha_all_dms_export_${Date.now()}`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.zip"`);

    const archive = archiver('zip', { zlib: { level: 5 } });
    req.on('close', () => { try { archive.abort(); } catch (_) {} });
    archive.on('error', (err) => { 
        console.error('Archiver error:', err);
        if (!res.headersSent) res.status(500).end(); 
    });
    archive.pipe(res);

    for (const conv of convs) {
        const cMsgs = msgMap[conv.id] || [];
        let log = `DM CONVERSATION LOG — KOTHA ADMIN EXPORT\n`;
        log += `Generated: ${new Date().toISOString()}\n`;
        log += `Conversation ID: ${conv.id}\n`;
        log += `Participants:\n`;
        log += `  - ${conv.user_a_name} <${conv.user_a_email}>\n`;
        log += `  - ${conv.user_b_name} <${conv.user_b_email}>\n`;
        log += `Started: ${new Date(conv.created_at).toISOString()}\n`;
        log += `Total messages: ${cMsgs.length}\n`;
        log += `${'='.repeat(60)}\n\n`;

        for (const m of cMsgs) {
            const time = new Date(m.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
            log += `[${time} IST] ${m.sender_name} <${m.sender_email}>:\n`;
            if (m.media_url) {
                log += `[Attachment (${m.type || 'file'}): ${baseHost}${m.media_url}]\n`;
            }
            if (m.body) {
                log += `${m.body}\n`;
            }
            log += `\n`;
        }
        
        const safeEmailA = String(conv.user_a_email || 'a').split('@')[0].replace(/[^a-zA-Z0-9]/g, '') || 'a';
        const safeEmailB = String(conv.user_b_email || 'b').split('@')[0].replace(/[^a-zA-Z0-9]/g, '') || 'b';
        const fileName = `conv_${conv.id}_${safeEmailA}_${safeEmailB}.txt`;
        archive.append(log, { name: fileName });
    }

    archive.finalize();
});

router.get('/usage/summary', (req, res) => {
    const data = memoGet('usage_summary', 4000, () => {
        const todayMs = getIstDayStartMs(0);
        const todayCost = db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_log WHERE created_at >= ?').get(todayMs).c;
        const totalCost = db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_log').get().c;
        const totalCalls = db.prepare('SELECT COUNT(*) AS n FROM usage_log').get().n;
        const dailyCap = Number(getSetting('daily_spend_cap_usd', '5'));

        const revRows = db.prepare("SELECT COALESCE(UPPER(currency), 'USD') AS cur, COALESCE(SUM(amount), 0) AS amt FROM payments WHERE status IN ('success', 'captured', 'succeeded') GROUP BY UPPER(currency)").all();
        let revenueUsd = 0, revenueInr = 0;
        for (const r of revRows) {
            if (r.cur === 'INR') revenueInr += r.amt / 100;
            else revenueUsd += r.amt / 100;
        }
        const totalRevenue = revenueUsd + (revenueInr / 84);
        return { todayCost, totalCost, totalCalls, dailyCap, totalRevenue, revenueUsd, revenueInr };
    });

    res.json(data);
});

// ---------- Integrations (email / oauth / dodo) ----------
const INTEG_FIELD_ALIASES = {
    email: {
        smtp_host: 'smtp_host', host: 'smtp_host',
        smtp_port: 'smtp_port', port: 'smtp_port',
        smtp_secure: 'smtp_secure', secure: 'smtp_secure',
        smtp_user: 'smtp_user', user: 'smtp_user',
        smtp_pass: 'smtp_pass', pass: 'smtp_pass',
        email_from: 'email_from', from: 'email_from',
    },
    oauth: {
        google_client_id: 'google_client_id', client_id: 'google_client_id',
        google_client_secret: 'google_client_secret', client_secret: 'google_client_secret',
    },
    dodo: {
        api_key: 'api_key',
        product_id: 'product_id',
        monthly_product_id: 'monthly_product_id',
        webhook_secret: 'webhook_secret',
        mode: 'mode',
    },
};

router.get('/integrations', (req, res) => {
    try {
        const snap = integ.snapshot();
        res.json({
            ...snap,
            status: {
                email: email.configured(),
                dodo: Boolean(integ.get('integ.dodo.api_key') && integ.get('integ.dodo.webhook_secret') && (integ.get('integ.dodo.product_id') || integ.get('integ.dodo.monthly_product_id'))),
                google: oauth.configured(),
            },
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/integrations', (req, res) => {
    try {
        const body = req.body || {};
        const updates = {};
        const nulls = [];

        for (const section of ['email', 'oauth', 'dodo']) {
            if (!body[section] || typeof body[section] !== 'object') continue;
            const aliases = INTEG_FIELD_ALIASES[section];
            for (const [field, val] of Object.entries(body[section])) {
                const canonical = aliases[field];
                if (!canonical) continue;
                const key = `integ.${section}.${canonical}`;
                if (val === null || val === '') nulls.push(key);
                else updates[key] = typeof val === 'string' ? val.trim() : val;
            }
        }

        if (Object.keys(updates).length === 0 && nulls.length === 0) {
            return res.status(400).json({ error: 'No valid integration fields provided' });
        }

        integ.bulkUpdate(updates, nulls);
        email.resetTransporter();
        oauth.resetStrategy();

        res.json({
            ok: true,
            status: {
                email: email.configured(),
                dodo: Boolean(integ.get('integ.dodo.api_key') && integ.get('integ.dodo.webhook_secret') && (integ.get('integ.dodo.product_id') || integ.get('integ.dodo.monthly_product_id'))),
                google: oauth.configured(),
            },
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/integrations/test-email', async (req, res) => {
    try {
        const actorId = resolveAdminActorId(req);
        const adminRow = actorId ? db.prepare('SELECT email FROM users WHERE id = ?').get(actorId) : null;
        const to = String((req.body && req.body.to) || adminRow?.email || req.user.email || '').trim();
        if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
            return res.status(400).json({ ok: false, error: 'Valid recipient email required' });
        }
        const result = await email.testEmail(to);
        try {
            db.prepare('INSERT INTO email_logs (user_id, recipient_email, type, subject, status, error_message, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
              .run(actorId || null, to, 'test', 'Kotha Admin SMTP Test', result.ok ? 'sent' : 'failed', result.error || null, Date.now());
        } catch (_) {}
        res.json(result);
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

// ── Contact Messages ──
router.get('/contact-messages', (req, res) => {
    try {
        const limit = Math.min(500, Math.max(10, Number(req.query.limit) || 200));
        const messages = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT ?').all(limit);
        res.json({ ok: true, messages });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch contact messages' });
    }
});

router.post('/contact-messages/:id/resolve', (req, res) => {
    try {
        const { id } = req.params;
        const info = db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run('resolved', Number(id));
        if (info.changes === 0) return res.status(404).json({ error: 'Contact message not found' });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to resolve message' });
    }
});

router.delete('/contact-messages/:id', (req, res) => {
    try {
        const { id } = req.params;
        const info = db.prepare('DELETE FROM contact_messages WHERE id = ?').run(Number(id));
        if (info.changes === 0) return res.status(404).json({ error: 'Contact message not found' });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to delete message' });
    }
});

// ── Email Logs ──
router.get('/emails', (req, res) => {
    try {
        const limit = Math.min(500, Math.max(10, Number(req.query.limit) || 200));
        const search = String(req.query.search || '').trim().toLowerCase();
        const logs = search
            ? db.prepare(`
                SELECT el.*, u.email as user_email, u.display_name
                FROM email_logs el
                LEFT JOIN users u ON el.user_id = u.id
                WHERE LOWER(el.recipient_email) LIKE ? OR LOWER(COALESCE(el.subject, '')) LIKE ? OR LOWER(el.type) LIKE ?
                ORDER BY el.sent_at DESC
                LIMIT ?
            `).all(`%${search}%`, `%${search}%`, `%${search}%`, limit)
            : db.prepare(`
                SELECT el.*, u.email as user_email, u.display_name
                FROM email_logs el
                LEFT JOIN users u ON el.user_id = u.id
                ORDER BY el.sent_at DESC
                LIMIT ?
            `).all(limit);
        res.json({ ok: true, logs });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch email logs' });
    }
});

router.post('/emails/send', async (req, res) => {
    try {
        let { email: to, subject, bodyHtml } = req.body || {};
        to = String(to || '').trim();
        subject = String(subject || '').trim();
        bodyHtml = String(bodyHtml || '').trim();
        if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !bodyHtml) {
            return res.status(400).json({ error: 'Valid recipient email, subject, and body are required' });
        }

        let userId = null;
        const user = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(to);
        if (user) userId = user.id;

        const result = await email.sendManualEmail(to, userId, subject, bodyHtml);
        if (result.ok) {
            res.json({ ok: true, mode: result.mode, notConfigured: result.mode === 'console' });
        } else {
            res.status(500).json({ error: result.error });
        }
    } catch (err) {
        res.status(500).json({ error: 'Failed to send manual email' });
    }
});
// ─────────────────────────────────────────────
// Analytics APIs & Geographic / Duration Helpers
// ─────────────────────────────────────────────

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

function getCountryFlag(code) {
    if (!code || code === 'XX' || code === 'Unknown' || code === '—') return '🌐';
    const clean = String(code).trim().toUpperCase();
    if (clean.length !== 2) return '🌐';
    try {
        const codePoints = clean.split('').map(char => 127397 + char.charCodeAt(0));
        return String.fromCodePoint(...codePoints);
    } catch (e) {
        return '🌐';
    }
}

function resolveCountry(input) {
    if (!input || input === 'Unknown' || input === 'XX' || input === '—') {
        return { name: 'Unknown Location', flag: '🌐', code: 'XX' };
    }
    const clean = String(input).trim();
    if (clean.length === 2) {
        const code = clean.toUpperCase();
        try {
            const name = regionNames.of(code) || code;
            return { name, flag: getCountryFlag(code), code };
        } catch(e) {
            return { name: code === 'IN' ? 'India' : code, flag: getCountryFlag(code), code };
        }
    }
    const nameMap = { 
        'india': 'IN', 'united states': 'US', 'usa': 'US', 'united kingdom': 'GB', 'uk': 'GB',
        'germany': 'DE', 'canada': 'CA', 'australia': 'AU', 'pakistan': 'PK', 'bangladesh': 'BD',
        'uae': 'AE', 'united arab emirates': 'AE', 'singapore': 'SG', 'france': 'FR', 'netherlands': 'NL'
    };
    const code = nameMap[clean.toLowerCase()] || 'XX';
    return { name: clean, flag: getCountryFlag(code), code };
}

function formatDurationSec(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s === 0) return '0s (Bounce)';
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const remS = s % 60;
    if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
    const h = Math.floor(m / 60);
    const remM = m % 60;
    return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
}

router.get('/analytics/summary', (req, res) => {
    try {
        const liveThreshold = Date.now() - (5 * 60 * 1000); // 5 minutes
        const liveCount = db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM analytics_sessions WHERE last_active >= ?').get(liveThreshold).c;

        const popularPages = db.prepare(`
            SELECT page as path, COUNT(*) as views
            FROM analytics_events
            WHERE event_type = 'page_view' AND created_at >= ?
            GROUP BY page
            ORDER BY views DESC
            LIMIT 5
        `).all(Date.now() - (24 * 60 * 60 * 1000));

        const topReferrers = db.prepare(`
            SELECT referrer, COUNT(*) as visits
            FROM analytics_sessions
            WHERE start_time >= ?
            GROUP BY referrer
            ORDER BY visits DESC
            LIMIT 5
        `).all(Date.now() - (24 * 60 * 60 * 1000));

        const recentVisitors = db.prepare(`
            SELECT v.ip_address, v.country, e.page as path, s.referrer, e.created_at
            FROM analytics_events e
            JOIN analytics_visitors v ON e.visitor_id = v.visitor_id
            LEFT JOIN analytics_sessions s ON e.session_id = s.session_id
            ORDER BY e.created_at DESC
            LIMIT 10
        `).all();

        res.json({ liveCount, popularPages, topReferrers, recentVisitors });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch summary' });
    }
});

router.delete('/analytics/clear', (req, res) => {
    try {
        db.transaction(() => {
            db.prepare('DELETE FROM analytics_events').run();
            db.prepare('DELETE FROM analytics_sessions').run();
            db.prepare('DELETE FROM analytics_visitors').run();
        })();
        invalidateAdminCache();
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to clear analytics' });
    }
});

router.get('/analytics/overview', (req, res) => {
    try {
        const presence = typeof req.app?.locals?.getPresenceSnapshot === 'function'
            ? req.app.locals.getPresenceSnapshot()
            : { totalLive: 0 };
        const data = memoGet('analytics_overview', 5000, () => {
            const todayMs = getIstDayStartMs(0);
            const yesterdayMs = getIstDayStartMs(-1);
            const sevenDaysMs = getIstDayStartMs(-7);
            const fourteenDaysMs = getIstDayStartMs(-14);
            const liveThreshold = Date.now() - (5 * 60 * 1000);

            const totalVisitors = db.prepare('SELECT COUNT(*) as c FROM analytics_visitors').get().c;
            const totalPageViews = db.prepare("SELECT COUNT(*) as c FROM analytics_events WHERE event_type = 'page_view'").get().c;
            const analyticsSignups = db.prepare("SELECT COUNT(*) as c FROM analytics_events WHERE event_type = 'signup_completed'").get().c;
            const registeredUsersCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE id > 0 AND plan != 'guest' AND LOWER(email) != 'guest@onlinekotha.com'").get().c;
            const todayViews = db.prepare("SELECT COUNT(*) as c FROM analytics_events WHERE event_type = 'page_view' AND created_at >= ?").get(todayMs).c;
            const sessionLiveNow = db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM analytics_sessions WHERE last_active >= ?').get(liveThreshold).c;

            const todayVisitors = db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM analytics_sessions WHERE start_time >= ?').get(todayMs).c;
            const yesterdayVisitors = db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM analytics_sessions WHERE start_time >= ? AND start_time < ?').get(yesterdayMs, todayMs).c;
            const weekVisitors = db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM analytics_sessions WHERE start_time >= ?').get(sevenDaysMs).c;
            const prevWeekVisitors = db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM analytics_sessions WHERE start_time >= ? AND start_time < ?').get(fourteenDaysMs, sevenDaysMs).c;

            const avgDurationRow = db.prepare('SELECT ROUND(AVG(CASE WHEN last_active > start_time THEN (last_active - start_time) / 1000.0 ELSE 0 END)) as c FROM analytics_sessions').get();
            const avgDurationSec = avgDurationRow && avgDurationRow.c ? Math.round(avgDurationRow.c) : 0;

            const chatUploadersCount = db.prepare(`
                SELECT COUNT(DISTINCT CASE
                    WHEN user_id > 0 THEN 'u_' || user_id
                    WHEN guest_id IS NOT NULL AND guest_id != '' THEN 'g_' || guest_id
                    ELSE NULL
                END) AS c
                FROM chats
                WHERE COALESCE(deleted_by_user, 0) = 0
            `).get().c;

            const signedUpVisitorCount = db.prepare('SELECT COUNT(DISTINCT visitor_id) AS c FROM analytics_visitors WHERE user_id > 0').get().c;
            const funnelSignups = totalVisitors > 0 ? Math.max(signedUpVisitorCount, Math.min(analyticsSignups, totalVisitors)) : 0;
            const conversionRate = totalVisitors > 0
                ? `${Math.min(100, (funnelSignups / totalVisitors) * 100).toFixed(1)}%`
                : '0%';

            return {
                totalVisitors,
                totalPageViews,
                signups: Math.max(analyticsSignups, registeredUsersCount),
                todayViews,
                sessionLiveNow,
                todayVisitors,
                yesterdayVisitors,
                weekVisitors,
                prevWeekVisitors,
                avgDurationSec,
                formattedAvgDuration: formatDurationSec(avgDurationSec),
                chatUploadersCount,
                conversionRate,
            };
        });

        const liveNow = Math.max(data.sessionLiveNow || 0, presence.totalLive || 0);
        res.json({ ok: true, ...data, liveNow });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load analytics overview' });
    }
});

router.get('/analytics/activity', (req, res) => {
    try {
        const period = req.query.period === 'weekly' ? 'weekly' : 'daily';
        const data = memoGet(`analytics_activity:${period}`, 8000, () => {
            if (period === 'weekly') {
                const query = `
                    WITH session_stats AS (
                        SELECT 
                            strftime('%Y-W%W', (start_time + 19800000) / 1000, 'unixepoch') as week,
                            MIN(date((start_time + 19800000) / 1000, 'unixepoch')) as week_start,
                            MAX(date((start_time + 19800000) / 1000, 'unixepoch')) as week_end,
                            COUNT(DISTINCT visitor_id) as session_visitors,
                            COUNT(DISTINCT session_id) as total_sessions,
                            ROUND(AVG(CASE WHEN last_active > start_time THEN (last_active - start_time) / 1000.0 ELSE 0 END)) as avg_duration_sec
                        FROM analytics_sessions
                        GROUP BY week
                    ),
                    event_stats AS (
                        SELECT 
                            strftime('%Y-W%W', (created_at + 19800000) / 1000, 'unixepoch') as week,
                            MIN(date((created_at + 19800000) / 1000, 'unixepoch')) as ev_start,
                            MAX(date((created_at + 19800000) / 1000, 'unixepoch')) as ev_end,
                            COUNT(DISTINCT visitor_id) as event_visitors,
                            COUNT(CASE WHEN event_type = 'page_view' THEN 1 END) as page_views,
                            COUNT(CASE WHEN event_type = 'signup_completed' THEN 1 END) as signups
                        FROM analytics_events
                        GROUP BY week
                    )
                    SELECT 
                        COALESCE(s.week, e.week) as key,
                        COALESCE(s.week_start, e.ev_start) as week_start,
                        COALESCE(s.week_end, e.ev_end) as week_end,
                        COALESCE(s.session_visitors, e.event_visitors, 0) as unique_visitors,
                        COALESCE(e.page_views, 0) as page_views,
                        COALESCE(s.total_sessions, 0) as total_sessions,
                        COALESCE(s.avg_duration_sec, 0) as avg_duration_sec,
                        COALESCE(e.signups, 0) as signups
                    FROM session_stats s
                    LEFT JOIN event_stats e ON s.week = e.week
                    UNION
                    SELECT 
                        e.week as key,
                        COALESCE(s.week_start, e.ev_start) as week_start,
                        COALESCE(s.week_end, e.ev_end) as week_end,
                        COALESCE(s.session_visitors, e.event_visitors, 0) as unique_visitors,
                        COALESCE(e.page_views, 0) as page_views,
                        COALESCE(s.total_sessions, 0) as total_sessions,
                        COALESCE(s.avg_duration_sec, 0) as avg_duration_sec,
                        COALESCE(e.signups, 0) as signups
                    FROM event_stats e
                    LEFT JOIN session_stats s ON e.week = s.week
                    ORDER BY key DESC
                    LIMIT 8
                `;
                return db.prepare(query).all().map(r => ({
                    ...r,
                    label: `Week ${r.key ? r.key.split('-W')[1] : ''} (${r.week_start || ''} ~ ${r.week_end || ''})`,
                    avg_duration_sec: Math.round(r.avg_duration_sec || 0),
                    formatted_duration: formatDurationSec(r.avg_duration_sec)
                }));
            }

            const query = `
                WITH session_stats AS (
                    SELECT 
                        strftime('%Y-%m-%d', (start_time + 19800000) / 1000, 'unixepoch') as date,
                        COUNT(DISTINCT visitor_id) as session_visitors,
                        COUNT(DISTINCT session_id) as total_sessions,
                        ROUND(AVG(CASE WHEN last_active > start_time THEN (last_active - start_time) / 1000.0 ELSE 0 END)) as avg_duration_sec
                    FROM analytics_sessions
                    GROUP BY date
                ),
                event_stats AS (
                    SELECT 
                        strftime('%Y-%m-%d', (created_at + 19800000) / 1000, 'unixepoch') as date,
                        COUNT(DISTINCT visitor_id) as event_visitors,
                        COUNT(CASE WHEN event_type = 'page_view' THEN 1 END) as page_views,
                        COUNT(CASE WHEN event_type = 'signup_completed' THEN 1 END) as signups
                    FROM analytics_events
                    GROUP BY date
                )
                SELECT 
                    COALESCE(s.date, e.date) as key,
                    COALESCE(s.session_visitors, e.event_visitors, 0) as unique_visitors,
                    COALESCE(e.page_views, 0) as page_views,
                    COALESCE(s.total_sessions, 0) as total_sessions,
                    COALESCE(s.avg_duration_sec, 0) as avg_duration_sec,
                    COALESCE(e.signups, 0) as signups
                FROM session_stats s
                LEFT JOIN event_stats e ON s.date = e.date
                UNION
                SELECT 
                    e.date as key,
                    COALESCE(s.session_visitors, e.event_visitors, 0) as unique_visitors,
                    COALESCE(e.page_views, 0) as page_views,
                    COALESCE(s.total_sessions, 0) as total_sessions,
                    COALESCE(s.avg_duration_sec, 0) as avg_duration_sec,
                    COALESCE(e.signups, 0) as signups
                FROM event_stats e
                LEFT JOIN session_stats s ON e.date = s.date
                ORDER BY key DESC
                LIMIT 14
            `;
            const istOffset = 5.5 * 3600 * 1000;
            const todayStr = new Date(Date.now() + istOffset).toISOString().split('T')[0];
            const yestStr = new Date(Date.now() + istOffset - 86400000).toISOString().split('T')[0];
            return db.prepare(query).all().map(r => {
                let displayLabel = r.key;
                if (r.key === todayStr) displayLabel = `Today (${r.key})`;
                else if (r.key === yestStr) displayLabel = `Yesterday (${r.key})`;
                return {
                    ...r,
                    label: displayLabel,
                    avg_duration_sec: Math.round(r.avg_duration_sec || 0),
                    formatted_duration: formatDurationSec(r.avg_duration_sec)
                };
            });
        });
        res.json({ ok: true, period, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load activity' });
    }
});

router.get('/analytics/signups', (req, res) => {
    try {
        const query = `
            SELECT 
                u.id as user_id,
                u.email,
                u.display_name,
                u.created_at,
                u.country,
                u.ip_address,
                u.last_active_at,
                u.admin_inspected_at,
                (SELECT COUNT(*) FROM chats WHERE user_id = u.id) as chat_count,
                v.visitor_id,
                v.total_visits,
                v.total_page_views,
                v.device,
                v.browser,
                v.os,
                v.first_seen,
                v.last_seen,
                COALESCE(
                    (SELECT SUM(CASE WHEN last_active > start_time THEN (last_active - start_time) / 1000.0 ELSE 0 END) FROM analytics_sessions WHERE visitor_id = v.visitor_id),
                    0
                ) as active_duration_sec,
                (SELECT landing_page FROM analytics_sessions WHERE visitor_id = v.visitor_id ORDER BY start_time ASC LIMIT 1) as landing_page,
                (SELECT referrer FROM analytics_sessions WHERE visitor_id = v.visitor_id ORDER BY start_time ASC LIMIT 1) as referrer
            FROM users u
            LEFT JOIN analytics_visitors v ON v.user_id = u.id
            WHERE u.id > 0 AND u.plan != 'guest' AND LOWER(u.email) != 'guest@onlinekotha.com'
            GROUP BY u.id
            ORDER BY u.created_at DESC
            LIMIT 50
        `;
        const rows = db.prepare(query).all();
        const data = rows.map(r => {
            const countryInfo = resolveCountry(r.country);
            const durationSec = Math.round(r.active_duration_sec || 0);
            return {
                ...r,
                country_info: countryInfo,
                active_duration_sec: durationSec,
                formatted_duration: formatDurationSec(durationSec)
            };
        });
        res.json({ ok: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load signups analytics' });
    }
});

router.get('/analytics/chart', (req, res) => {
    try {
        const days = Math.min(90, Math.max(1, parseInt(req.query.days) || 30));
        const sinceMs = getIstDayStartMs(-(days - 1));
        const rows = db.prepare(`
            SELECT 
                strftime('%Y-%m-%d', (created_at + 19800000) / 1000, 'unixepoch') as date,
                COUNT(CASE WHEN event_type = 'page_view' THEN 1 END) as views,
                COUNT(DISTINCT visitor_id) as visitors,
                COUNT(CASE WHEN event_type = 'signup_completed' THEN 1 END) as signups
            FROM analytics_events
            WHERE created_at >= ?
            GROUP BY date
            ORDER BY date ASC
        `).all(sinceMs);

        const byDate = new Map(rows.map(r => [r.date, r]));
        const istOffset = 5.5 * 3600 * 1000;
        const data = [];
        for (let i = days - 1; i >= 0; i--) {
            const key = new Date(Date.now() + istOffset - i * 86400000).toISOString().split('T')[0];
            const found = byDate.get(key);
            data.push(found || { date: key, views: 0, visitors: 0, signups: 0 });
        }
        res.json({ ok: true, data });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load chart data' });
    }
});

router.get('/analytics/top-pages', (req, res) => {
    try {
        const totalAll = db.prepare("SELECT COUNT(*) as c FROM analytics_events WHERE event_type = 'page_view' AND page != '' AND page NOT LIKE '/admin%'").get().c || 1;
        const data = db.prepare(`
            SELECT page, COUNT(*) as views, COUNT(DISTINCT visitor_id) as visitors
            FROM analytics_events
            WHERE event_type = 'page_view' AND page != '' AND page NOT LIKE '/admin%'
            GROUP BY page
            ORDER BY views DESC
            LIMIT 10
        `).all();
        data.forEach(p => {
            p.percentage = Math.round((p.views / totalAll) * 100);
        });
        res.json({ ok: true, data, totalViews: totalAll });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load top pages' });
    }
});

router.get('/analytics/top-countries', (req, res) => {
    try {
        const totalAll = db.prepare("SELECT COUNT(*) as c FROM analytics_visitors WHERE country != 'Unknown' AND country IS NOT NULL AND country != ''").get().c || 1;
        const raw = db.prepare(`
            SELECT country, MAX(country_code) as country_code, COUNT(*) as visitors
            FROM analytics_visitors
            WHERE country != 'Unknown' AND country IS NOT NULL AND country != ''
            GROUP BY country
            ORDER BY visitors DESC
            LIMIT 15
        `).all();
        const data = raw.map(r => {
            const countryInfo = resolveCountry(r.country_code || r.country);
            return {
                country_raw: r.country,
                country_code: countryInfo.code,
                name: countryInfo.name,
                flag: countryInfo.flag,
                visitors: r.visitors,
                percentage: Math.round((r.visitors / totalAll) * 100)
            };
        });
        res.json({ ok: true, data, total: totalAll });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load top countries' });
    }
});

router.get('/analytics/visitors', (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(200, Math.max(10, parseInt(req.query.limit) || 50));
        const search = String(req.query.search || '').trim();
        const offset = (page - 1) * limit;

        let whereClause = '';
        const params = [];
        if (search) {
            whereClause = `
                WHERE v.ip_address LIKE ?
                   OR v.visitor_id LIKE ?
                   OR v.country LIKE ?
                   OR v.country_code LIKE ?
                   OR v.city LIKE ?
                   OR LOWER(COALESCE(u.email, '')) LIKE ?
            `;
            const like = `%${search}%`;
            params.push(like, like, like, like, like, like.toLowerCase());
        }

        const countQuery = `SELECT COUNT(*) as c FROM analytics_visitors v LEFT JOIN users u ON u.id = v.user_id ${whereClause}`;
        const total = db.prepare(countQuery).get(...params).c;

        const dataQuery = `
            SELECT 
                v.visitor_id, v.user_id, v.ip_address, v.country, v.country_code, v.city, v.device, v.browser, v.os, 
                v.first_seen, v.last_seen, v.total_visits, v.total_page_views,
                u.email AS user_email, u.display_name AS user_name,
                (SELECT COUNT(*) FROM chats WHERE user_id = u.id) AS chat_count
            FROM analytics_visitors v
            LEFT JOIN users u ON u.id = v.user_id
            ${whereClause} 
            ORDER BY v.last_seen DESC 
            LIMIT ? OFFSET ?
        `;
        const data = db.prepare(dataQuery).all(...params, limit, offset);

        if (data.length > 0) {
            const visitorIds = data.map(v => v.visitor_id);
            const placeholders = visitorIds.map(() => '?').join(',');
            const sessionQuery = `
                SELECT session_id, visitor_id, landing_page, referrer, utm_source, last_active, start_time
                FROM (
                    SELECT session_id, visitor_id, landing_page, referrer, utm_source, last_active, start_time,
                           ROW_NUMBER() OVER (PARTITION BY visitor_id ORDER BY last_active DESC, start_time DESC) AS rn
                    FROM analytics_sessions
                    WHERE visitor_id IN (${placeholders})
                ) ranked
                WHERE rn = 1
            `;
            const sessions = db.prepare(sessionQuery).all(...visitorIds);
            const sessionMap = {};
            sessions.forEach(s => { sessionMap[s.visitor_id] = s; });

            data.forEach(v => {
                v.latest_session = sessionMap[v.visitor_id] || null;
                v.is_blocked = firewall.isBlocked(v.ip_address);
                const durationSec = v.latest_session 
                    ? Math.max(0, Math.round((v.latest_session.last_active - v.latest_session.start_time) / 1000))
                    : 0;
                v.active_duration_sec = durationSec;
                v.formatted_duration = formatDurationSec(durationSec);
                v.country_info = resolveCountry(v.country_code || v.country);
            });
        }

        res.json({ ok: true, data, total, page, limit });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load visitors' });
    }
});

router.get('/analytics/visitor/:id', (req, res) => {
    try {
        const { id } = req.params;
        const visitor = db.prepare('SELECT * FROM analytics_visitors WHERE visitor_id = ?').get(id);
        if (!visitor) return res.status(404).json({ error: 'Visitor not found' });

        const events = db.prepare('SELECT * FROM analytics_events WHERE visitor_id = ? ORDER BY created_at DESC LIMIT 100').all(id);
        
        let user = null;
        if (visitor.user_id) {
            user = db.prepare('SELECT id, email, display_name FROM users WHERE id = ?').get(visitor.user_id);
        }

        res.json({ ok: true, visitor, events, user });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to load visitor timeline' });
    }
});

router.get('/analytics/export', (req, res) => {
    try {
        const query = `
            SELECT 
                datetime((first_seen + 19800000) / 1000, 'unixepoch') as "Date First Seen (IST)",
                visitor_id as "Visitor ID",
                user_id as "User ID",
                ip_address as "IP Address",
                country as "Country",
                city as "City",
                device as "Device",
                browser as "Browser",
                os as "OS",
                total_page_views as "Page Views"
            FROM analytics_visitors
            ORDER BY first_seen DESC
            LIMIT 5000
        `;
        const data = db.prepare(query).all();
        if (data.length === 0) return res.status(404).send('No data available');

        const safeCsvCell = (raw) => {
            let val = raw !== null && raw !== undefined ? String(raw) : '';
            if (/^[=+\-@\t\r]/.test(val)) val = `'${val}`;
            return `"${val.replace(/"/g, '""')}"`;
        };

        const headers = Object.keys(data[0]);
        const csvRows = [headers.map(safeCsvCell).join(',')];
        data.forEach(row => {
            csvRows.push(headers.map(h => safeCsvCell(row[h])).join(','));
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="visitors_export.csv"');
        res.send(csvRows.join('\n'));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to export CSV' });
    }
});

// ---------- Super Admin: IP Firewall & Traffic Inspector ----------
router.get('/firewall/ips', (req, res) => {
    try {
        const limit = Math.min(250, Math.max(10, parseInt(req.query.limit) || 100));
        const search = (req.query.search || '').trim();

        let whereClause = "WHERE v.ip_address != '' AND v.ip_address IS NOT NULL";
        const params = [];
        if (search) {
            whereClause += " AND (v.ip_address LIKE ? OR v.city LIKE ? OR v.country LIKE ?)";
            params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }

        const query = `
            SELECT 
                REPLACE(v.ip_address, '::ffff:', '') as ip_address,
                MAX(v.country) as country,
                MAX(v.country_code) as country_code,
                MAX(v.city) as city,
                COUNT(DISTINCT v.visitor_id) as unique_visitors,
                SUM(v.total_page_views) as total_hits,
                MAX(v.last_seen) as last_seen,
                MIN(v.first_seen) as first_seen
            FROM analytics_visitors v
            ${whereClause}
            GROUP BY REPLACE(v.ip_address, '::ffff:', '')
            ORDER BY total_hits DESC, last_seen DESC
            LIMIT ?
        `;
        const topIps = db.prepare(query).all(...params, limit);

        topIps.forEach(item => {
            item.is_blocked = firewall.isBlocked(item.ip_address);
        });

        const hitMap = new Map(topIps.map(t => [t.ip_address, t]));
        const blockedList = firewall.getBlockedIps().map(b => {
            const match = hitMap.get(firewall.normalizeIp(b.ip));
            return {
                ...b,
                total_hits: match ? match.total_hits : 0,
                country: match ? match.country : '',
                city: match ? match.city : '',
            };
        });

        res.json({ ok: true, topIps, blockedIps: blockedList });
    } catch (err) {
        console.error('Firewall ips error:', err);
        res.status(500).json({ error: 'Failed to fetch IP activity' });
    }
});

router.post('/firewall/block', (req, res) => {
    try {
        const { ip, reason } = req.body || {};
        if (!ip) return res.status(400).json({ error: 'IP is required' });
        const callerIp = firewall.normalizeIp(req.headers['x-forwarded-for'] || req.ip || req.socket?.remoteAddress || '');
        const targetIp = firewall.normalizeIp(ip);
        if (callerIp && targetIp === callerIp) {
            return res.status(400).json({ error: 'Safety guard: cannot block your own current admin IP' });
        }
        const result = firewall.blockIp(targetIp, reason || 'Blocked by super admin', req.user?.email || 'admin');
        if (!result.ok) return res.status(400).json(result);
        if (typeof req.app?.locals?.disconnectIpSockets === 'function') {
            req.app.locals.disconnectIpSockets(result.ip);
        }
        if (typeof req.app?.locals?.emitAdminEvent === 'function') {
            req.app.locals.emitAdminEvent('admin:firewall', { action: 'blocked', ip: result.ip, reason: result.reason });
        }
        invalidateAdminCache();
        res.json({ ok: true, ip: result.ip });
    } catch (err) {
        console.error('Firewall block error:', err);
        res.status(500).json({ error: 'Failed to block IP' });
    }
});

router.post('/firewall/unblock', (req, res) => {
    try {
        const { ip } = req.body || {};
        if (!ip) return res.status(400).json({ error: 'IP is required' });
        const result = firewall.unblockIp(ip);
        if (typeof req.app?.locals?.emitAdminEvent === 'function') {
            req.app.locals.emitAdminEvent('admin:firewall', { action: 'unblocked', ip: result.ip });
        }
        invalidateAdminCache();
        res.json({ ok: true, ip: result.ip, removed: result.removed });
    } catch (err) {
        console.error('Firewall unblock error:', err);
        res.status(500).json({ error: 'Failed to unblock IP' });
    }
});

router.delete('/firewall/clear-blocks', (req, res) => {
    try {
        firewall.clearAllBlocks();
        if (typeof req.app?.locals?.emitAdminEvent === 'function') {
            req.app.locals.emitAdminEvent('admin:firewall', { action: 'cleared_all' });
        }
        invalidateAdminCache();
        res.json({ ok: true, message: 'All IP blocks removed' });
    } catch (err) {
        console.error('Firewall clear error:', err);
        res.status(500).json({ error: 'Failed to clear IP blocks' });
    }
});

router.syncProvidersFromEnv = syncProvidersFromEnv;
router.KNOWN_PROVIDERS = KNOWN_PROVIDERS;
module.exports = router;
