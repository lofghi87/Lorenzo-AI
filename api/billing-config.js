'use strict';

const { stripeRequest } = require('./_lib/billing');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Metodo non consentito.' });
  }
  try {
    const priceId = process.env.STRIPE_PREMIUM_PRICE_ID;
    if (!priceId) return res.status(503).json({ configured: false });
    const price = await stripeRequest('prices/' + encodeURIComponent(priceId), null, 'GET');
    if (!price.active || price.type !== 'recurring' ||
        price.currency !== 'eur' || Number(price.unit_amount) !== 499 ||
        price.recurring?.interval !== 'month') {
      return res.status(503).json({ configured: false });
    }
    return res.status(200).json({
      configured: true,
      currency: 'EUR',
      unitAmount: 499,
      interval: 'month'
    });
  } catch (error) {
    return res.status(error.statusCode || 503).json({ configured: false });
  }
};
