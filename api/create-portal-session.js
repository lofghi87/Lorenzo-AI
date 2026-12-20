'use strict';

const { verifyUser, getSubscription, stripeRequest } = require('./_lib/billing');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Metodo non consentito.' });
  }
  try {
    const user = await verifyUser(req);
    const subscription = await getSubscription(user.id);
    if (!subscription?.stripe_customer_id) {
      return res.status(404).json({ error: 'Non hai ancora un abbonamento da gestire.' });
    }
    const origin = process.env.APP_URL || 'https://orbita-ai-lorenzo-poletti.vercel.app';
    const session = await stripeRequest('billing_portal/sessions', {
      customer: subscription.stripe_customer_id,
      return_url: origin + '/pricing.html'
    });
    return res.status(200).json({ url: session.url });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || 'Impossibile aprire la gestione abbonamento.' });
  }
};
