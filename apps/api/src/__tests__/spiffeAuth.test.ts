import type http from 'node:http';

import { describe, expect, it } from 'vitest';
import {
  accessAllows,
  isAgentActor,
  parseSpiffeId,
  resolveAgentAccess,
  DEFAULT_AUTH_SETTINGS,
  type AuthAgentRule,
} from '@repo/shared';

import {
  createSvidVerifier,
  isLocalOwnerRequest,
  isLoopbackAddress,
  peerSpiffeId,
  requiredAccess,
} from '../auth/verifier.js';

describe('parseSpiffeId', () => {
  it('accepts well-formed ids with and without paths', () => {
    expect(parseSpiffeId('spiffe://example.org')).toEqual({
      trustDomain: 'example.org',
      path: '',
      id: 'spiffe://example.org',
    });
    expect(parseSpiffeId('spiffe://example.org/agent/claude-laptop')?.path).toBe(
      '/agent/claude-laptop',
    );
    expect(parseSpiffeId('spiffe://prod_1.example-corp.internal/ns/a.b_c-d')?.trustDomain).toBe(
      'prod_1.example-corp.internal',
    );
  });

  it('rejects everything the SPIFFE spec forbids', () => {
    for (const bad of [
      'https://example.org/agent',
      'spiffe://',
      'spiffe://Example.org/x', // uppercase trust domain
      'spiffe://example.org:8443/x', // port
      'spiffe://user@example.org/x', // userinfo
      'spiffe://example.org/x?y=1', // query
      'spiffe://example.org/x#frag', // fragment
      'spiffe://example.org//double',
      'spiffe://example.org/trailing/',
      'spiffe://example.org/./dot',
      'spiffe://example.org/../up',
      'spiffe://example.org/sp ace',
      '',
    ]) {
      expect(parseSpiffeId(bad), bad).toBeNull();
    }
  });
});

describe('resolveAgentAccess', () => {
  const rules: AuthAgentRule[] = [
    { id: 'spiffe://example.org/readonly/', match: 'prefix', access: 'read' },
    { id: 'spiffe://example.org/readonly/special', match: 'exact', access: 'admin' },
    { id: 'spiffe://example.org/', match: 'prefix', access: 'readwrite' },
  ];

  it('prefers exact rules, then the longest prefix, then the default', () => {
    expect(resolveAgentAccess('spiffe://example.org/readonly/special', rules, 'none')).toBe(
      'admin',
    );
    expect(resolveAgentAccess('spiffe://example.org/readonly/scout', rules, 'none')).toBe('read');
    expect(resolveAgentAccess('spiffe://example.org/agent/x', rules, 'none')).toBe('readwrite');
    expect(resolveAgentAccess('spiffe://other.org/agent/x', [], 'none')).toBeNull();
    expect(resolveAgentAccess('spiffe://other.org/agent/x', [], 'read')).toBe('read');
  });

  it('matches whole prefix segments and keeps trailing slash rules descendant-only', () => {
    const id = 'spiffe://example.org/team';
    const prefix: AuthAgentRule = { id, match: 'prefix', access: 'admin' };
    expect(resolveAgentAccess(id, [prefix], 'none')).toBe('admin');
    expect(resolveAgentAccess(`${id}/ops`, [prefix], 'none')).toBe('admin');
    expect(resolveAgentAccess(`${id}work`, [prefix], 'none')).toBeNull();
    expect(resolveAgentAccess(id, [{ ...prefix, id: `${id}/` }], 'none')).toBeNull();
    expect(
      resolveAgentAccess(
        'spiffe://example.org.other/team',
        [{ ...prefix, id: 'spiffe://example.org' }],
        'none',
      ),
    ).toBeNull();
    expect(DEFAULT_AUTH_SETTINGS.defaultAccess).toBe('none');
  });

  it('orders access levels read < readwrite < admin', () => {
    expect(accessAllows('read', 'read')).toBe(true);
    expect(accessAllows('read', 'readwrite')).toBe(false);
    expect(accessAllows('readwrite', 'read')).toBe(true);
    expect(accessAllows('readwrite', 'admin')).toBe(false);
    expect(accessAllows('admin', 'readwrite')).toBe(true);
  });
});

