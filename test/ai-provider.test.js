const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolveAIProviderConfig,
  buildLorenzoChatRequest,
  requestLorenzoChat
} = require('../api/_lib/ai-provider');

test('keeps Gemini as the unchanged default until Lorenzo Model is deployed', () => {
  const config = resolveAIProviderConfig({});
  assert.equal(config.provider, 'gemini');
  assert.equal(config.model, 'gemini-3.5-flash-lite');
});

test('resolves a secured Lorenzo Model endpoint from server environment', () => {
  const config = resolveAIProviderConfig({
    LORENZO_AI_PROVIDER: 'lorenzo',
    LORENZO_MODEL_NAME: 'Qwen/Qwen4-35B-A3B',
    LORENZO_MODEL_API_KEY: 'test-secret',
    LORENZO_MODEL_BASE_URL: 'https://ai.example.test'
  });

  assert.equal(config.provider, 'lorenzo');
  assert.equal(config.model, 'Qwen/Qwen4-35B-A3B');
  assert.equal(config.baseUrl, 'https://ai.example.test');
  assert.equal(config.apiKey, 'test-secret');
});

test('rejects a remote non-HTTPS model endpoint', () => {
  assert.throws(() => resolveAIProviderConfig({
    LORENZO_AI_PROVIDER: 'lorenzo',
    LORENZO_MODEL_NAME: 'test-model',
    LORENZO_MODEL_API_KEY: 'test-secret',
    LORENZO_MODEL_BASE_URL: 'http://ai.example.test'
  }), /HTTPS/);
});

test('rejects missing private model credentials', () => {
  assert.throws(() => resolveAIProviderConfig({
    LORENZO_AI_PROVIDER: 'lorenzo',
    LORENZO_MODEL_NAME: 'test-model',
    LORENZO_MODEL_BASE_URL: 'https://ai.example.test'
  }), /LORENZO_MODEL_API_KEY/);
});

test('builds an OpenAI-compatible multimodal and tool-capable request', () => {
  const config = {
    provider: 'lorenzo',
    model: 'Qwen/Qwen4-35B-A3B',
    apiKey: 'test-secret',
    baseUrl: 'https://ai.example.test'
  };
  const payload = {
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: 'Descrivi questa immagine.' },
        { type: 'image_url', image_url: { url: 'https://files.example.test/image.jpg' } }
      ]
    }],
    tools: [{
      type: 'function',
      function: {
        name: 'search_web',
        description: 'Search public web pages',
        parameters: { type: 'object', properties: {} }
      }
    }],
    stream: true,
    maxTokens: 700
  };

  const request = buildLorenzoChatRequest(config, payload);
  const body = JSON.parse(request.init.body);

  assert.equal(request.url, 'https://ai.example.test/v1/chat/completions');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.headers.Authorization, 'Bearer test-secret');
  assert.equal(body.model, 'Qwen/Qwen4-35B-A3B');
  assert.equal(body.stream, true);
  assert.equal(body.max_tokens, 700);
  assert.equal(body.tools[0].function.name, 'search_web');
  assert.equal(body.messages[0].content[1].type, 'image_url');
});

test('rejects empty message arrays before making a request', () => {
  const config = {
    provider: 'lorenzo',
    model: 'test-model',
    apiKey: 'test-secret',
    baseUrl: 'https://ai.example.test'
  };

  assert.throws(() => buildLorenzoChatRequest(config, { messages: [] }), /almeno un messaggio/);
});

test('does not expose upstream response bodies when model requests fail', async () => {
  const config = {
    provider: 'lorenzo',
    model: 'test-model',
    apiKey: 'test-secret',
    baseUrl: 'https://ai.example.test'
  };

  await assert.rejects(
    requestLorenzoChat({ messages: [{ role: 'user', content: 'Ciao' }] }, {
      config,
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        async text() { return 'private upstream detail'; }
      })
    }),
    error => {
      assert.equal(error.statusCode, 502);
      assert.equal(error.providerStatus, 401);
      assert.doesNotMatch(error.message, /private upstream detail/);
      return true;
    }
  );
});
