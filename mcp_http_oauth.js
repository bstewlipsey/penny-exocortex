'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function sha256Buf(str) {
  return crypto.createHash('sha256').update(String(str || ''), 'utf8').digest();
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str || ''), 'utf8').digest('hex');
}

function sha256Base64Url(str) {
  return crypto.createHash('sha256').update(String(str || ''), 'utf8').digest('base64url');
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  return crypto.timingSafeEqual(sha256Buf(a), sha256Buf(b));
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRequestOrigin(req) {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  const proto = protoHeader || (hostHeader.endsWith('.trycloudflare.com') ? 'https' : 'http');
  return `${proto}://${hostHeader}`;
}

function readRawBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseParamsBody(raw, contentType) {
  const ctype = String(contentType || '').toLowerCase();
  if (ctype.includes('application/json')) {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  }
  const params = new URLSearchParams(raw || '');
  const out = {};
  for (const [k, v] of params.entries()) out[k] = v;
  return out;
}

function parseBasicAuth(req) {
  const auth = String(req.headers.authorization || '');
  if (!auth.toLowerCase().startsWith('basic ')) return null;
  try {
    const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    if (idx < 0) return null;
    const rawId = decoded.slice(0, idx);
    const rawSecret = decoded.slice(idx + 1);
    const tryDecode = (s) => {
      try { return decodeURIComponent(s); } catch { return s; }
    };
    return {
      clientId: tryDecode(rawId),
      clientSecret: tryDecode(rawSecret),
    };
  } catch {
    return null;
  }
}

function writeJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function writeHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(html);
}

