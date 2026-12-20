'use strict';

const DEFAULT_PROVIDER = 'gemini';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

function configurationError(message) {
  const error = new Error(message);
  error.statusCode = 503;
  return error;
}

function resolveAIProviderConfig(env = process.env) {
  const provider = String(env.ORBITA_AI_PROVIDER || DEFAULT_PROVIDER)
    .trim()
    .toLowerCase();

  if (provider === 'gemini') {
    return {
      provider: 'gemini',
      model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
    };
  }

  if (provider !== 'orbita') {
    throw configurationError('Provider AI non supportato.');
  }

  const model = String(env.ORBITA_MODEL_NAME || '').trim();
  const apiKey = String(env.ORBITA_MODEL_API_KEY || '').trim();
  const rawBaseUrl = String(env.ORBITA_MODEL_BASE_URL || '').trim();

  if (!model) {
    throw configurationError('Configurazione mancante: ORBITA_MODEL_NAME.');
  }
  if (!apiKey) {
    throw configurationError('Configurazione mancante: ORBITA_MODEL_API_KEY.');
  }
  if (!rawBaseUrl) {
    throw configurationError('Configurazione mancante: ORBITA_MODEL_BASE_URL.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw configurationError('ORBITA_MODEL_BASE_URL non è un URL valido.');
  }

  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname);
  if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && isLocalHost)) {
    throw configurationError('Il motore Lorenzo deve usare HTTPS in ambiente cloud.');
  }
  if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw configurationError('ORBITA_MODEL_BASE_URL contiene componenti non consentite.');
  }
  if (parsedUrl.pathname !== '/' && parsedUrl.pathname !== '') {
    throw configurationError('ORBITA_MODEL_BASE_URL deve contenere solo origine e dominio.');
  }

  return {
    provider: 'orbita',
    model,
    apiKey,
    baseUrl: parsedUrl.origin
  };
}

function buildOrbitaChatRequest(config, payload = {}) {
  if (!config || config.provider !== 'orbita') {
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

async function requestOrbitaChat(payload, options = {}) {
  const config = options.config || resolveAIProviderConfig(options.env);
  if (config.provider !== 'orbita') {
    throw new TypeError('Il provider configurato non è Orbita Model.');
  }

  const request = buildOrbitaChatRequest(config, payload);
  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(request.url, request.init);

  if (!response.ok) {
    const error = new Error('Il motore Orbita AI non è al momento disponibile.');
    error.statusCode = 502;
    error.providerStatus = response.status;
    throw error;
  }

  return response;
}

module.exports = {
  resolveAIProviderConfig,
  buildOrbitaChatRequest,
  requestOrbitaChat
};
