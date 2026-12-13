const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db } = require('../db');
const { requireUser } = require('../auth');
const integrations = require('../integrations');

const DODO_API_URL = 'https://live.dodopayments.com';

// Helper to get Dodo API Key
function getDodoApiKey() {
    return process.env.DODO_API_KEY || integrations.get('integ.dodo.api_key');
}

// Helper to get Dodo Webhook Secret
function getDodoWebhookSecret() {
    return process.env.DODO_WEBHOOK_SECRET || integrations.get('integ.dodo.webhook_secret');
}

function checkoutProof(secret, userId, plan, productId) {
    return crypto.createHmac('sha256', secret).update(JSON.stringify(['kotha-checkout', String(userId), plan, productId])).digest('hex');
}

function equalSignature(candidate, expected) {
    const bytes = Buffer.from(candidate);
    const target = Buffer.from(expected);
    return bytes.length === target.length && crypto.timingSafeEqual(bytes, target);
}

// Both product IDs have been used under conflicting labels in older builds.
// Resolve only configured products, against the price shown to the customer.
async function resolveProduct(plan, headers) {
    const monthly = process.env.DODO_MONTHLY_PRODUCT_ID || process.env.DODO_PRODUCT_ID_MONTHLY || integrations.get('integ.dodo.monthly_product_id');
    const lifetime = process.env.DODO_PRODUCT_ID_LIFETIME || process.env.DODO_PRODUCT_ID || integrations.get('integ.dodo.product_id');
    const candidates = plan === 'pro_monthly' ? [monthly, lifetime] : [lifetime, monthly];
    for (const id of new Set(candidates.filter(Boolean))) {
        const result = await fetch(DODO_API_URL + '/products/' + encodeURIComponent(id), {
            headers, signal: AbortSignal.timeout(7000)
        });
        if (result.status === 404) continue;
        if (!result.ok) throw new Error('Could not verify product');
        const product = await result.json();
        const price = product.price;
        if (product.product_id !== id || product.is_archived || price?.currency !== 'USD' || price.pay_what_you_want) continue;
        if (plan === 'pro_lifetime' && price.type === 'one_time_price' && price.price === 4900) return id;
        if (plan === 'pro_monthly' && price.type === 'recurring_price' && price.price === 600 &&
            price.payment_frequency_count === 1 && price.payment_frequency_interval === 'Month') return id;
    }
    return null;
}

