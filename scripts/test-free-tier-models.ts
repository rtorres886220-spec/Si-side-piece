import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import dotenv from 'dotenv';
import {
  DEFAULT_MODEL_ID,
  DEPRECATED_MODELS,
  FREE_TIER_MODELS,
  PAID_EXCLUDED_MODELS,
  SELECTABLE_TEXT_MODELS,
  buildTestPcm16Base64,
  buildTestWavBase64,
  clampThinkingLevelForModel,
  getModelSpec,
  normalizeJsonSchemaTypes,
  resolveThinkingLevelForRole,
  sanitizeGenerationConfigForModel,
  sanitizeSecret,
  validateTextModelSelection,
} from '../src/modelRegistry.ts';
import { getGeminiClients, probeAllFreeTierModels } from '../src/geminiClients.ts';

dotenv.config();

test('default model is gemini-3.5-flash-lite and all 13 free-tier models are registered', () => {
  assert.equal(DEFAULT_MODEL_ID, 'gemini-3.5-flash-lite');
  const ids = new Set(FREE_TIER_MODELS.map((m) => m.id));
  const expected = [
    'gemini-3.5-flash-lite',
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-flash-latest',
    'gemini-3.5-transcribe',
    'gemini-3.8-flash-lite-tts',
    'gemini-3.8-flash-tts',
    'gemini-4-live',
    'gemini-3.5-transcribe-live',
    'gemini-4-live-translate',
    'gemini-embedding-2',
    'gemini-decision-2',
    'gemini-decision-1',
  ];
  for (const id of expected) {
    assert.ok(ids.has(id), `Missing free-tier model: ${id}`);
  }
  assert.equal(SELECTABLE_TEXT_MODELS.length, 3);
});

test('strictly excludes paid-only and deprecated models', () => {
  for (const m of FREE_TIER_MODELS) {
    assert.ok(!PAID_EXCLUDED_MODELS.has(m.id), `Paid model leaked into registry: ${m.id}`);
    assert.ok(!DEPRECATED_MODELS.has(m.id), `Deprecated model leaked into registry: ${m.id}`);
  }
  for (const paid of ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-argon', 'gemini-omni-1.2-flash', 'genie-4', 'lyria-4']) {
    const res = validateTextModelSelection(paid);
    assert.equal(res.ok, false);
    assert.equal((res as any).status, 400);
  }
  for (const dep of ['gemini-1.5-flash', 'gemini-2.0-flash', 'gemini-pro', 'lyria-realtime-exp']) {
    const res = validateTextModelSelection(dep);
    assert.equal(res.ok, false);
    assert.equal((res as any).status, 400);
  }
});

test('gemini-flash-latest alias is blocked until verified by live probe', () => {
  const unverified = validateTextModelSelection('gemini-flash-latest', new Set());
  assert.equal(unverified.ok, false);
  const verified = validateTextModelSelection('gemini-flash-latest', new Set(['gemini-flash-latest']));
  assert.equal(verified.ok, true);
});

test('role-to-thinking mapping enforces max on answers and adaptive on clicks', () => {
  assert.equal(resolveThinkingLevelForRole('gemini-3.5-flash-lite', 'answer'), 'high');
  assert.equal(resolveThinkingLevelForRole('gemini-3.5-flash-lite', 'action_route'), 'medium');

  assert.equal(resolveThinkingLevelForRole('gemini-helium', 'answer'), 'xhigh');
  assert.equal(resolveThinkingLevelForRole('gemini-helium', 'plan'), 'xhigh');
  assert.equal(resolveThinkingLevelForRole('gemini-helium', 'action_route'), 'medium');

  assert.equal(resolveThinkingLevelForRole('gemini-4-hydrogen', 'answer'), 'xhigh');
  assert.equal(resolveThinkingLevelForRole('gemini-4-hydrogen', 'critic'), 'xhigh');
  assert.equal(resolveThinkingLevelForRole('gemini-4-hydrogen', 'action_route'), 'medium');

  // Live API caps at HIGH (XHIGH closes WS 1007)
  assert.equal(resolveThinkingLevelForRole('gemini-4-live', 'live'), 'high');
  assert.equal(resolveThinkingLevelForRole('gemini-4-live', 'answer'), 'high');
  assert.equal(resolveThinkingLevelForRole('gemini-4-live', 'action_route'), 'minimal');

  // Non-thinking surfaces must omit thinking_level
  for (const id of [
    'gemini-3.5-transcribe',
    'gemini-3.8-flash-lite-tts',
    'gemini-3.8-flash-tts',
    'gemini-3.5-transcribe-live',
    'gemini-4-live-translate',
    'gemini-embedding-2',
    'gemini-decision-2',
    'gemini-decision-1',
  ]) {
    assert.equal(resolveThinkingLevelForRole(id, 'answer'), undefined, `Expected no thinking for ${id}`);
  }
});

