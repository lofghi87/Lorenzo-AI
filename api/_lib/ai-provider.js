'use strict';

const DEFAULT_PROVIDER = 'gemini';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

function configurationError(message) {
  const error = new Error(message);
  error.statusCode = 503;
  return error;
}

function resolveAIProviderConfig(env = process.env) {
  const provider = String(env.LORENZO_AI_PROVIDER || DEFAULT_PROVIDER)
    .trim()
    .toLowerCase();

  if (provider === 'gemini') {
    return {
      provider: 'gemini',
      model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
    };
  }

  if (provider !== 'lorenzo') {
    throw configurationError('Provider AI non supportato.');
  }

  const model = String(env.LORENZO_MODEL_NAME || '').trim();
  const apiKey = String(env.LORENZO_MODEL_API_KEY || '').trim();
  const rawBaseUrl = String(env.LORENZO_MODEL_BASE_URL || '').trim();

  if (!model) {
    throw configurationError('Configurazione mancante: LORENZO_MODEL_NAME.');
  }
  if (!apiKey) {
    throw configurationError('Configurazione mancante: LORENZO_MODEL_API_KEY.');
  }
  if (!rawBaseUrl) {
    throw configurationError('Configurazione mancante: LORENZO_MODEL_BASE_URL.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw configurationError('LORENZO_MODEL_BASE_URL non è un URL valido.');
  }

  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname);
  if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && isLocalHost)) {
    throw configurationError('Il motore Lorenzo deve usare HTTPS in ambiente cloud.');
  }
  if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw configurationError('LORENZO_MODEL_BASE_URL contiene componenti non consentite.');
  }
  if (parsedUrl.pathname !== '/' && parsedUrl.pathname !== '') {
    throw configurationError('LORENZO_MODEL_BASE_URL deve contenere solo origine e dominio.');
  }

  return {
    provider: 'lorenzo',
    model,
    apiKey,
    baseUrl: parsedUrl.origin
  };
}

function buildLorenzoChatRequest(config, payload = {}) {
  if (!config || config.provider !== 'lorenzo') {
    throw new TypeError('È richiesta la configurazione del provider Lorenzo.');
  }
  if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
    throw new TypeError('È necessario fornire almeno un messaggio.');
  }

  const body = {
    model: config.model,
    messages: payload.messages,
    stream: payload.stream === true
  };

  if (Number.isInteger(payload.maxTokens) && payload.maxTokens > 0) {
    body.max_tokens = payload.maxTokens;
  }
  if (Array.isArray(payload.tools) && payload.tools.length > 0) {
    body.tools = payload.tools;
    body.tool_choice = payload.toolChoice || 'auto';
  }

  return {
    url: config.baseUrl + '/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + config.apiKey
      },
      body: JSON.stringify(body),
      ...(payload.signal ? { signal: payload.signal } : {})
    }
  };
}

async function requestLorenzoChat(payload, options = {}) {
  const config = options.config || resolveAIProviderConfig(options.env);
  if (config.provider !== 'lorenzo') {
    throw new TypeError('Il provider configurato non è Lorenzo Model.');
  }

  const request = buildLorenzoChatRequest(config, payload);
  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(request.url, request.init);

  if (!response.ok) {
    const error = new Error('Il motore Lorenzo AI non è al momento disponibile.');
    error.statusCode = 502;
    error.providerStatus = response.status;
    throw error;
  }

  return response;
}

module.exports = {
  resolveAIProviderConfig,
  buildLorenzoChatRequest,
  requestLorenzoChat
};
