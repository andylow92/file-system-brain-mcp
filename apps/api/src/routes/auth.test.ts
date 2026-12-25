import { generateKeyPairSync, X509Certificate } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';

import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_SPIFFE_ID_LENGTH,
  type AuditEntry,
  type AuthStatusResponse,
  type AuthTestResponse,
  type EditProposal,
  type HistoryItem,
  type HistoryVersion,
  type QuestionEntry,
} from '@repo/shared';

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

const TRUST_DOMAIN = 'example.org';

describe('optional SPIFFE auth', () => {
  let contentRoot = '';
  let baseUrl = '';
  let server: http.Server | undefined;
  /** Flipped per test to simulate remote callers without real networking. */
  let simulateLoopback = true;

  let privateKey: CryptoKey;
  let jwksInline = '';

  async function mint(
    sub: string,
    options: { aud?: string; lifetimeSeconds?: number; key?: CryptoKey } = {},
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const lifetime = options.lifetimeSeconds ?? 300;
    return new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setSubject(sub)
      .setAudience(options.aud ?? 'fsbrain')
      .setIssuedAt(now + Math.min(0, lifetime))
      .setExpirationTime(now + lifetime)
      .sign(options.key ?? privateKey);
  }

  async function api<T>(
    method: string,
    pathname: string,
    options: { body?: unknown; token?: string; actor?: string } = {},
  ): Promise<{ status: number; headers: Headers; body: ApiResponse<T> }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
    if (options.actor) headers['X-Actor'] = options.actor;
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    return {
      status: response.status,
      headers: response.headers,
      body: (await response.json()) as ApiResponse<T>,
    };
  }

  /** Configure + enable auth from the loopback owner surface. */
  async function enableAuth(extra: Record<string, unknown> = {}): Promise<void> {
    const wasLoopback = simulateLoopback;
    simulateLoopback = true;
    const result = await api('PUT', '/api/auth', {
      body: {
        trustDomain: TRUST_DOMAIN,
        jwks: { inline: jwksInline },
        enabled: true,
        ...extra,
      },
    });
    expect(result.status).toBe(200);
    simulateLoopback = wasLoopback;
  }

  beforeEach(async () => {
    contentRoot = await mkdtemp(path.join(os.tmpdir(), 'auth-routes-'));
    process.env.CONTENT_ROOT = contentRoot;
    process.env.FSBRAIN_ALLOWED_HOSTS = 'vault.example';
    simulateLoopback = true;
    vi.resetModules();

    const pair = await generateKeyPair('RS256', { extractable: true });
    privateKey = pair.privateKey;
    const jwk = await exportJWK(pair.publicKey);
    jwksInline = JSON.stringify({ keys: [{ ...jwk, alg: 'RS256', kid: 'test-key' }] });

    const { createServer } = await import('../server.js');
    // Like a real socket address, a request keeps the origin it arrived with,
    // even when an open stream is checked again later.
    const arrivedFrom = new WeakMap<http.IncomingMessage, boolean>();
    const created = createServer(undefined, {
      authIsLoopback: (req) => {
        const loopback = arrivedFrom.get(req) ?? simulateLoopback;
        arrivedFrom.set(req, loopback);
        return loopback;
      },
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, () => resolve()));
    const address = created.address();
    if (!address || typeof address === 'string') throw new Error('no address');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      if (!server) return resolve();
      server.close((error) => (error ? reject(error) : resolve()));
    });
    server = undefined;
    await rm(contentRoot, { recursive: true, force: true });
  });

  it('rejects a server RSA certificate paired with an unrelated EC key', async () => {
    const { createServer } = await import('../server.js');
    const cert = rootCertificates.find(
      (pem) => new X509Certificate(pem).publicKey.asymmetricKeyType === 'rsa',
    );
    if (!cert) throw new Error('Expected an RSA root certificate fixture.');
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const key = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(() => createServer(undefined, { tls: { cert, key } })).toThrow(/do not match/);
    const partial = `${cert}\n-----BEGIN CERTIFICATE-----`;
    expect(() => createServer(undefined, { tls: { cert: partial, key } })).toThrow(/incomplete/);
  });

  it('accepts text around PEM certificates but not a truncated one', async () => {
    const { validateTlsMaterial } = await import('../server.js');
    const [first, second] = rootCertificates;
    for (const ca of [
      `# Example Root CA\n${first}`,
      `Bag Attributes\n    localKeyID: 36 A7\nsubject=CN = a\nissuer=CN = a\n${first}\n# next\n${second}\n`,
    ]) {
      expect(() => validateTlsMaterial({ ca })).not.toThrow();
    }
    for (const ca of [
      '',
      '# only a comment',
      `${first}\n${second.slice(0, 200)}`,
      `${first.slice(0, 200)}\n${second}`,
      first.slice(first.indexOf('\n')),
    ]) {
      expect(() => validateTlsMaterial({ ca })).toThrow(/incomplete/);
    }
  });

  it('survives malformed and abandoned requests', async () => {
    /** Send raw bytes, optionally hang up without waiting, and return the status line. */
    const sendRaw = (raw: string, hangUp = false) =>
      new Promise<string>((resolve, reject) => {
        const socket = net.connect(Number(new URL(baseUrl).port), '127.0.0.1');
        let reply = '';
        socket.on('connect', () => {
          socket.write(raw);
          if (hangUp) setTimeout(() => socket.destroy(), 50);
        });
        socket.on('data', (chunk) => (reply += chunk));
        socket.on('error', reject);
        socket.on('close', () => resolve(reply.split('\r\n')[0]));
      });
    const request = (line: string, host = 'localhost') =>
      `${line} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n`;

    expect(await sendRaw(`${request('GET //')}\r\n`)).toContain('400');
    expect(await sendRaw(`${request('GET /api/tree', '[')}\r\n`)).toContain('403');
    // An unhandled rejection here would end the process (and fail this run).
    for (const line of ['PUT /api/auth', 'POST /api/auth/test', 'POST /api/file']) {
      await sendRaw(`${request(line)}Content-Length: 100\r\n\r\n{"`, true);
    }
    expect((await api('GET', '/health')).status).toBe(200);
  });

  it('is disabled by default: every route stays open, even for remote callers', async () => {
    simulateLoopback = false;
    const write = await api('POST', '/api/file', {
      body: { path: 'notes/open.md', content: '# open' },
    });
    expect(write.status).toBe(201);
    const tree = await api('GET', '/api/tree');
    expect(tree.status).toBe(200);
    const status = await api<AuthStatusResponse>('GET', '/api/auth');
    expect(status.body.data?.state).toBe('disabled');
    // Pre-auth behavior preserved: health includes the vault path.
    const health = await api<{ contentRoot?: string }>('GET', '/health');
    expect(health.body.data?.contentRoot).toBe(contentRoot);
  });

  it('redacts saved rules from anonymous remote callers while disabled', async () => {
    const agents = [{ id: 'spiffe://example.org/ops', match: 'exact', access: 'admin' }];
    const saved = await api<AuthStatusResponse>('PUT', '/api/auth', {
      body: { trustDomain: TRUST_DOMAIN, agents },
    });
    expect(saved.body.data?.agents).toEqual(agents);
    simulateLoopback = false;
    const remote = await api<AuthStatusResponse>('GET', '/api/auth');
    expect(remote.body.data?.caller).toEqual({ kind: 'open' });
    expect(remote.body.data?.agents).toBeUndefined();
  });

  it('only loopback can change auth settings while auth is disabled', async () => {
    simulateLoopback = false;
    const denied = await api('PUT', '/api/auth', {
      body: { trustDomain: 'attacker.example', enabled: true },
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error?.code).toBe('local_only');

    simulateLoopback = true;
    const allowed = await api<AuthStatusResponse>('PUT', '/api/auth', {
      body: { trustDomain: TRUST_DOMAIN },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.body.data?.trustDomain).toBe(TRUST_DOMAIN);
  });

  it('denies the owner exemption to rebound and cross-site browser requests', async () => {
    /** `fetch` won't send a forged Host, so speak HTTP directly. */
    function send(method: string, pathname: string, headers: Record<string, string>) {
      return new Promise<{ status?: number; body: ApiResponse<{ contentRoot?: string }> }>(
        (resolve, reject) => {
          const req = http.request(`${baseUrl}${pathname}`, { method, headers }, (res) => {
            let raw = '';
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => (raw += chunk));
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
          });
          req.on('error', reject);
          req.end(method === 'PUT' ? JSON.stringify({ audience: 'changed' }) : undefined);
        },
      );
    }

    // The request guard turns these away before auth, whether it is on or off.
    const hostile: Record<string, string>[] = [
      { Host: 'evil.example:3001' },
      { Host: 'evil.example:3001', Origin: 'http://evil.example:3001' },
      { Origin: 'http://evil.example' },
      { Origin: 'null' },
    ];
    async function expectHostileRefused() {
      for (const headers of hostile) {
        for (const [method, target] of [
          ['PUT', '/api/auth'],
          ['GET', '/api/tree'],
          ['GET', '/health'],
        ]) {
          const refused = await send(method, target, headers);
          expect(refused.status).toBe(403);
          expect(refused.body.error?.code).toBe('forbidden');
        }
      }
    }
    // An allowed hostname passes that guard, but must never act as the owner.
    const allowedHost: Record<string, string>[] = [
      { Host: 'vault.example:3001' },
      { Host: 'vault.example:3001', Origin: 'http://vault.example:3001' },
      { Origin: 'http://vault.example' },
    ];

    await expectHostileRefused();
    for (const headers of allowedHost) {
      const denied = await send('PUT', '/api/auth', headers);
      expect(denied.status).toBe(403);
      expect(denied.body.error?.code).toBe('local_only');
    }
    const devProxy = { Host: 'localhost:5173', Origin: 'http://localhost:5173' };
    expect((await send('PUT', '/api/auth', devProxy)).status).toBe(200);

    await enableAuth();
    await expectHostileRefused();
    for (const headers of allowedHost) {
      expect((await send('GET', '/api/tree', headers)).status).toBe(401);
      expect((await send('PUT', '/api/auth', headers)).status).toBe(401);
      expect((await send('GET', '/health', headers)).body.data?.contentRoot).toBeUndefined();
    }
    expect((await send('GET', '/api/tree', { Host: 'localhost:3001' })).status).toBe(200);
  });

  it('denies every caller while auth.json is corrupt, and recovers once repaired', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await enableAuth();
    const file = path.join(contentRoot, '.fsbrain', 'auth.json');
    const saved = await readFile(file, 'utf8');
    await writeFile(file, saved.replace(/\}\s*$/, ',}'));
    for (const loopback of [false, true]) {
      simulateLoopback = loopback;
      for (const [method, target] of [
        ['GET', '/api/tree'],
        ['PUT', '/api/auth'],
      ]) {
        const denied = await api(method, target, { body: method === 'PUT' ? {} : undefined });
        expect(denied.status).toBe(500);
        expect(denied.body.error?.message).toContain('auth.json');
      }
    }
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();

    await writeFile(file, saved);
    expect((await api('GET', '/api/tree')).status).toBe(200);
    simulateLoopback = false;
    expect((await api('GET', '/api/tree')).status).toBe(401);
  });

  it('keeps denying remote callers when a hand edit breaks the trust domain', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await enableAuth({ defaultAccess: 'readwrite' });
    const file = path.join(contentRoot, '.fsbrain', 'auth.json');
    const saved = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    await writeFile(file, JSON.stringify({ ...saved, trustDomain: 'Not A Domain!' }));
    simulateLoopback = false;
    expect((await api('GET', '/api/tree')).status).toBe(401);
    const token = await mint(`spiffe://${TRUST_DOMAIN}/agent/a`);
    const bearer = await api('GET', '/api/tree', { token });
    expect(bearer.status).toBe(503);
    expect(bearer.body.error?.code).toBe('auth_misconfigured');
    expect(log).toHaveBeenCalled();
    log.mockRestore();

    // The local owner still gets in to repair it.
    simulateLoopback = true;
    await enableAuth();
    simulateLoopback = false;
    expect((await api('GET', '/api/tree', { token })).status).toBe(200);
  });

  it('records who changed auth settings, and only when the change was saved', async () => {
    const admin = `spiffe://${TRUST_DOMAIN}/agent/operator`;
    await enableAuth({ agents: [{ id: admin, match: 'exact', access: 'admin' }] });
    const local = await api('PUT', '/api/auth', { actor: 'agent:local', body: { audience: 'a' } });
    expect(local.status).toBe(200);
    expect((await api('PUT', '/api/auth', { body: { audience: '' } })).status).toBe(400);

    simulateLoopback = false;
    expect((await api('PUT', '/api/auth', { body: { enabled: false } })).status).toBe(401);
    const remote = await api('PUT', '/api/auth', {
      token: await mint(admin, { aud: 'a' }),
      actor: 'human',
      body: { defaultAccess: 'read' },
    });
    expect(remote.status).toBe(200);

    simulateLoopback = true;
    const audit = await api<AuditEntry[]>('GET', '/api/audit');
    expect(audit.body.data?.map(({ actor, action, path: file }) => [actor, action, file])).toEqual([
      [admin, 'auth_update', '.fsbrain/auth.json'],
      ['agent:local', 'auth_update', '.fsbrain/auth.json'],
      ['human', 'auth_update', '.fsbrain/auth.json'],
    ]);
  });

  it('keeps loopback exempt by default once enabled (local UI and embedded MCP)', async () => {
    await enableAuth();
    const tree = await api('GET', '/api/tree');
    expect(tree.status).toBe(200);
  });

  it('requires a valid JWT-SVID from remote callers once enabled', async () => {
    await enableAuth({ defaultAccess: 'read' });
    simulateLoopback = false;

    const anonymous = await api('GET', '/api/tree');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error?.code).toBe('unauthorized');
    expect(anonymous.headers.get('www-authenticate')).toContain('Bearer');

    const good = await api('GET', '/api/tree', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/reader`),
    });
    expect(good.status).toBe(200);

    const expired = await api('GET', '/api/tree', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/reader`, { lifetimeSeconds: -3600 }),
    });
    expect(expired.status).toBe(401);
    expect(expired.body.error?.code).toBe('invalid_token');

    const wrongAudience = await api('GET', '/api/tree', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/reader`, { aud: 'somewhere-else' }),
    });
    expect(wrongAudience.status).toBe(401);
    expect(wrongAudience.body.error?.code).toBe('invalid_token');

    const notSpiffe = await api('GET', '/api/tree', { token: await mint('user:alice') });
    expect(notSpiffe.status).toBe(401);
    expect(notSpiffe.body.error?.code).toBe('not_spiffe_subject');

    const wrongDomain = await api('GET', '/api/tree', {
      token: await mint('spiffe://other.org/agent/reader'),
    });
    expect(wrongDomain.status).toBe(401);
    expect(wrongDomain.body.error?.code).toBe('wrong_trust_domain');

    const forgedKey = await generateKeyPair('RS256', { extractable: true });
    const forged = await api('GET', '/api/tree', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/reader`, { key: forgedKey.privateKey }),
    });
    expect(forged.status).toBe(401);
  });

  it('denies unmatched verified identities by default', async () => {
    await enableAuth();
    simulateLoopback = false;
    const token = await mint('spiffe://example.org/unlisted');
    const result = await api('GET', '/api/tree', { token });
    expect(result.status).toBe(403);
    expect(result.body.error?.code).toBe('not_authorized');
  });

  it('returns a configuration error for bearer auth without a JWKS', async () => {
    await enableAuth({ jwks: null });
    simulateLoopback = false;
    const result = await api('GET', '/api/tree', { token: 'inert' });
    expect(result.status).toBe(503);
    expect(result.body.error?.code).toBe('auth_misconfigured');
  });

  it('disabling from loopback reopens the vault immediately (per-request check)', async () => {
    await enableAuth();
    simulateLoopback = false;
    expect((await api('GET', '/api/tree')).status).toBe(401);

    simulateLoopback = true;
    expect((await api('PUT', '/api/auth', { body: { enabled: false } })).status).toBe(200);
    simulateLoopback = false;
    expect((await api('GET', '/api/tree')).status).toBe(200);
  });

  it('attributes writes to the verified SPIFFE ID, ignoring a spoofed X-Actor', async () => {
    await enableAuth({ defaultAccess: 'readwrite' });
    simulateLoopback = false;
    const spiffeId = `spiffe://${TRUST_DOMAIN}/agent/writer`.padEnd(MAX_SPIFFE_ID_LENGTH, 'a');
    const write = await api('POST', '/api/file', {
      token: await mint(spiffeId),
      actor: 'human',
      body: { path: 'notes/attributed.md', content: '# attributed' },
    });
    expect(write.status).toBe(201);

    simulateLoopback = true;
    const audit = await api<AuditEntry[]>('GET', '/api/audit');
    expect(audit.status).toBe(200);
    const entry = (audit.body.data ?? []).find((item) => item.path === 'notes/attributed.md');
    expect(entry?.actor).toBe(spiffeId);
  });

  it('keeps proposal decisions human-only for writers, admins and local agents', async () => {
    const admin = 'spiffe://example.org/ops';
    const writer = 'spiffe://example.org/writer'.padEnd(MAX_SPIFFE_ID_LENGTH, 'b');
    await enableAuth({
      defaultAccess: 'readwrite',
      agents: [{ id: admin, match: 'exact', access: 'admin' }],
    });
    simulateLoopback = false;
    const proposed = await api<EditProposal>('POST', '/api/proposals', {
      token: await mint(writer),
      actor: 'human',
      body: { action: 'create', path: 'review.md', content: '# Review' },
    });
    expect(proposed.body.data?.actor).toBe(writer);
    const id = proposed.body.data?.id;
    expect(id).toBeTruthy();
    for (const principal of [writer, admin]) {
      const token = await mint(principal);
      for (const decision of ['approve', 'reject']) {
        const denied = await api('POST', '/api/proposals/resolve', {
          token,
          actor: 'human',
          body: { id, decision },
        });
        expect(denied.status).toBe(403);
        expect(denied.body.error?.code).toBe('forbidden');
      }
    }
    simulateLoopback = true;
    const body = { id, decision: 'reject' };
    const localAgent = await api('POST', '/api/proposals/resolve', { actor: 'agent:mcp', body });
    expect(localAgent.status).toBe(403);
    expect((await api('POST', '/api/proposals/resolve', { body })).status).toBe(200);
  });

  it('enforces access rules: none, read-only, readwrite, admin', async () => {
    await enableAuth({
      defaultAccess: 'none',
      agents: [
        { id: `spiffe://${TRUST_DOMAIN}/readonly/`, match: 'prefix', access: 'read' },
        { id: `spiffe://${TRUST_DOMAIN}/agent/editor`, match: 'exact', access: 'readwrite' },
        { id: `spiffe://${TRUST_DOMAIN}/agent/operator`, match: 'exact', access: 'admin' },
      ],
    });
    simulateLoopback = false;

    const unknown = await api('GET', '/api/tree', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/stranger`),
    });
    expect(unknown.status).toBe(403);
    expect(unknown.body.error?.code).toBe('not_authorized');

    const readerToken = await mint(`spiffe://${TRUST_DOMAIN}/readonly/scout`);
    expect((await api('GET', '/api/tree', { token: readerToken })).status).toBe(200);
    const readerWrite = await api('POST', '/api/file', {
      token: readerToken,
      body: { path: 'notes/blocked.md', content: 'x' },
    });
    expect(readerWrite.status).toBe(403);
    expect(readerWrite.body.error?.code).toBe('read_only');

    const editorToken = await mint(`spiffe://${TRUST_DOMAIN}/agent/editor`);
    expect(
      (
        await api('POST', '/api/file', {
          token: editorToken,
          body: { path: 'notes/allowed.md', content: 'x' },
        })
      ).status,
    ).toBe(201);
    const editorAdmin = await api('PUT', '/api/auth', {
      token: editorToken,
      body: { allowLoopback: true },
    });
    expect(editorAdmin.status).toBe(403);
    expect(editorAdmin.body.error?.code).toBe('admin_required');

    const operatorToken = await mint(`spiffe://${TRUST_DOMAIN}/agent/operator`);
    const operatorAdmin = await api<AuthStatusResponse>('PUT', '/api/auth', {
      token: operatorToken,
      body: { defaultAccess: 'read' },
    });
    expect(operatorAdmin.status).toBe(200);
    expect(operatorAdmin.body.data?.defaultAccess).toBe('read');
  });

  it('reports status and dry-run token tests, hiding rules from non-admin callers', async () => {
    await enableAuth({
      defaultAccess: 'readwrite',
      agents: [{ id: `spiffe://${TRUST_DOMAIN}/agent/ops`, match: 'exact', access: 'admin' }],
    });

    const local = await api<AuthStatusResponse>('GET', '/api/auth');
    expect(local.body.data?.agents).toHaveLength(1);
    expect(local.body.data?.caller.kind).toBe('loopback');
    expect(local.body.data?.bearerReady).toBe(true);
    expect(local.body.data?.jwksSource).toBe('inline');

    simulateLoopback = false;
    const remote = await api<AuthStatusResponse>('GET', '/api/auth', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/viewer`),
    });
    expect(remote.status).toBe(200);
    expect(remote.body.data?.agents).toBeUndefined();
    expect(remote.body.data?.caller).toEqual({
      kind: 'spiffe',
      spiffeId: `spiffe://${TRUST_DOMAIN}/agent/viewer`,
      access: 'readwrite',
    });

    const testGood = await api<AuthTestResponse>('POST', '/api/auth/test', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/viewer`),
      body: { token: await mint(`spiffe://${TRUST_DOMAIN}/agent/probe`) },
    });
    expect(testGood.body.data).toMatchObject({
      valid: true,
      spiffeId: `spiffe://${TRUST_DOMAIN}/agent/probe`,
      access: 'readwrite',
    });

    const testBad = await api<AuthTestResponse>('POST', '/api/auth/test', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/viewer`),
      body: { token: 'garbage' },
    });
    expect(testBad.body.data?.valid).toBe(false);
    expect(testBad.body.data?.reason).toBeTruthy();
  });

  it('keeps /health alive without credentials but hides the vault path remotely', async () => {
    await enableAuth();
    simulateLoopback = false;
    const health = await api<{ status: string; contentRoot?: string }>('GET', '/health');
    expect(health.status).toBe(200);
    expect(health.body.data?.status).toBe('ok');
    expect(health.body.data?.contentRoot).toBeUndefined();

    simulateLoopback = true;
    const local = await api<{ contentRoot?: string }>('GET', '/health');
    expect(local.body.data?.contentRoot).toBe(contentRoot);
  });

  it('puts the live event stream behind the same guard', async () => {
    await enableAuth({ defaultAccess: 'read' });
    simulateLoopback = false;

    const denied = await fetch(`${baseUrl}/api/events`);
    expect(denied.status).toBe(401);
    await denied.body?.cancel();

    const token = await mint(`spiffe://${TRUST_DOMAIN}/agent/listener`);
    const allowed = await fetch(`${baseUrl}/api/events`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('content-type')).toContain('text/event-stream');
    await allowed.body?.cancel();
  });

  describe('open event streams', () => {
    /** Read a stream to its end. Fails the test if the server never ends it. */
    async function openStream(token?: string): Promise<{ ended: Promise<string> }> {
      const response = await fetch(`${baseUrl}/api/events`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(4000),
      });
      expect(response.status).toBe(200);
      return { ended: response.text() };
    }

    async function asOwner(action: () => Promise<unknown>): Promise<void> {
      simulateLoopback = true;
      await action();
      simulateLoopback = false;
    }

    it('end when auth is enabled, without delivering anything further', async () => {
      simulateLoopback = false;
      const { ended } = await openStream();
      await api('POST', '/api/file', { body: { path: 'before.md', content: 'x' } });
      // Give the frame time to go out before access changes.
      await new Promise((resolve) => setTimeout(resolve, 100));
      await enableAuth();
      await asOwner(() => api('POST', '/api/file', { body: { path: 'after.md', content: 'x' } }));
      const received = await ended;
      expect(received).toContain('before.md');
      expect(received).not.toContain('auth.json');
      expect(received).not.toContain('after.md');
    });

    it('end when the rule is revoked, and stay open for callers who keep access', async () => {
      const revoked = `spiffe://${TRUST_DOMAIN}/agent/revoked`;
      const kept = `spiffe://${TRUST_DOMAIN}/agent/kept`;
      const rule = (id: string) => ({ id, match: 'exact', access: 'read' });
      await enableAuth({ agents: [rule(revoked), rule(kept)] });
      simulateLoopback = false;
      const revokedStream = await openStream(await mint(revoked));
      const keptStream = await openStream(await mint(kept));
      await enableAuth({ agents: [rule(kept)] });
      expect(await revokedStream.ended).not.toContain('auth.json');

      await asOwner(() => api('POST', '/api/file', { body: { path: 'after.md', content: 'x' } }));
      await new Promise((resolve) => setTimeout(resolve, 100));
      await enableAuth({ agents: [] });
      expect(await keptStream.ended).toContain('after.md');
    });

    it('end at the next event after auth.json is edited by hand', async () => {
      await enableAuth({ defaultAccess: 'read' });
      simulateLoopback = false;
      const { ended } = await openStream(await mint(`spiffe://${TRUST_DOMAIN}/agent/a`));
      const file = path.join(contentRoot, '.fsbrain', 'auth.json');
      const saved = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
      await writeFile(file, JSON.stringify({ ...saved, defaultAccess: 'none' }));
      await asOwner(() => api('POST', '/api/file', { body: { path: 'after.md', content: 'x' } }));
      expect(await ended).not.toContain('after.md');
    });
  });

  it('lets read-only identities think without logging questions or spending the key', async () => {
    const reader = `spiffe://${TRUST_DOMAIN}/agent/reader`;
    const writer = `spiffe://${TRUST_DOMAIN}/agent/writer`;
    await enableAuth({
      agents: [
        { id: reader, match: 'exact', access: 'read' },
        { id: writer, match: 'exact', access: 'readwrite' },
      ],
    });
    simulateLoopback = false;
    const token = await mint(reader);
    expect((await api('GET', '/api/think?q=reader', { token })).status).toBe(200);
    const paid = await api('GET', '/api/think?q=reader&synthesize=1', { token });
    expect(paid.status).toBe(403);
    expect(paid.body.error?.code).toBe('read_only');
    const writerToken = await mint(writer);
    expect((await api('GET', '/api/think?q=writer', { token: writerToken })).status).toBe(200);

    simulateLoopback = true;
    const log = await api<{ entries: QuestionEntry[] }>('GET', '/api/questions');
    expect(log.body.data?.entries.map(({ actor, query }) => [actor, query])).toEqual([
      [writer, 'writer'],
    ]);
  });

  it('keeps old versions from read-only identities', async () => {
    const reader = `spiffe://${TRUST_DOMAIN}/agent/reader`;
    const writer = `spiffe://${TRUST_DOMAIN}/agent/writer`;
    await api('POST', '/api/file', { body: { path: 'a.md', content: 'a password' } });
    await api('PUT', '/api/file', { body: { path: 'a.md', content: 'nothing' } });
    await enableAuth({
      agents: [
        { id: reader, match: 'exact', access: 'read' },
        { id: writer, match: 'exact', access: 'readwrite' },
      ],
    });
    simulateLoopback = false;
    const token = await mint(writer);
    const listed = await api<HistoryVersion[]>('GET', '/api/history?path=a.md', { token });
    const { id } = listed.body.data![0];
    const read = await api<HistoryItem>('GET', `/api/history?id=${id}`, { token });
    expect(read.body.data?.content).toBe('a password');

    const readerToken = await mint(reader);
    for (const [method, target] of [
      ['GET', '/api/history?path=a.md'],
      ['GET', `/api/history?id=${id}`],
      ['POST', '/api/history/restore'],
    ]) {
      const body = method === 'POST' ? { id } : undefined;
      const denied = await api(method, target, { token: readerToken, body });
      expect(denied.status).toBe(403);
      expect(denied.body.error?.code).toBe('read_only');
    }
  });

  it('supports a JWKS file source and picks up rotation without a restart', async () => {
    const jwksPath = path.join(contentRoot, 'bundle.jwks.json');
    await writeFile(jwksPath, jwksInline, 'utf8');
    const stamp = new Date('2026-01-01T00:00:00Z');
    await utimes(jwksPath, stamp, stamp);
    await enableAuth({ jwks: { file: jwksPath }, defaultAccess: 'read' });
    simulateLoopback = false;

    const oldToken = await mint(`spiffe://${TRUST_DOMAIN}/agent/rotated`);
    expect((await api('GET', '/api/tree', { token: oldToken })).status).toBe(200);

    // Rotate: a brand-new key replaces the bundle in place.
    const nextPair = await generateKeyPair('RS256', { extractable: true });
    const nextJwk = await exportJWK(nextPair.publicKey);
    await writeFile(
      jwksPath,
      JSON.stringify({ keys: [{ ...nextJwk, alg: 'RS256', kid: 'rotated-key' }] }),
      'utf8',
    );
    await utimes(jwksPath, stamp, stamp);

    const staleDenied = await api('GET', '/api/tree', { token: oldToken });
    expect(staleDenied.status).toBe(401);

    const freshToken = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'rotated-key' })
      .setSubject(`spiffe://${TRUST_DOMAIN}/agent/rotated`)
      .setAudience('fsbrain')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(nextPair.privateKey);
    expect((await api('GET', '/api/tree', { token: freshToken })).status).toBe(200);
  });

  it('rejects disabling the exemption on a plain server without verification keys', async () => {
    const result = await api('PUT', '/api/auth', {
      body: {
        enabled: true,
        trustDomain: TRUST_DOMAIN,
        allowLoopback: false,
        agents: [{ id: 'spiffe://example.org/ops', match: 'exact', access: 'admin' }],
      },
    });
    expect(result.status).toBe(400);
    expect(result.body.error?.code).toBe('validation_error');
    expect((await api('GET', '/api/tree')).status).toBe(200);
  });

  it('keeps proxy callers redacted and retains admin recovery when auth is disabled', async () => {
    const id = 'spiffe://example.org/ops';
    const agents = [{ id, match: 'exact', access: 'admin' }];
    await enableAuth({ agents, allowLoopback: false, defaultAccess: 'read' });
    const token = await mint(id);
    const reader = await api<AuthStatusResponse>('GET', '/api/auth', {
      token: await mint('spiffe://example.org/reader'),
    });
    expect(reader.body.data?.caller.kind).toBe('spiffe');
    expect(reader.body.data?.agents).toBeUndefined();
    const owner = await api<AuthStatusResponse>('GET', '/api/auth', { token });
    expect(owner.body.data?.agents).toEqual(agents);
    const health = await api<{ contentRoot?: string }>('GET', '/health');
    expect(health.body.data?.contentRoot).toBeUndefined();

    const disabled = await api('PUT', '/api/auth', { token, body: { enabled: false } });
    expect(disabled.status).toBe(200);
    expect((await api('GET', '/api/tree')).status).toBe(200);
    const open = await api<AuthStatusResponse>('GET', '/api/auth');
    expect(open.body.data?.agents).toBeUndefined();
    expect(open.body.data?.caller.kind).toBe('open');
    const probe = await api<{ contentRoot?: string }>('GET', '/health');
    expect(probe.body.data?.contentRoot).toBeUndefined();
    const body = { enabled: true };
    expect((await api('PUT', '/api/auth', { body })).status).toBe(403);
    expect((await api('PUT', '/api/auth', { token, body })).status).toBe(200);
    expect((await api('GET', '/api/tree')).status).toBe(401);
  });

  it('can require auth even on loopback (reverse-proxy hardening) and recover via admin', async () => {
    await enableAuth({
      agents: [{ id: `spiffe://${TRUST_DOMAIN}/agent/operator`, match: 'exact', access: 'admin' }],
      allowLoopback: false,
    });

    // Loopback is no longer exempt…
    expect((await api('GET', '/api/tree')).status).toBe(401);

    // …but an admin SVID still manages settings, restoring the exemption.
    const restore = await api('PUT', '/api/auth', {
      token: await mint(`spiffe://${TRUST_DOMAIN}/agent/operator`),
      body: { allowLoopback: true },
    });
    expect(restore.status).toBe(200);
    expect((await api('GET', '/api/tree')).status).toBe(200);
  });
});
