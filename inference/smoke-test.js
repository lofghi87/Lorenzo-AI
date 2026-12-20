'use strict';

const baseUrl = String(process.env.ORBITA_MODEL_BASE_URL || '').trim();
const apiKey = String(process.env.ORBITA_MODEL_API_KEY || '').trim();
const model = String(process.env.ORBITA_MODEL_NAME || 'Qwen/Qwen4-35B-A3B').trim();

if (!baseUrl || !apiKey) {
  console.error('Set ORBITA_MODEL_BASE_URL and ORBITA_MODEL_API_KEY before running this smoke test.');
  process.exit(2);
}

let origin;
try {
  const parsed = new URL(baseUrl);
  const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && localHosts.has(parsed.hostname))) {
    throw new Error('Use HTTPS for remote model endpoints; HTTP is allowed only on loopback.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) {
    throw new Error('ORBITA_MODEL_BASE_URL must contain only the endpoint origin.');
  }
  origin = parsed.origin;
} catch (error) {
  console.error('Invalid ORBITA_MODEL_BASE_URL:', error.message);
  process.exit(2);
}

const headers = {
  Authorization: 'Bearer ' + apiKey,
  'Content-Type': 'application/json'
};

async function main() {
  const modelsResponse = await fetch(origin + '/v1/models', {
    headers,
    signal: AbortSignal.timeout(20000)
  });
  if (!modelsResponse.ok) {
    throw new Error('Model endpoint health check failed with HTTP ' + modelsResponse.status + '.');
  }

  const modelData = await modelsResponse.json();
  if (!Array.isArray(modelData.data) || modelData.data.length === 0) {
    throw new Error('The model endpoint returned no loaded models.');
  }

  const completionResponse = await fetch(origin + '/v1/chat/completions', {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: 'You are Orbita Model. Reply briefly and clearly.' },
        { role: 'user', content: 'Reply with the exact text ORBITA_MODEL_OK.' }
      ],
      max_tokens: 48,
      temperature: 0
    })
  });

  if (!completionResponse.ok) {
    throw new Error('Chat completion smoke test failed with HTTP ' + completionResponse.status + '.');
  }

  const result = await completionResponse.json();
  const reply = String(result.choices?.[0]?.message?.content || '').trim();
  if (!reply) {
    throw new Error('The model endpoint returned an empty completion.');
  }

  console.log('Inference endpoint: reachable');
  console.log('Loaded models:', modelData.data.map(item => String(item.id || 'unknown')).join(', '));
  console.log('Completion received:', reply.slice(0, 300));
}

main().catch(error => {
  console.error('Orbita inference smoke test failed:', error.message);
  process.exitCode = 1;
});
