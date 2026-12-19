'use strict';

const crypto = require('crypto');
const { supabaseRequest, stripeRequest } = require('./_lib/billing');

function verifyStripeSignature(rawBody, signature, secret) {
  const parts = String(signature || '').split(',').map(part => part.split('='));
  const timestamp = parts.find(part => part[0] === 't')?.[1];
  const signatures = parts.filter(part => part[0] === 'v1').map(part => part[1]);
  if (!timestamp || !signatures.length || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(timestamp + '.' + rawBody)
    .digest('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return signatures.some(value => {
    try {
      const actual = Buffer.from(value, 'hex');
      return actual.length === expectedBuffer.length && crypto.timingSafeEqual(actual, expectedBuffer);
    } catch { return false; }
  });
}

function periodEnd(subscription) {
  const seconds = subscription.current_period_end || subscription.items?.data?.[0]?.current_period_end;
  return seconds ? new Date(seconds * 1000).toISOString() : null;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Metodo non consentito.' });
  }
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const rawBody = Buffer.concat(chunks);
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret || !verifyStripeSignature(rawBody, req.headers['stripe-signature'], secret)) {
      return res.status(400).json({ error: 'Firma webhook non valida.' });
    }

    const event = JSON.parse(rawBody.toString('utf8'));
    const object = event.data?.object;
    if (event.type === 'checkout.session.completed') {
      const userId = object?.metadata?.supabase_user_id;
      if (userId && object.customer) {
        await supabaseRequest('/rest/v1/premium_subscriptions?on_conflict=user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            user_id: userId,
            stripe_customer_id: object.customer,
            stripe_subscription_id: object.subscription || null
          })
        });
      }
    }

    if (event.type?.startsWith('customer.subscription.')) {
      // Recupera lo stato corrente da Stripe: gli eventi webhook possono arrivare fuori ordine.
      const subscription = object?.id
        ? await stripeRequest('subscriptions/' + encodeURIComponent(object.id), null, 'GET')
        : null;
      const userId = subscription?.metadata?.supabase_user_id;
      if (userId) {
        await supabaseRequest('/rest/v1/premium_subscriptions?on_conflict=user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            user_id: userId,
            stripe_customer_id: subscription.customer,
            stripe_subscription_id: subscription.id,
            status: subscription.status || 'inactive',
            current_period_end: periodEnd(subscription),
            cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
            updated_at: new Date().toISOString()
          })
        });
      }
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('Stripe webhook error:', error.message);
    return res.status(500).json({ error: 'Errore nella gestione del webhook.' });
  }
};

module.exports.config = { api: { bodyParser: false } };
