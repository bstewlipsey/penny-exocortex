'use strict';

const ExocortexEngine = require('./exocortex_engine.js');
const pennyIo = require('./penny_io.js');

const VALID_LLM_PROVIDERS = Object.freeze([
  'gemini',
  'openai_compatible',
  'ollama'
]);

const DEFAULT_LLM_PROFILES = Object.freeze({
  gemini: {
    provider: 'gemini',
    model: 'gemini-flash-latest',
    base_url: 'https://generativelanguage.googleapis.com',
    tokenize_before_llm: true
  },
  openai_compatible: {
    provider: 'openai_compatible',
    model: 'gpt-4o-mini',
    base_url: 'https://api.openai.com/v1/chat/completions',
    tokenize_before_llm: true
  },
  ollama: {
    provider: 'ollama',
    model: 'qwen2.5:7b',
    base_url: 'http://127.0.0.1:11434/api/chat',
    tokenize_before_llm: false
  }
});

function makeErr(code, error, extra = {}) {
  return Object.assign({ ok: false, code, error: String(error || code) }, extra);
}

function normalizeLlmConfig(raw = {}) {
  const src = (raw && typeof raw === 'object') ? raw : {};
  const rawProvider = String(src.provider || 'gemini').trim().toLowerCase();
  const provider = VALID_LLM_PROVIDERS.includes(rawProvider) ? rawProvider : 'gemini';
  const def = DEFAULT_LLM_PROFILES[provider];
  return {
    provider,
    model: String(src.model || def.model).trim() || def.model,
    base_url: String(src.base_url || src.baseUrl || def.base_url).trim().replace(/\/+$/, '') || def.base_url,
    api_key: String(src.api_key !== undefined ? src.api_key : (src.apiKey || '')).trim(),
    tokenize_before_llm: src.tokenize_before_llm !== undefined
      ? Boolean(src.tokenize_before_llm)
      : (src.tokenizeBeforeLlm !== undefined ? Boolean(src.tokenizeBeforeLlm) : def.tokenize_before_llm)
  };
}

function maskLlmConfigForClient(cfg = {}) {
  const norm = normalizeLlmConfig(cfg);
  return {
    provider: norm.provider,
    model: norm.model,
    base_url: norm.base_url,
    tokenize_before_llm: norm.tokenize_before_llm,
    has_api_key: Boolean(norm.api_key),
    valid_providers: VALID_LLM_PROVIDERS
  };
}

function parseJsonFromLlmText(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return { reply: '' };
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (stripped.startsWith('{') && stripped.endsWith('}')) {
    try {
      const obj = JSON.parse(stripped);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return Object.assign({ reply: typeof obj.reply === 'string' ? obj.reply : stripped }, obj);
      }
    } catch (_) {}
  }
  return { reply: trimmed };
}

function resolveOpenAiEndpoint(baseUrl) {
  const clean = String(baseUrl || DEFAULT_LLM_PROFILES.openai_compatible.base_url).trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  if (clean.endsWith('/v1')) return `${clean}/chat/completions`;
  return clean;
}

function resolveOllamaEndpoint(baseUrl) {
  const clean = String(baseUrl || DEFAULT_LLM_PROFILES.ollama.base_url).trim().replace(/\/+$/, '');
  if (clean.endsWith('/api/chat') || clean.endsWith('/v1/chat/completions')) return clean;
  return `${clean}/api/chat`;
}