router.post('/create-checkout', requireUser, async (req, res) => {
    const { plan } = req.body || {};
    if (!['pro_monthly', 'pro_lifetime'].includes(plan)) {
        return res.status(400).json({ error: 'Select a monthly or lifetime plan.' });
    }
    if (req.user.is_impersonating || ['pro', 'paid', 'lifetime'].includes(req.user.plan)) {
        return res.status(409).json({ error: 'Checkout is unavailable for this account.' });
    }
    const apiKey = getDodoApiKey();
    const unavailable = () => res.status(503).json({ error: 'Checkout is temporarily unavailable. Please try again later.' });
    const secret = getDodoWebhookSecret();
    if (!apiKey || !secret) return unavailable();
    const headers = { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' };
    try {
        const productId = await resolveProduct(plan, headers);
        if (!productId) {
            console.error('No matching USD product for', plan);
            return unavailable();
        }
        const response = await fetch(DODO_API_URL + '/checkouts', {
            method: 'POST', headers, signal: AbortSignal.timeout(12000),
            body: JSON.stringify({
                product_cart: [{ product_id: productId, quantity: 1 }],
                return_url: 'https://www.onlinekotha.com/app?payment=success',
                metadata: {
                    user_id: String(req.user.id), plan, kotha_product: productId,
                    kotha_proof: checkoutProof(secret, req.user.id, plan, productId)
                },
                customer: { email: req.user.email }
            })
        });
        if (!response.ok) {
            console.error('Dodo checkout failed', response.status);
            return unavailable();
        }
        const { checkout_url: url } = await response.json();
        if (!url || new URL(url).protocol !== 'https:') return unavailable();
        // Telemetry must never interrupt checkout.
        try { require('../retention').markCheckout(req.user.id); }
        catch { console.warn('Checkout tracking unavailable'); }
        res.json({ url, checkout_url: url });
    } catch (error) {
        console.error('Dodo checkout unavailable', error.name);
        return unavailable();
    }
});

// 2. Webhook Handler
router.post('/webhook', (req, res) => {
    const signature = req.headers['dodo-signature'] || req.headers['webhook-signature'];
    const secret = getDodoWebhookSecret();

    if (!secret) {
        console.error('Dodo Webhook secret missing in server config');
        return res.status(500).send('Webhook secret not configured');
    }

    if (!signature) {
        return res.status(400).send('Missing webhook signature');
    }

    const rawPayload = req.rawBody || (Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body)));

    const delivery = req.headers['webhook-id'];
    const timestamp = req.headers['webhook-timestamp'];
    const standard = Boolean(delivery && timestamp);
    let verified = false;
    if (standard) {
        if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
            return res.status(401).send('Invalid timestamp');
        }
        const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
        if (!key.length) return res.status(401).send('Invalid webhook configuration');
        const digest = crypto.createHmac('sha256', key)
            .update(delivery + '.' + timestamp + '.').update(rawPayload).digest('base64');
        verified = String(signature).split(/\s+/).some(part => equalSignature(part, 'v1,' + digest));
    } else {
        // Retain the existing hex signature format for legacy deliveries.
        const digest = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
        verified = String(signature).split(',').some(part => equalSignature(part.trim().replace(/^v1=/, ''), digest));
    }
    if (!verified) return res.status(401).send('Invalid signature');

    let event;
    try {
        event = typeof req.body === 'object' && req.body !== null && !Buffer.isBuffer(req.body)
            ? req.body
            : JSON.parse(rawPayload.toString('utf8'));
    } catch (err) {
        console.error('Webhook payload parse failed:', err);
        return res.status(400).send('Invalid payload');
    }

    try {
        const eventType = event.type || event.event_type;
        const data = event.data || event.payload || {};
        const metadata = data.metadata || {};
        const userId = metadata.user_id ? Number(metadata.user_id) : null;
        const planSlug = String(metadata.plan || 'pro_monthly');
        const activate = ['payment.succeeded', 'order.paid'].includes(eventType);
        const revoke = ['subscription.revoked', 'subscription.cancelled', 'subscription.expired', 'order.refunded'].includes(eventType);
        if (!activate && !revoke && eventType !== 'subscription.active') {
            return res.status(200).send('No plan change');
        }
        if (!Number.isSafeInteger(userId) || userId < 1 || !['pro_monthly','pro_lifetime'].includes(planSlug)) {
            return res.status(200).send('Unrelated event');
        }
        if (standard || metadata.kotha_proof) {
            const product = metadata.kotha_product;
            if (!product || !equalSignature(String(metadata.kotha_proof || ''), checkoutProof(secret, userId, planSlug, product))) {
                return res.status(200).send('Unrelated checkout');
            }
            const actual = data.product_id || data.product_cart?.[0]?.product_id;
            if (actual && actual !== product) return res.status(400).send('Unexpected product');
        }
        const orderId = data.order_id || data.payment_id || data.subscription_id || data.id;
        if (!orderId) return res.status(400).send('Missing payment reference');
        const eventId = standard ? delivery : (event.id || eventType + '_' + orderId);
        const amount = Number(data.total_amount ?? data.amount ?? 0);
        const currency = String(data.currency || 'USD').toUpperCase();
        const changed = db.transaction(() => {
            const saved = db.prepare('INSERT OR IGNORE INTO webhook_events (event_id,event_type,processed_at) VALUES (?,?,?)')
                .run(eventId, eventType, Date.now());
            if (!saved.changes) return false;
            if (revoke) {
                if (eventType.startsWith('subscription.') && planSlug !== 'pro_monthly') return false;
                const condition = eventType.startsWith('subscription.') ? ' AND plan_renews_at IS NOT NULL' : '';
                return db.prepare("UPDATE users SET plan = 'free', plan_renews_at = NULL WHERE id = ?" + condition).run(userId).changes;
            }
            // A subscription may also send payment.succeeded for the same charge.
            // Only the payment event belongs in revenue history.
            if (eventType === 'subscription.active' && standard) {
                if (planSlug !== 'pro_monthly') return false;
                db.prepare("UPDATE users SET plan = 'paid', plan_renews_at = ? WHERE id = ? AND plan != 'paid'")
                    .run(Date.now() + 32 * 86400000, userId);
                return false;
            }
            const inserted = db.prepare(`INSERT INTO payments
                (user_id,provider,order_id,payment_id,amount,currency,plan,status,created_at)
                VALUES (?, 'dodo', ?, ?, ?, ?, ?, 'captured', ?) ON CONFLICT(order_id) DO NOTHING`)
                .run(userId, orderId, data.payment_id || orderId, amount, currency, planSlug, Date.now());
            if (!inserted.changes) return false;
            const renewsAt = planSlug === 'pro_lifetime' ? null : Date.now() + 32 * 86400000;
            db.prepare(`UPDATE users SET plan = 'paid', plan_renews_at =
                CASE WHEN plan = 'paid' AND plan_renews_at IS NULL THEN NULL ELSE ? END WHERE id = ?`).run(renewsAt, userId);
            return true;
        })();
        if (changed) req.app?.locals?.emitAdminEvent?.('admin:revenue',
            { userId, plan: revoke ? 'free' : planSlug, amount, currency, eventType });
        res.status(200).send('Webhook processed');
    } catch (err) {
        console.error('Webhook processing error:', err);
        res.status(500).send('Webhook processing error');
    }
});

module.exports = router;