test('parameter sanitizer strips forbidden params and clamps unsupported levels', () => {
  const helium = sanitizeGenerationConfigForModel(
    'gemini-helium',
    { temperature: 0.5, top_p: 0.9, top_k: 40, thinking_budget: 1024, maxOutputTokens: 4096 },
    'answer',
    'interactions'
  );
  assert.equal(helium.temperature, undefined);
  assert.equal(helium.top_p, undefined);
  assert.equal(helium.top_k, undefined);
  assert.equal(helium.thinking_budget, undefined);
  assert.equal(helium.thinking_level, 'xhigh');
  assert.equal(helium.max_output_tokens, 4096);

  const hydrogen = sanitizeGenerationConfigForModel(
    'gemini-4-hydrogen',
    { temperature: 0.2, thinkingLevel: 'minimal' },
    'action_route',
    'generateContent'
  );
  assert.equal(hydrogen.temperature, undefined);
  assert.deepEqual(hydrogen.thinkingConfig, { thinkingLevel: 'LOW' });

  const lite = sanitizeGenerationConfigForModel(
    'gemini-3.5-flash-lite',
    { temperature: 0.1, thinkingLevel: 'xhigh' },
    'answer',
    'generateContent'
  );
  assert.equal(lite.temperature, undefined);
  assert.deepEqual(lite.thinkingConfig, { thinkingLevel: 'HIGH' });

  assert.equal(clampThinkingLevelForModel('gemini-4-live', 'xhigh'), 'high');
  assert.equal(clampThinkingLevelForModel('gemini-4-hydrogen', 'minimal'), 'low');
});

test('normalizeJsonSchemaTypes converts legacy uppercase schema types recursively', () => {
  const raw = {
    type: 'OBJECT',
    properties: {
      steps: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            index: { type: 'INTEGER' },
            confidence: { type: 'NUMBER' },
            done: { type: 'BOOLEAN' },
            label: { type: 'STRING' },
          },
        },
      },
    },
  };
  const normalized = normalizeJsonSchemaTypes(raw);
  assert.equal(normalized.type, 'object');
  assert.equal(normalized.properties.steps.type, 'array');
  assert.equal(normalized.properties.steps.items.type, 'object');
  assert.equal(normalized.properties.steps.items.properties.index.type, 'integer');
  assert.equal(normalized.properties.steps.items.properties.confidence.type, 'number');
  assert.equal(normalized.properties.steps.items.properties.done.type, 'boolean');
  assert.equal(normalized.properties.steps.items.properties.label.type, 'string');
});

test('v1beta isolation flags match official SDK 3.x requirements', () => {
  for (const id of [
    'gemini-3.5-transcribe',
    'gemini-3.8-flash-lite-tts',
    'gemini-3.8-flash-tts',
    'gemini-4-live',
    'gemini-3.5-transcribe-live',
    'gemini-4-live-translate',
    'gemini-decision-2',
    'gemini-decision-1',
  ]) {
    const spec = getModelSpec(id);
    assert.ok(spec);
    assert.equal(spec.apiVersion, 'v1beta', `${id} must use v1beta`);
  }
});

test('installed @google/genai SDK satisfies >= 3.2.0 for xhigh and Decisions API', () => {
  const pkg = JSON.parse(fs.readFileSync('node_modules/@google/genai/package.json', 'utf8'));
  const version: string = pkg.version;
  const [major, minor] = version.split('.').map(Number);
  assert.ok(major > 3 || (major === 3 && minor >= 2), `Expected @google/genai >= 3.2.0, got ${version}`);
});

test('extension core.js exports parity helpers, keeps baseline THINKING_PROFILES, and preserves user model selection', () => {
  const code = fs.readFileSync('public/agents/core.js', 'utf8');
  const mod: any = { exports: {} };
  const fn = new Function('module', 'exports', code);
  fn(mod, mod.exports);
  const Core = mod.exports;

  assert.equal(Core.getThinkingProfile('router').thinkingLevel, 'MEDIUM');
  assert.equal(Core.getThinkingProfile('answer').thinkingLevel, 'HIGH');
  assert.equal(Core.getModelThinkingForRole('gemini-helium', 'answer'), 'XHIGH');
  assert.equal(Core.getModelThinkingForRole('gemini-helium', 'action'), 'MEDIUM');
  assert.equal(Core.getModelThinkingForRole('gemini-4-hydrogen', 'answer'), 'XHIGH');
  assert.equal(Core.getModelThinkingForRole('gemini-4-hydrogen', 'action'), 'MEDIUM');
  assert.equal(Core.resolveEffectiveModel('gemini-helium', 'action'), 'gemini-helium');
  assert.equal(Core.resolveEffectiveModel('gemini-4-hydrogen', 'action'), 'gemini-4-hydrogen');
  assert.equal(Core.resolveEffectiveModel('gemini-flash-latest', 'answer'), 'gemini-flash-latest');
  assert.equal(Core.sanitizeModelThinkingLevel('gemini-4-hydrogen', 'MINIMAL'), 'LOW');
  assert.equal(Core.sanitizeModelThinkingLevel('gemini-3.5-flash-lite', 'XHIGH'), 'HIGH');
  assert.equal(Core.supportsModelTemperature('gemini-helium'), false);
  assert.equal(Core.supportsModelTemperature('gemini-4-hydrogen'), false);
  assert.equal(Core.supportsModelTemperature('gemini-3.5-flash-lite'), false);
});