describe('JWT-SVID verification', () => {
  it.each(['none', 'HS256', 'HS384', 'HS512'])('rejects unsupported algorithm %s', async (alg) => {
    const header = Buffer.from(JSON.stringify({ alg })).toString('base64url');
    const settings = {
      ...DEFAULT_AUTH_SETTINGS,
      trustDomain: 'example.org',
      jwks: { inline: JSON.stringify({ keys: [] }) },
    };
    await expect(
      createSvidVerifier().verifyBearer(`${header}.e30.AA`, settings),
    ).rejects.toMatchObject({
      code: 'invalid_token',
      status: 401,
      message: expect.stringMatching(/alg.*not allowed/i),
    });
  });

  it('rejects insecure JWKS URLs at use time, independently of storage', async () => {
    await expect(
      createSvidVerifier().verifyBearer('invalid', {
        ...DEFAULT_AUTH_SETTINGS,
        trustDomain: 'example.org',
        jwks: { url: 'http://example.invalid/keys' },
      }),
    ).rejects.toMatchObject({ code: 'auth_misconfigured', status: 503 });
  });

  it('cannot verify anyone without a trust domain', async () => {
    await expect(
      createSvidVerifier().verifyBearer('invalid', {
        ...DEFAULT_AUTH_SETTINGS,
        enabled: true,
        jwks: { inline: JSON.stringify({ keys: [] }) },
      }),
    ).rejects.toMatchObject({
      code: 'auth_misconfigured',
      status: 503,
      message: expect.stringMatching(/trust domain/),
    });
  });
});

describe('requiredAccess', () => {
  const needed = (method: string, target: string) =>
    requiredAccess(method, new URL(target, 'http://internal'));

  it('maps reads to read, writes to readwrite, auth changes to admin', () => {
    expect(needed('GET', '/api/tree')).toBe('read');
    expect(needed('POST', '/api/file')).toBe('readwrite');
    expect(needed('DELETE', '/api/path')).toBe('readwrite');
    expect(needed('PUT', '/api/auth')).toBe('admin');
    expect(needed('GET', '/api/auth')).toBe('read');
    expect(needed('POST', '/api/auth/test')).toBe('read');
  });

  it('treats a synthesized answer as more than a read, because it costs money', () => {
    expect(needed('GET', '/api/think?q=x')).toBe('read');
    expect(needed('GET', '/api/think?q=x&synthesize=0')).toBe('read');
    expect(needed('GET', '/api/think?q=x&synthesize=1')).toBe('readwrite');
    expect(needed('GET', '/api/think?q=x&synthesize=TRUE')).toBe('readwrite');
  });

  it('treats old versions as more than a read, because they hold removed text', () => {
    expect(needed('GET', '/api/history?path=a.md')).toBe('readwrite');
    expect(needed('HEAD', '/api/history?id=x')).toBe('readwrite');
    expect(needed('POST', '/api/history/restore')).toBe('readwrite');
  });
});

describe('isAgentActor', () => {
  it('recognizes agent labels and SPIFFE identities, not people', () => {
    for (const actor of ['agent:mcp', 'Agent:mcp', 'agent', 'spiffe://example.org/agent/a']) {
      expect(isAgentActor(actor), actor).toBe(true);
    }
    for (const actor of ['human', 'agentina', 'external', 'my-agent:x', '']) {
      expect(isAgentActor(actor), actor).toBe(false);
    }
  });
});

