const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db } = require('../db');
const { requireUser } = require('../auth');
const integrations = require('../integrations');

const DODO_API_URL = 'https://live.dodopayments.com/payments';

// Helper to get Dodo API Key
function getDodoApiKey() {
    return process.env.DODO_API_KEY || integrations.get('integ.dodo.api_key');
}

// Helper to get Dodo Webhook Secret
function getDodoWebhookSecret() {
    return process.env.DODO_WEBHOOK_SECRET || integrations.get('integ.dodo.webhook_secret');
}

// 1. Create Checkout Session (Payment Link)
router.post('/create-checkout', requireUser, async (req, res) => {
    try {
        const { plan } = req.body;
        const apiKey = getDodoApiKey();

        if (!apiKey) {
            return res.status(500).json({ error: 'Dodo Payments is not configured on this server.' });
        }

        let productId = process.env.DODO_PRODUCT_ID || process.env.DODO_PRODUCT_ID_LIFETIME || integrations.get('integ.dodo.product_id');
        let monthlyProductId = process.env.DODO_MONTHLY_PRODUCT_ID || process.env.DODO_PRODUCT_ID_MONTHLY || integrations.get('integ.dodo.monthly_product_id');
        
        const targetProductId = plan === 'pro_monthly' ? (monthlyProductId || productId) : productId;

        if (!targetProductId) {
             return res.status(500).json({ error: 'Dodo Product ID is not configured.' });
        }

        // Create checkout session via Dodo REST API
        const response = await fetch(DODO_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                product_id: targetProductId,
                quantity: 1,
                payment_link: true,
                return_url: `${req.protocol}://${req.get('host')}/app?payment=success`,
                metadata: {
                    user_id: req.user.id,
                    plan: plan
                },
                customer: {
                    email: req.user.email
                }
            })
        });

        const data = await response.json();

        if (!response.ok) {
            console.error('Dodo API Error:', data);
            return res.status(400).json({ error: data.message || 'Failed to generate payment link' });
        }

        const checkoutUrl = data.payment_link_url || data.url || data.checkout_url;
        
        if (!checkoutUrl) {
            return res.status(500).json({ error: 'No checkout URL returned from payment provider' });
        }

        res.json({ url: checkoutUrl, checkout_url: checkoutUrl });
    } catch (error) {
        console.error('Checkout error:', error);
        res.status(500).json({ error: 'Internal server error' });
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

    try {
        const hmac = crypto.createHmac('sha256', secret);
        hmac.update(rawPayload);
        const expectedSig = hmac.digest('hex');

        const sigCandidates = String(signature).split(',').map(s => s.trim());
        let isValid = false;

        for (const cand of sigCandidates) {
            const cleanCand = cand.startsWith('v1=') ? cand.slice(3) : cand;
            if (cleanCand.length === expectedSig.length) {
                try {
                    if (crypto.timingSafeEqual(Buffer.from(cleanCand), Buffer.from(expectedSig))) {
                        isValid = true;
                        break;
                    }
                } catch {}
            }
        }

        if (!isValid) {
            console.warn('Dodo webhook signature verification failed.');
            return res.status(401).send('Invalid signature');
        }
    } catch (err) {
        console.error('Signature verification error:', err);
        return res.status(401).send('Signature verification failed');
    }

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
        const orderId = String(data.order_id || data.payment_id || data.id || `dodo_${Date.now()}`);
        const paymentId = data.payment_id || data.id || orderId;
        const webhookEventId = String(event.id || `${eventType}_${paymentId}`);

        // Idempotent webhook tracking
        const seen = db.prepare('SELECT event_id FROM webhook_events WHERE event_id = ?').get(webhookEventId);
        if (seen) {
            return res.status(200).send('Webhook already processed');
        }
        try {
            db.prepare('INSERT INTO webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)').run(webhookEventId, String(eventType || 'dodo'), Date.now());
        } catch {}

        if (eventType === 'payment.succeeded' || eventType === 'subscription.active' || eventType === 'order.paid') {
            if (userId) {
                db.prepare(`
                    INSERT INTO payments (user_id, provider, order_id, payment_id, amount, currency, plan, status, created_at)
                    VALUES (?, 'dodo', ?, ?, ?, ?, ?, 'captured', ?)
                    ON CONFLICT(order_id) DO NOTHING
                `).run(
                    userId,
                    orderId,
                    paymentId,
                    Number(data.amount || data.total_amount || 0),
                    String(data.currency || 'USD').toUpperCase(),
                    planSlug,
                    Date.now()
                );

                const renewsAt = planSlug.includes('lifetime') ? null : (Date.now() + 32 * 24 * 60 * 60 * 1000);
                db.prepare(`UPDATE users SET plan = 'paid', plan_renews_at = ? WHERE id = ?`).run(renewsAt, userId);
                console.log(`User ${userId} upgraded to PAID (${planSlug}) via Dodo webhook.`);
                if (typeof req.app?.locals?.emitAdminEvent === 'function') {
                    req.app.locals.emitAdminEvent('admin:revenue', { userId, plan: planSlug, amount: Number(data.amount || data.total_amount || 0), currency: String(data.currency || 'USD').toUpperCase() });
                }
            }
        } else if (eventType === 'subscription.revoked' || eventType === 'subscription.cancelled' || eventType === 'order.refunded') {
            if (userId) {
                db.prepare(`UPDATE users SET plan = 'free', plan_renews_at = NULL WHERE id = ?`).run(userId);
                console.log(`User ${userId} plan reverted to FREE via Dodo webhook (${eventType}).`);
                if (typeof req.app?.locals?.emitAdminEvent === 'function') {
                    req.app.locals.emitAdminEvent('admin:revenue', { userId, plan: 'free', eventType });
                }
            }
        }

        res.status(200).send('Webhook processed');
    } catch (err) {
        console.error('Webhook processing error:', err);
        res.status(500).send('Webhook processing error');
    }
});

module.exports = router;
