'use strict';

const {
  verifyUser, getSubscription, supabaseRequest, stripeRequest
} = require('./_lib/billing');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Metodo non consentito.' });
  }
  try {
    const user = await verifyUser(req);
    const priceId = process.env.STRIPE_PREMIUM_PRICE_ID;
    if (!priceId) return res.status(503).json({ error: 'Abbonamento non ancora configurato.' });

    const price = await stripeRequest('prices/' + encodeURIComponent(priceId), null, 'GET');
    if (!price.active || price.type !== 'recurring' ||
        price.currency !== 'eur' || Number(price.unit_amount) !== 299 ||
        price.recurring?.interval !== 'month') {
      return res.status(503).json({ error: 'Il prezzo Premium deve essere configurato a 2,99 EUR al mese.' });
    }

    const current = await getSubscription(user.id);
    if (['active', 'trialing'].includes(current?.status) && current.current_period_end &&
        Date.parse(current.current_period_end) > Date.now()) {
      return res.status(409).json({ error: 'Il tuo abbonamento Premium è già attivo.' });
    }

    let customerId = current?.stripe_customer_id;
    if (!customerId) {
      const customer = await stripeRequest('customers', {
        email: user.email,
        'metadata[supabase_user_id]': user.id
      });
      customerId = customer.id;
      await supabaseRequest('/rest/v1/premium_subscriptions?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          user_id: user.id,
          stripe_customer_id: customerId,
          status: 'inactive'
        })
      });
    }

    const origin = process.env.APP_URL || 'https://orbita-ai-lorenzo-poletti.vercel.app';
    const session = await stripeRequest('checkout/sessions', {
      mode: 'subscription',
      customer: customerId,
      'line_items[0][price]': priceId,
      'line_items[0][quantity]': '1',
      success_url: origin + '/pricing.html?checkout=success&session_id={CHECKOUT_SESSION_ID}',
      cancel_url: origin + '/pricing.html?checkout=cancelled',
      'metadata[supabase_user_id]': user.id,
      'subscription_data[metadata][supabase_user_id]': user.id,
      'allow_promotion_codes': 'true'
    });
    if (!session.url) throw new Error('Stripe non ha restituito il link di pagamento.');
    return res.status(200).json({ url: session.url });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || 'Impossibile avviare il pagamento.' });
  }
};