function isValidRedirectUri(uriStr) {
  try {
    const u = new URL(String(uriStr || ''));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function createMcpHttpOauthHandler({ dataDir, serverName = 'penny-mcp', mcpPath = '/mcp', dispatchRpcRequest, getTools }) {
  const storePath = dataDir ? path.join(dataDir, 'exocortex_mcp_oauth.json') : null;
  const tokenPath = dataDir ? path.join(dataDir, 'exocortex_mcp_oauth_tokens.json') : null;
  const authCodes = new Map();
  const accessTokens = new Map();
  const refreshTokens = new Map();
  // Serialize remote HTTP /mcp RPC calls so concurrent Gemini requests never race on state files.
  let rpcQueue = Promise.resolve();

  function enqueueRpc(fn) {
    const next = rpcQueue.then(fn, fn);
    rpcQueue = next.catch(() => {});
    return next;
  }

  function pruneExpiredAuthCodes() {
    const now = Date.now();
    for (const [k, v] of authCodes) {
      if (!v || v.expiresAt <= now) authCodes.delete(k);
    }
  }

  // Persist hashed access/refresh tokens so a Penny server restart does not silently
  // disconnect remote clients like Gemini (they keep using the same Bearer/refresh token).
  function loadTokens() {
    if (!tokenPath || !fs.existsSync(tokenPath)) return;
    try {
      const saved = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
      const now = Date.now();
      for (const [k, v] of Object.entries((saved && saved.access) || {})) {
        if (v && v.expiresAt > now) accessTokens.set(k, v);
      }
      for (const [k, v] of Object.entries((saved && saved.refresh) || {})) {
        if (v && v.expiresAt > now) refreshTokens.set(k, v);
      }
    } catch (err) {
      console.error('[mcp-oauth] Could not load saved tokens:', err.message);
    }
  }

  function persistTokens() {
    if (!tokenPath) return;
    const now = Date.now();
    const access = {};
    const refresh = {};
    for (const [k, v] of accessTokens) {
      if (v.expiresAt > now) access[k] = v; else accessTokens.delete(k);
    }
    for (const [k, v] of refreshTokens) {
      if (v.expiresAt > now) refresh[k] = v; else refreshTokens.delete(k);
    }
    try {
      fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
      const tmp = `${tokenPath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify({ access, refresh }, null, 2), 'utf8');
      fs.renameSync(tmp, tokenPath);
    } catch (err) {
      console.error('[mcp-oauth] Could not save tokens:', err.message);
    }
  }

  loadTokens();

  function loadOrInitStore() {
    let store = null;
    if (storePath && fs.existsSync(storePath)) {
      try {
        store = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      } catch (_) {}
    }
    if (!store || typeof store !== 'object') store = {};
    let changed = false;
    if (!store.staticClient || typeof store.staticClient !== 'object') {
      store.staticClient = {
        client_id: process.env.PENNY_MCP_CLIENT_ID || 'penny-mcp-client',
        client_secret: process.env.PENNY_MCP_CLIENT_SECRET || crypto.randomBytes(24).toString('hex'),
        client_name: 'Penny Static MCP Client',
        token_endpoint_auth_method: 'client_secret_post',
        created_at: new Date().toISOString(),
      };
      changed = true;
    } else {
      if (process.env.PENNY_MCP_CLIENT_ID && store.staticClient.client_id !== process.env.PENNY_MCP_CLIENT_ID) {
        store.staticClient.client_id = process.env.PENNY_MCP_CLIENT_ID;
        changed = true;
      }
      if (process.env.PENNY_MCP_CLIENT_SECRET && store.staticClient.client_secret !== process.env.PENNY_MCP_CLIENT_SECRET) {
        store.staticClient.client_secret = process.env.PENNY_MCP_CLIENT_SECRET;
        changed = true;
      }
    }
    if (!store.dcrClients || typeof store.dcrClients !== 'object') {
      store.dcrClients = {};
      changed = true;
    }
    if (changed && storePath) {
      fs.mkdirSync(path.dirname(storePath), { recursive: true });
      const tmp = `${storePath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmp, storePath);
    }
    return store;
  }

  function saveStore(store) {
    if (!storePath) return;
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    const tmp = `${storePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, storePath);
  }

  function renderAuthorizeForm({ clientId, redirectUri, state, scope, codeChallenge, codeChallengeMethod, errorMsg = '' }) {
    const errHtml = errorMsg
      ? `<div style="background:#fee2e2;color:#991b1b;padding:10px 12px;border-radius:8px;margin-bottom:14px;font-size:13px;">${escapeHtml(errorMsg)}</div>`
      : '';
    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Authorize ${escapeHtml(serverName)}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:24px;">
  <div style="max-width:460px;margin:40px auto;background:#1e293b;border:1px solid #334155;border-radius:14px;padding:24px;">
    <h2 style="margin:0 0 8px 0;font-size:20px;">Connect ${escapeHtml(serverName)}</h2>
    <p style="margin:0 0 16px 0;font-size:13px;color:#94a3b8;">Authorize remote MCP tool access for this client.</p>
    <div style="background:#0f172a;border:1px solid #334155;border-radius:8px;padding:12px;font-size:12px;margin-bottom:16px;word-break:break-all;">
      <div><strong>Client ID:</strong> ${escapeHtml(clientId)}</div>
      <div style="margin-top:4px;"><strong>Redirect URI:</strong> ${escapeHtml(redirectUri)}</div>
      <div style="margin-top:4px;"><strong>Scope:</strong> ${escapeHtml(scope || 'mcp:tools')}</div>
    </div>
    ${errHtml}
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="response_type" value="code" />
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
      <input type="hidden" name="state" value="${escapeHtml(state)}" />
      <input type="hidden" name="scope" value="${escapeHtml(scope)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}" />
      <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">Penny MCP Admin Secret</label>
      <input type="password" name="secret" required placeholder="Paste client_secret from exocortex_mcp_oauth.json" style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #475569;background:#0f172a;color:#f8fafc;margin-bottom:14px;" />
      <button type="submit" style="width:100%;padding:12px;border:0;border-radius:8px;background:#2563eb;color:#fff;font-weight:600;font-size:14px;cursor:pointer;">Approve & Connect</button>
    </form>
  </div>
</body>
</html>`;
  }

  function findClient(store, clientId) {
    if (!clientId) return null;
    if (store.staticClient && store.staticClient.client_id === clientId) {
      return { ...store.staticClient, isStatic: true };
    }
    const dcr = store.dcrClients && store.dcrClients[clientId];
    return dcr ? { ...dcr, isStatic: false } : null;
  }

  function issueTokens(clientId, scope) {
    const now = Date.now();
    const accessToken = `penny_oa_${crypto.randomBytes(24).toString('hex')}`;
    const refreshToken = `penny_or_${crypto.randomBytes(24).toString('hex')}`;
    accessTokens.set(sha256Hex(accessToken), {
      clientId,
      scope: scope || 'mcp:tools',
      expiresAt: now + 3600 * 1000,
    });
    refreshTokens.set(sha256Hex(refreshToken), {
      clientId,
      scope: scope || 'mcp:tools',
      expiresAt: now + 30 * 86400 * 1000,
    });
    persistTokens();
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: refreshToken,
      scope: scope || 'mcp:tools',
    };
  }

  // Ensure credential file exists at boot so user can inspect path if needed
  const initStore = loadOrInitStore();
  let memoryStore = initStore;

  function getStore() {
    if (!storePath) return memoryStore;
    memoryStore = loadOrInitStore();
    return memoryStore;
  }

  async function tryHandle(req, res, parsedUrl) {
    const pathname = parsedUrl.pathname;
    const method = String(req.method || 'GET').toUpperCase();
    const origin = getRequestOrigin(req);

    if (
      method === 'GET' &&
      (pathname === '/.well-known/oauth-protected-resource' ||
        pathname === `/.well-known/oauth-protected-resource${mcpPath}`)
    ) {
      writeJson(res, 200, {
        resource: `${origin}${mcpPath}`,
        authorization_servers: [origin],
        bearer_methods_supported: ['header'],
        scopes_supported: ['mcp:tools'],
      });
      return true;
    }

    if (
      method === 'GET' &&
      (pathname === '/.well-known/oauth-authorization-server' ||
        pathname === `/.well-known/oauth-authorization-server${mcpPath}` ||
        pathname === '/.well-known/openid-configuration')
    ) {
      writeJson(res, 200, {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
        scopes_supported: ['mcp:tools'],
      });
      return true;
    }

    if (pathname === '/oauth/register' && method === 'POST') {
      let body = {};
      try {
        const raw = await readRawBody(req);
        body = JSON.parse(raw || '{}');
      } catch {
        writeJson(res, 400, { error: 'invalid_client_metadata', error_description: 'Invalid JSON body.' });
        return true;
      }
      const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter(isValidRedirectUri) : [];
      if (!redirectUris.length) {
        writeJson(res, 400, { error: 'invalid_redirect_uri', error_description: 'At least one valid redirect_uri is required.' });
        return true;
      }
      const authMethod = ['client_secret_basic', 'client_secret_post', 'none'].includes(body.token_endpoint_auth_method)
        ? body.token_endpoint_auth_method
        : 'client_secret_post';
      const clientId = `penny_dcr_${crypto.randomBytes(12).toString('hex')}`;
      const clientSecret = authMethod === 'none' ? undefined : crypto.randomBytes(24).toString('hex');
      const record = {
        client_id: clientId,
        ...(clientSecret ? { client_secret: clientSecret } : {}),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_secret_expires_at: 0,
        client_name: String(body.client_name || 'MCP Dynamic Client').slice(0, 120),
        redirect_uris: redirectUris,
        token_endpoint_auth_method: authMethod,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      };
      const store = getStore();
      store.dcrClients[clientId] = record;
      saveStore(store);
      writeJson(res, 201, record);
      return true;
    }

    if (pathname === '/oauth/authorize' && method === 'GET') {
      const responseType = parsedUrl.searchParams.get('response_type') || '';
      const clientId = parsedUrl.searchParams.get('client_id') || '';
      const redirectUri = parsedUrl.searchParams.get('redirect_uri') || '';
      const state = parsedUrl.searchParams.get('state') || '';
      const scope = parsedUrl.searchParams.get('scope') || 'mcp:tools';
      const codeChallenge = parsedUrl.searchParams.get('code_challenge') || '';
      const codeChallengeMethod = parsedUrl.searchParams.get('code_challenge_method') || '';

      if (responseType !== 'code' || !clientId || !isValidRedirectUri(redirectUri)) {
        writeHtml(res, 400, '<h3>Invalid OAuth request: response_type=code, client_id, and valid redirect_uri are required.</h3>');
        return true;
      }
      writeHtml(
        res,
        200,
        renderAuthorizeForm({ clientId, redirectUri, state, scope, codeChallenge, codeChallengeMethod })
      );
      return true;
    }

    if (pathname === '/oauth/authorize' && method === 'POST') {
      let body = {};
      try {
        const raw = await readRawBody(req);
        body = parseParamsBody(raw, req.headers['content-type']);
      } catch {
        writeHtml(res, 400, '<h3>Invalid form submission.</h3>');
        return true;
      }
      const clientId = String(body.client_id || '');
      const redirectUri = String(body.redirect_uri || '');
      const state = String(body.state || '');
      const scope = String(body.scope || 'mcp:tools');
      const codeChallenge = String(body.code_challenge || '');
      const codeChallengeMethod = String(body.code_challenge_method || '');
      const secret = String(body.secret || '');

      if (!clientId || !isValidRedirectUri(redirectUri)) {
        writeHtml(res, 400, '<h3>Invalid client_id or redirect_uri.</h3>');
        return true;
      }

      const store = getStore();
      if (!timingSafeEqualStr(secret, store.staticClient.client_secret)) {
        writeHtml(
          res,
          403,
          renderAuthorizeForm({
            clientId,
            redirectUri,
            state,
            scope,
            codeChallenge,
            codeChallengeMethod,
            errorMsg: 'Invalid Penny MCP admin secret. Check exocortex_mcp_oauth.json.',
          })
        );
        return true;
      }

      pruneExpiredAuthCodes();
      const code = crypto.randomBytes(24).toString('hex');
      authCodes.set(sha256Hex(code), {
        clientId,
        redirectUri,
        scope,
        codeChallenge,
        codeChallengeMethod,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });

      const target = new URL(redirectUri);
      target.searchParams.set('code', code);
      if (state) target.searchParams.set('state', state);
      res.writeHead(302, {
        Location: target.toString(),
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
      res.end();
      return true;
    }

    if (pathname === '/oauth/token' && method === 'POST') {
      let body = {};
      try {
        const raw = await readRawBody(req);
        body = parseParamsBody(raw, req.headers['content-type']);
      } catch {
        writeJson(res, 400, { error: 'invalid_request', error_description: 'Malformed token request body.' });
        return true;
      }

      const basic = parseBasicAuth(req);
      const clientId = String((basic && basic.clientId) || body.client_id || '');
      const clientSecret = String((basic && basic.clientSecret) || body.client_secret || '');
      const grantType = String(body.grant_type || '');
      const store = getStore();

      if (grantType === 'client_credentials') {
        if (
          clientId !== store.staticClient.client_id ||
          !timingSafeEqualStr(clientSecret, store.staticClient.client_secret)
        ) {
          writeJson(res, 401, { error: 'invalid_client', error_description: 'Invalid client credentials.' });
          return true;
        }
        writeJson(res, 200, issueTokens(clientId, String(body.scope || 'mcp:tools')));
        return true;
      }

      if (grantType === 'authorization_code') {
        const code = String(body.code || '');
        const redirectUri = String(body.redirect_uri || '');
        const codeVerifier = String(body.code_verifier || '');
        const codeKey = sha256Hex(code);
        const entry = authCodes.get(codeKey);
        authCodes.delete(codeKey);

        if (!entry || entry.expiresAt <= Date.now()) {
          writeJson(res, 400, { error: 'invalid_grant', error_description: 'Authorization code is missing or expired.' });
          return true;
        }
        if (clientId && entry.clientId !== clientId) {
          writeJson(res, 400, { error: 'invalid_grant', error_description: 'client_id mismatch.' });
          return true;
        }
        if (entry.redirectUri && redirectUri && entry.redirectUri !== redirectUri) {
          writeJson(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch.' });
          return true;
        }
        const client = findClient(store, entry.clientId);
        if (client && client.token_endpoint_auth_method !== 'none' && client.client_secret) {
          if (!timingSafeEqualStr(clientSecret, client.client_secret)) {
            writeJson(res, 401, { error: 'invalid_client', error_description: 'Invalid client_secret.' });
            return true;
          }
        }
        if (entry.codeChallenge) {
          if (entry.codeChallengeMethod && entry.codeChallengeMethod !== 'S256') {
            writeJson(res, 400, { error: 'invalid_grant', error_description: 'Unsupported code_challenge_method.' });
            return true;
          }
          if (!codeVerifier || !timingSafeEqualStr(sha256Base64Url(codeVerifier), entry.codeChallenge)) {
            writeJson(res, 400, { error: 'invalid_grant', error_description: 'PKCE code_verifier verification failed.' });
            return true;
          }
        }
        writeJson(res, 200, issueTokens(entry.clientId, entry.scope));
        return true;
      }

      if (grantType === 'refresh_token') {
        const rt = String(body.refresh_token || '');
        const rtKey = sha256Hex(rt);
        const entry = refreshTokens.get(rtKey);
        if (!entry || entry.expiresAt <= Date.now()) {
          refreshTokens.delete(rtKey);
          writeJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid or expired refresh_token.' });
          return true;
        }
        writeJson(res, 200, issueTokens(entry.clientId, entry.scope));
        return true;
      }

      writeJson(res, 400, { error: 'unsupported_grant_type', error_description: `Unsupported grant_type: ${grantType}` });
      return true;
    }

    if (pathname === mcpPath && (method === 'GET' || method === 'POST' || method === 'DELETE')) {
      const authHeader = String(req.headers.authorization || '');
      const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      const tokenEntry = bearer ? accessTokens.get(sha256Hex(bearer)) : null;
      if (!tokenEntry || tokenEntry.expiresAt <= Date.now()) {
        if (bearer) accessTokens.delete(sha256Hex(bearer));
        writeJson(
          res,
          401,
          { error: 'unauthorized', error_description: 'Valid OAuth Bearer token required.' },
          { 'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${mcpPath}"` }
        );
        return true;
      }

      const sessionHeader = String(req.headers['mcp-session-id'] || '').trim();
      const mcpHeaders = sessionHeader ? { 'Mcp-Session-Id': sessionHeader } : {};

      if (method === 'DELETE') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
          ...mcpHeaders,
        });
        res.end();
        return true;
      }

      if (method === 'GET') {
        const accept = String(req.headers.accept || '').toLowerCase();
        if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
          res.writeHead(405, {
            'Allow': 'POST, DELETE',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
            ...mcpHeaders,
          });
          res.end();
          return true;
        }
        const toolsList = typeof getTools === 'function' ? getTools() : require('./penny-mcp/server.js').TOOLS;
        writeJson(res, 200, {
          ok: true,
          name: serverName,
          version: '2.0.0',
          protocolVersion: '2025-03-26',
          tools: toolsList.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
        }, mcpHeaders);
        return true;
      }

      let rpc;
      try {
        const raw = await readRawBody(req);
        rpc = JSON.parse(raw || '{}');
      } catch {
        writeJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, mcpHeaders);
        return true;
      }

      if (Array.isArray(rpc)) {
        const responses = await enqueueRpc(async () => {
          const collected = [];
          for (const item of rpc) {
            const out = await dispatchRpcRequest(item);
            if (out && !out.isNotification && out.response) collected.push(out.response);
          }
          return collected;
        });
        if (!responses.length) {
          res.writeHead(202, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', ...mcpHeaders });
          res.end();
          return true;
        }
        writeJson(res, 200, responses, mcpHeaders);
        return true;
      }

      const out = await enqueueRpc(() => dispatchRpcRequest(rpc));
      if (out && out.isNotification) {
        res.writeHead(202, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', ...mcpHeaders });
        res.end();
        return true;
      }
      writeJson(res, 200, out.response, mcpHeaders);
      return true;
    }

    return false;
  }

  return { tryHandle, storePath };
}

module.exports = { createMcpHttpOauthHandler };