test('server and client integration checks align Interactions API, security guards, and all free-tier modalities', () => {
  const serverCode = fs.readFileSync('server.ts', 'utf8');
  const bgCode = fs.readFileSync('public/background.js', 'utf8');
  const spCode = fs.readFileSync('public/sidepanel.js', 'utf8');
  const appCode = fs.readFileSync('src/App.tsx', 'utf8');
  const geminiClientsCode = fs.readFileSync('src/geminiClients.ts', 'utf8');

  const modCode = fs.readFileSync('src/modalityClients.ts', 'utf8');

  // Server alignment & strict origin security
  assert.match(serverCode, /app\.post\('\/api\/models\/verify',\s*rateLimiter/);
  assert.match(serverCode, /clients\.ai\.interactions\.create/);
  assert.match(serverCode, /thinkingLevel:\s*'ADAPTIVE'/);
  assert.match(serverCode, /isAllowedOrigin/);
  assert.match(serverCode, /isAuthorizedProxyRequest\(_req, proxyToken\)/);
  assert.match(serverCode, /SIDEKICK_PROXY_SECRET/);
  assert.match(serverCode, /transcript,\s*text:\s*transcript/);
  assert.match(serverCode, /req\.body\?\.voiceName/);
  assert.match(serverCode, /isRankMode/);
  assert.match(serverCode, /isGateShorthand/);
  assert.match(geminiClientsCode, /setupComplete|serverContent|toolCall/);

  // Extension background proxy + modality handlers
  assert.match(bgCode, /GET_SERVER_MODELS/);
  assert.match(bgCode, /VERIFY_FREE_TIER_MODELS/);
  assert.match(bgCode, /CALL_EMBEDDINGS_RANK/);
  assert.match(bgCode, /DECISIONS_API_CONSEQUENTIAL/);
  const streamCode = bgCode.slice(bgCode.indexOf('async function streamThroughServer'));
  assert.match(streamCode, /prompt, history, systemInstruction, model, role, verifyWeb, screenshotDataUrl,/);
  assert.match(streamCode, /generationConfig:\s*\{[^}]*maxOutputTokens/);
  assert.match(streamCode, /\/api\/gemini\/stream/);

  // Extension sidepanel & Web preview modalities wire alignment
  assert.match(spCode, /hasVerifiedAlias/);
  assert.match(spCode, /summary\.passed/);
  assert.match(spCode, /\/api\/transcribe/);
  assert.match(spCode, /\/api\/tts/);
  assert.match(spCode, /\/ws\/live/);
  assert.match(spCode, /if \(msg\.ready\)/);
  assert.match(spCode, /audio:\s*arrayBufferToBase64/);
  assert.match(spCode, /CALL_EMBEDDINGS_RANK/);
  assert.match(modCode, /if \(msg\.ready\)/);
  assert.match(modCode, /audio:\s*arrayBufferToBase64/);
  assert.match(appCode, /gemini-flash-latest/);
  assert.match(appCode, /handleToggleLiveVoice/);
  assert.match(appCode, /evaluateDecisionGate/);
  assert.match(appCode, /rankTextsByEmbedding/);
  assert.match(appCode, /action_recovery/);
  assert.match(appCode, /action_route/);
});

test('audio fixture builders produce valid WAV header and PCM bytes, and secret redactor works', () => {
  const wav = Buffer.from(buildTestWavBase64(16000, 100), 'base64');
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  const pcm = Buffer.from(buildTestPcm16Base64(16000, 100), 'base64');
  assert.ok(pcm.length > 0 && pcm.length % 2 === 0);
  assert.equal(sanitizeSecret('Error with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456'), 'Error with [REDACTED_API_KEY]');
});

test('live probe executes against GEMINI_API_KEY when configured (skips honestly if missing)', async (t) => {
  const clients = getGeminiClients();
  if (!clients) {
    t.skip('GEMINI_API_KEY not injected in this shell; live probes run via POST /api/models/verify when attached in Settings > Secrets.');
    return;
  }
  const { results, summary } = await probeAllFreeTierModels(clients);
  console.log(`\nLive Free-Tier Probe Summary: ${summary.passed}/${summary.total} passed`);
  for (const r of results) {
    console.log(`  [${r.ok ? 'OK' : r.httpStatus}] ${r.model} (thinking=${r.thinkingSent ?? 'none'}, ${r.latencyMs}ms): ${r.ok ? r.detail : r.errorMessage || r.detail}`);
  }
  assert.ok(summary.total === FREE_TIER_MODELS.length);
});