async function callSwappableLlm(opts = {}) {
  const rawProvider = String(opts.provider || 'gemini').trim().toLowerCase();
  if (!VALID_LLM_PROVIDERS.includes(rawProvider)) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_LLM_PROVIDER_UNSUPPORTED,
      `Unsupported LLM provider "${rawProvider}". Expected one of: ${VALID_LLM_PROVIDERS.join(', ')}`
    );
  }
  const def = DEFAULT_LLM_PROFILES[rawProvider];
  const model = String(opts.model || def.model).trim() || def.model;
  const baseUrl = String(opts.baseUrl || opts.base_url || def.base_url).trim();
  const apiKey = String(opts.apiKey !== undefined ? opts.apiKey : (opts.api_key || '')).trim();
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Number(opts.timeoutMs) : 30000;
  const tokenizeBeforeLlm = opts.tokenizeBeforeLlm !== undefined
    ? Boolean(opts.tokenizeBeforeLlm)
    : (opts.tokenize_before_llm !== undefined ? Boolean(opts.tokenize_before_llm) : def.tokenize_before_llm);
  const accountSalt = String(opts.accountSalt || '').trim();
  const customTerms = Array.isArray(opts.customTerms) ? opts.customTerms : [];

  let outboundSys = String(opts.systemInstruction || '');
  let outboundPrompt = String(opts.prompt || '');
  const reverseMap = {};
  const forwardMap = {};
  let tokenizedOutbound = false;
  let detectionsCount = 0;

  if (tokenizeBeforeLlm && accountSalt) {
    const rSys = ExocortexEngine.tokenizeTextGraphBolt(outboundSys, {
      salt: accountSalt,
      custom_terms: customTerms,
      reverse_map: reverseMap,
      forward_map: forwardMap
    });
    const rPrompt = ExocortexEngine.tokenizeTextGraphBolt(outboundPrompt, {
      salt: accountSalt,
      custom_terms: customTerms,
      reverse_map: reverseMap,
      forward_map: forwardMap
    });
    if (!rSys.ok) return rSys;
    if (!rPrompt.ok) return rPrompt;
    outboundSys = rSys.tokenized_text;
    outboundPrompt = rPrompt.tokenized_text;
    detectionsCount = rSys.detections_count + rPrompt.detections_count;
    tokenizedOutbound = true;
  }

  let parsed = null;
  let reply = '';

  if (rawProvider === 'gemini') {
    if (!apiKey) {
      return makeErr(ExocortexEngine.ERROR_CODES.ERR_LLM_NO_API_KEY, 'Gemini API key is required.');
    }
    if (typeof opts.callGeminiFallback !== 'function') {
      return makeErr(ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR, 'Gemini transport callback is unavailable.');
    }
    try {
      parsed = await opts.callGeminiFallback(apiKey, model, outboundSys, outboundPrompt);
      reply = parsed && typeof parsed.reply === 'string' ? parsed.reply : '';
    } catch (err) {
      return makeErr(
        (err && err.errorCode) || ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR,
        err && err.message ? err.message : 'GEMINI_ERROR',
        { http_status: (err && err.statusCode) || null }
      );
    }
  } else if (rawProvider === 'openai_compatible') {
    const endpoint = resolveOpenAiEndpoint(baseUrl);
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const messages = [];
    if (outboundSys) messages.push({ role: 'system', content: outboundSys });
    messages.push({ role: 'user', content: outboundPrompt });
    try {
      const resp = await pennyIo.httpRequestRaw(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, messages, temperature: 0.2 }),
        timeoutMs
      });
      if (!resp.ok) {
        return makeErr(
          resp.status === 404 ? ExocortexEngine.ERROR_CODES.ERR_LLM_MODEL_404 : ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR,
          `OpenAI-compatible LLM HTTP ${resp.status}`,
          { http_status: resp.status }
        );
      }
      const rawText = resp.json && resp.json.choices && resp.json.choices[0] && resp.json.choices[0].message
        ? String(resp.json.choices[0].message.content || '')
        : '';
      if (!rawText.trim()) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_LLM_EMPTY_RESPONSE, 'LLM returned empty response.');
      }
      parsed = parseJsonFromLlmText(rawText);
      reply = parsed.reply || rawText;
    } catch (err) {
      return makeErr(ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR, err.message);
    }
  } else if (rawProvider === 'ollama') {
    const endpoint = resolveOllamaEndpoint(baseUrl);
    const messages = [];
    if (outboundSys) messages.push({ role: 'system', content: outboundSys });
    messages.push({ role: 'user', content: outboundPrompt });
    try {
      const resp = await pennyIo.httpRequestRaw(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: false }),
        timeoutMs
      });
      if (!resp.ok) {
        return makeErr(
          resp.status === 404 ? ExocortexEngine.ERROR_CODES.ERR_LLM_MODEL_404 : ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR,
          `Ollama LLM HTTP ${resp.status}`,
          { http_status: resp.status }
        );
      }
      const rawText = (resp.json && resp.json.message && typeof resp.json.message.content === 'string')
        ? resp.json.message.content
        : (resp.json && resp.json.choices && resp.json.choices[0] && resp.json.choices[0].message
            ? String(resp.json.choices[0].message.content || '')
            : '');
      if (!rawText.trim()) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_LLM_EMPTY_RESPONSE, 'Ollama returned empty response.');
      }
      parsed = parseJsonFromLlmText(rawText);
      reply = parsed.reply || rawText;
    } catch (err) {
      return makeErr(ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR, err.message);
    }
  }

  if (tokenizedOutbound && Object.keys(reverseMap).length > 0) {
    parsed = ExocortexEngine.detokenizeNetworkResult(parsed || { reply }, reverseMap);
    reply = ExocortexEngine.detokenizeTextGraphBolt(reply, reverseMap);
    if (parsed && typeof parsed === 'object') parsed.reply = reply;
  }

  return {
    ok: true,
    provider: rawProvider,
    model,
    reply,
    parsed: parsed || { reply },
    tokenized_outbound: tokenizedOutbound,
    detections_count: detectionsCount
  };
}

module.exports = {
  VALID_LLM_PROVIDERS,
  DEFAULT_LLM_PROFILES,
  normalizeLlmConfig,
  maskLlmConfigForClient,
  callSwappableLlm
};
