import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebsiteGenerator, websiteModels } from '../utils/websiteAI.js';

const page = { title: 'Home', html: '<h1>Hello</h1>', css: 'h1{color:red}', summary: ['Updated hero'] };
test('OpenAI uses Responses structured output and keeps credentials out of model metadata', async () => {
  let request;
  const env = { OPENAI_API_KEY: 'test-secret', WEB_BUILDER_MODEL: 'gpt-4.1' };
  const generate = createWebsiteGenerator({ env, fetchImpl: async (url, options) => {
    request = { url, ...options, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(page) }] }] }) };
  } });
  assert.deepEqual(await generate({ system: 'Build', prompt: 'Bakery', context: 'Business' }), page);
  assert.equal(request.url, 'https://api.openai.com/v1/responses');
  assert.equal(request.body.model, 'gpt-4.1');
  assert.equal(request.body.store, false);
  assert.equal(request.body.text.format.strict, true);
  assert.equal(request.headers.Authorization, 'Bearer test-secret');
  assert.equal(JSON.stringify(websiteModels(env)).includes('test-secret'), false);
});
test('Missing keys, unknown models and provider failures give safe actionable errors', async () => {
  await assert.rejects(createWebsiteGenerator({ env: {} })({ prompt: 'test' }), /OPENAI_API_KEY/);
  await assert.rejects(createWebsiteGenerator({ env: {} })({ modelId: 'forged', prompt: 'test' }), /Unknown website AI model/);
  const generate = createWebsiteGenerator({ env: { OPENAI_API_KEY: 'secret' }, fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(generate({ prompt: 'test' }), /quota/);
});
test('Existing alternate provider model selections route to their own provider', async () => {
  for (const [provider, key, body] of [
    ['anthropic', 'ANTHROPIC_API_KEY', { content: [{ type: 'text', text: JSON.stringify(page) }] }],
    ['gemini', 'GEMINI_API_KEY', { candidates: [{ content: { parts: [{ text: JSON.stringify(page) }] } }] }],
    ['grok', 'GROK_API_KEY', { choices: [{ message: { content: JSON.stringify(page) } }] }],
  ]) {
    const env = { [key]: 'fixture' };
    const model = websiteModels(env).models.find(model => model.provider === provider);
    let url;
    const generate = createWebsiteGenerator({ env, fetchImpl: async endpoint => { url = endpoint; return { ok: true, json: async () => body }; } });
    assert.deepEqual(await generate({ modelId: model.id, system: 'Build', prompt: 'Home' }), page);
    assert.match(url, new RegExp(provider === 'grok' ? 'x.ai' : provider === 'gemini' ? 'googleapis' : 'anthropic'));
  }
});
test('Malformed and truncated generations cannot become accepted drafts', async () => {
  for (const body of [{ status: 'incomplete' }, { output: [{ content: [{ type: 'output_text', text: 'not json' }] }] }]) {
    const generate = createWebsiteGenerator({ env: { OPENAI_API_KEY: 'fixture' }, fetchImpl: async () => ({ ok: true, json: async () => body }) });
    await assert.rejects(generate({ system: 'Build', prompt: 'Home' }), /incomplete|invalid page/);
  }
});


test('latest Sol is the default and uses supported reasoning with structured output', async () => {
  let payload;
  const env = { OPENAI_API_KEY: 'fixture' };
  const generate = createWebsiteGenerator({ env, fetchImpl: async (_url, options) => {
    payload = JSON.parse(options.body);
    return { ok: true, json: async () => ({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(page) }] }] }) };
  } });
  await generate({ system: 'Build', prompt: 'Home' });
  assert.equal(websiteModels(env).defaultId, 'gpt-6.1-sol');
  assert.equal(payload.model, 'gpt-6.1-sol');
  assert.deepEqual(payload.reasoning, { effort: 'low' });
  assert.equal(payload.text.format.strict, true);
  assert.equal('temperature' in payload, false);
  for (const id of ['gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-astra', 'gpt-6-luna']) {
    assert.ok(websiteModels(env).models.some(model => model.id === id && model.available));
  }
});
