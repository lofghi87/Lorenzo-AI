'use strict';

const { verifyUser, getSubscription, hasPremiumAccess } = require('./_lib/billing');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Authorization');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Metodo non consentito.' });
  }
  try {
    const user = await verifyUser(req);
    const subscription = await getSubscription(user.id);
    const premium = hasPremiumAccess(subscription);
    return res.status(200).json({
      plan: premium ? 'premium' : 'free',
      status: subscription?.status || 'inactive',
      currentPeriodEnd: subscription?.current_period_end || null,
      cancelAtPeriodEnd: Boolean(subscription?.cancel_at_period_end)
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || 'Impossibile verificare il piano.' });
  }
};
