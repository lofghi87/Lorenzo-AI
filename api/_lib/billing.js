'use strict';

const SUPABASE_URL = 'https://bknkgctmpgiuxvahbbzs.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_rZEaUwMU4CCl7kUPdUlvuw_cuX2n9hB';

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    const error = new Error('Configurazione mancante: ' + name);
    error.statusCode = 503;
    throw error;
  }
  return value;
}

async function verifyUser(req) {
  const authorization = String(req.headers.authorization || '');
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  if (!match) {
    const error = new Error('Accedi al tuo account per continuare.');
    error.statusCode = 401;
    throw error;
  }

  const response = await fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + match[1].trim()
    },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const error = new Error('Sessione non valida. Accedi nuovamente.');
    error.statusCode = 401;
    throw error;
  }
  const user = await response.json();
  if (!user?.id || !user?.email) {
    const error = new Error('Account non verificabile.');
    error.statusCode = 401;
    throw error;
  }
  return user;
}

async function supabaseRequest(path, options = {}) {
  const serviceKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(SUPABASE_URL + path, {
    ...options,
    headers: {
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    signal: options.signal || AbortSignal.timeout(12000)
  });
  const body = await response.text();
  let data = null;
  try { data = body ? JSON.parse(body) : null; } catch {}
  if (!response.ok) {
    const error = new Error('Errore database abbonamenti (' + response.status + ').');
    error.statusCode = 503;
    throw error;
  }
  return data;
}

async function getSubscription(userId) {
  const query = new URLSearchParams({
    select: 'status,current_period_end,cancel_at_period_end,stripe_customer_id,stripe_subscription_id',
    user_id: 'eq.' + userId,
    limit: '1'
  });
  const rows = await supabaseRequest('/rest/v1/premium_subscriptions?' + query.toString());
  return Array.isArray(rows) ? rows[0] || null : null;
}

function hasPremiumAccess(subscription) {
  if (!subscription || !['active', 'trialing'].includes(subscription.status)) return false;
  if (!subscription.current_period_end) return true;
  return Date.parse(subscription.current_period_end) > Date.now();
}

async function stripeRequest(path, params, method = 'POST') {
  const secret = requiredEnv('STRIPE_SECRET_KEY');
  const response = await fetch('https://api.stripe.com/v1/' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: method === 'GET' ? undefined : new URLSearchParams(params || {}).toString(),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('Stripe API error:', response.status, data.error?.type || 'unknown');
    const error = new Error('Stripe non è al momento disponibile. Riprova più tardi.');
    error.statusCode = 502;
    throw error;
  }
  return data;
}

module.exports = {
  requiredEnv,
  verifyUser,
  supabaseRequest,
  getSubscription,
  hasPremiumAccess,
  stripeRequest
};