describe('isLocalOwnerRequest', () => {
  function request(
    headers: http.IncomingHttpHeaders,
    remoteAddress = '127.0.0.1',
  ): http.IncomingMessage {
    return { headers, socket: { remoteAddress } } as unknown as http.IncomingMessage;
  }

  it.each([
    { host: 'localhost:3001' },
    { host: 'LOCALHOST' },
    { host: '127.0.0.1:3001' },
    { host: '[::1]:3001' },
    { host: 'localhost:3001', origin: 'http://localhost:5173' },
    { host: '127.0.0.1:2800', origin: 'https://[::1]:2800' },
  ])('accepts a local caller with %o', (headers) => {
    expect(isLocalOwnerRequest(request(headers))).toBe(true);
  });

  it.each([
    {},
    { host: 'evil.example:3001' },
    { host: 'localhost.evil.example' },
    { host: '127.evil.example' },
    { host: '127.0.0.1.evil.example' },
    { host: 'localhost@evil.example' },
    { host: 'localhost:3001', origin: 'http://evil.example' },
    { host: 'localhost:3001', origin: 'http://localhost.evil.example' },
    { host: 'localhost:3001', origin: 'null' },
  ])('rejects a rebound or cross-site caller with %o', (headers) => {
    expect(isLocalOwnerRequest(request(headers))).toBe(false);
  });

  it('never trusts local-looking headers from another machine', () => {
    expect(isLocalOwnerRequest(request({ host: 'localhost:3001' }, '10.0.0.9'))).toBe(false);
  });
});

describe('isLoopbackAddress', () => {
  it('covers IPv4, IPv6, and mapped loopback forms only', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('127.8.9.10')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.5')).toBe(false);
    expect(isLoopbackAddress('::ffff:10.0.0.1')).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);
  });
});

describe('peerSpiffeId (mTLS SAN extraction)', () => {
  const settings = { ...DEFAULT_AUTH_SETTINGS, trustDomain: 'example.org' };

  function fakeRequest(socket: Record<string, unknown>): http.IncomingMessage {
    return { socket } as unknown as http.IncomingMessage;
  }

  it('returns the SAN URI identity for an authorized cert in the trust domain', () => {
    const req = fakeRequest({
      encrypted: true,
      authorized: true,
      getPeerCertificate: () => ({
        subjectaltname: 'DNS:vault.internal, URI:spiffe://example.org/agent/cert-agent',
      }),
    });
    expect(peerSpiffeId(req, settings)).toBe('spiffe://example.org/agent/cert-agent');
  });

  it.each([
    'URI:spiffe://example.org/a, URI:spiffe://example.org/b',
    'URI:https://example.org, URI:spiffe://example.org/a',
    'URI:spiffe://example.org/a, URI:spiffe://other.org/b',
    'URI:spiffe://example.org/a, URI:spiffe://example.org/a',
    'DNS:"host, URI:spiffe://example.org/a, other"',
  ])('rejects ambiguous URI SANs in %s', (subjectaltname) => {
    const req = fakeRequest({
      encrypted: true,
      authorized: true,
      getPeerCertificate: () => ({ subjectaltname }),
    });
    expect(peerSpiffeId(req, settings)).toBeUndefined();
  });

  it('ignores unauthorized, certless, plain, and out-of-domain connections', () => {
    expect(
      peerSpiffeId(
        fakeRequest({
          encrypted: true,
          authorized: false,
          getPeerCertificate: () => ({
            subjectaltname: 'URI:spiffe://example.org/agent/unverified',
          }),
        }),
        settings,
      ),
    ).toBeUndefined();
    expect(
      peerSpiffeId(
        fakeRequest({
          encrypted: true,
          authorized: true,
          getPeerCertificate: () => ({ subjectaltname: 'URI:spiffe://other.org/agent/x' }),
        }),
        settings,
      ),
    ).toBeUndefined();
    expect(
      peerSpiffeId(
        fakeRequest({
          encrypted: true,
          authorized: true,
          getPeerCertificate: () => ({}),
        }),
        settings,
      ),
    ).toBeUndefined();
    expect(peerSpiffeId(fakeRequest({}), settings)).toBeUndefined();
  });
});
