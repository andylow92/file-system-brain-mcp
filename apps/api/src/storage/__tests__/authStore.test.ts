import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_SPIFFE_ID_LENGTH, type AuthAgentRule } from '@repo/shared';

import { AuthConfigError, createAuthStore } from '../authStore.js';

const INLINE_JWKS = JSON.stringify({ keys: [{ kty: 'RSA', n: 'x', e: 'AQAB' }] });
const admin: AuthAgentRule = {
  id: 'spiffe://example.org/operator',
  match: 'exact',
  access: 'admin',
};

describe('authStore', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'auth-store-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('defaults to disabled/open with no file on disk', async () => {
    const store = createAuthStore(root);
    const settings = await store.getAuth();
    expect(settings).toEqual({
      enabled: false,
      audience: 'fsbrain',
      allowLoopback: true,
      defaultAccess: 'none',
      agents: [],
    });
  });

  it('applies patch semantics: untouched fields survive later updates', async () => {
    const store = createAuthStore(root);
    await store.setAuth({ trustDomain: 'example.org', jwks: { inline: INLINE_JWKS } });
    await store.setAuth({ enabled: true });
    const settings = await store.getAuth();
    expect(settings.enabled).toBe(true);
    expect(settings.trustDomain).toBe('example.org');
    expect(settings.jwks?.inline).toBe(INLINE_JWKS);

    await store.setAuth({ allowLoopback: false, agents: [admin] });
    const after = await store.getAuth();
    expect(after.enabled).toBe(true);
    expect(after.allowLoopback).toBe(false);
  });

  it('requires a reachable admin and verification capability without loopback', async () => {
    const store = createAuthStore(root);
    await store.setAuth({ enabled: true, trustDomain: 'example.org' });
    await expect(store.setAuth({ allowLoopback: false, agents: [admin] })).rejects.toThrow(
      /JWKS|mTLS/,
    );
    await store.setAuth({ jwks: { inline: INLINE_JWKS } });
    await expect(store.setAuth({ allowLoopback: false })).rejects.toThrow(/admin/);
    await expect(
      store.setAuth({
        allowLoopback: false,
        agents: [{ ...admin, access: 'read' }, admin],
      }),
    ).rejects.toThrow(/admin/);
    const prefix: AuthAgentRule = { ...admin, match: 'prefix', id: `${admin.id}/` };
    await expect(
      store.setAuth({
        allowLoopback: false,
        agents: [{ ...prefix, access: 'read' }, prefix],
      }),
    ).rejects.toThrow(/admin/);
    await expect(
      store.setAuth({
        allowLoopback: false,
        agents: [{ ...prefix, id: `${admin.id.padEnd(MAX_SPIFFE_ID_LENGTH, 'a')}/` }],
      }),
    ).rejects.toThrow(/admin/);
    expect((await store.getAuth()).allowLoopback).toBe(true);
    await store.setAuth({ allowLoopback: false, agents: [prefix] });
    await expect(store.setAuth({ agents: [] })).rejects.toThrow(/admin/);
    await expect(store.setAuth({ jwks: null })).rejects.toThrow(/JWKS|mTLS/);
    expect((await store.getAuth()).agents).toEqual([prefix]);
  });

  it('allows an mTLS-only admin when the server verifies client certificates', async () => {
    const store = createAuthStore(root, { mtls: true });
    const settings = await store.setAuth({
      trustDomain: 'example.org',
      enabled: true,
      allowLoopback: false,
      agents: [admin],
    });
    expect(settings.allowLoopback).toBe(false);
    expect(settings.jwks).toBeUndefined();
  });

  it('denies unmatched identities on missing or invalid disk defaults, preserving valid ones', async () => {
    const store = createAuthStore(root);
    await store.setAuth({ trustDomain: 'example.org' });
    const file = path.join(root, '.fsbrain', 'auth.json');
    for (const defaultAccess of [
      undefined,
      'admin',
      'invalid',
      null,
      'none',
      'read',
      'readwrite',
    ]) {
      await writeFile(file, JSON.stringify({ defaultAccess }));
      const expected =
        defaultAccess === 'readwrite' || defaultAccess === 'read' ? defaultAccess : 'none';
      expect((await store.getAuth()).defaultAccess).toBe(expected);
    }
  });

  it('drops insecure disk JWKS without disabling enforcement', async () => {
    const store = createAuthStore(root);
    const settings = await store.setAuth({ enabled: true, trustDomain: 'example.org' });
    await writeFile(
      path.join(root, '.fsbrain', 'auth.json'),
      JSON.stringify({ ...settings, jwks: { url: 'http://example.org/keys' } }),
    );
    const loaded = await store.getAuth();
    expect(loaded.enabled).toBe(true);
    expect(loaded.jwks).toBeUndefined();
  });

  it('refuses to enable without a trust domain', async () => {
    const store = createAuthStore(root);
    await expect(store.setAuth({ enabled: true })).rejects.toBeInstanceOf(AuthConfigError);
  });

  it('rejects malformed trust domains and out-of-domain agent rules', async () => {
    const store = createAuthStore(root);
    await expect(store.setAuth({ trustDomain: 'Bad Domain!' })).rejects.toBeInstanceOf(
      AuthConfigError,
    );
    await store.setAuth({ trustDomain: 'example.org' });
    await expect(
      store.setAuth({
        agents: [{ id: 'spiffe://other.org/agent/x', match: 'exact', access: 'read' }],
      }),
    ).rejects.toBeInstanceOf(AuthConfigError);
    await expect(
      store.setAuth({
        agents: [{ id: 'not-a-spiffe-id', match: 'exact', access: 'read' }],
      }),
    ).rejects.toBeInstanceOf(AuthConfigError);
  });

  it('validates JWKS sources: exactly one, well-formed', async () => {
    const store = createAuthStore(root);
    await expect(
      store.setAuth({ jwks: { inline: INLINE_JWKS, url: 'https://x.test/keys' } }),
    ).rejects.toBeInstanceOf(AuthConfigError);
    await expect(store.setAuth({ jwks: { inline: 'not json' } })).rejects.toBeInstanceOf(
      AuthConfigError,
    );
    await expect(store.setAuth({ jwks: { inline: '{"keys":[]}' } })).rejects.toBeInstanceOf(
      AuthConfigError,
    );
    await expect(store.setAuth({ jwks: { file: 'relative/path.json' } })).rejects.toBeInstanceOf(
      AuthConfigError,
    );
    await expect(store.setAuth({ jwks: { url: 'ftp://nope' } })).rejects.toBeInstanceOf(
      AuthConfigError,
    );
    await expect(store.setAuth({ jwks: { url: 'http://example.org/keys' } })).rejects.toThrow(
      /https/i,
    );
    const trimmed = await store.setAuth({
      jwks: { inline: '  ', file: '\t', url: '  https://example.org/keys  ' },
    });
    expect(trimmed.jwks).toEqual({ url: 'https://example.org/keys' });
    const ok = await store.setAuth({ jwks: { url: 'https://spire.example.org/keys' } });
    expect(ok.jwks).toEqual({ url: 'https://spire.example.org/keys' });
  });

  it('writes atomically with owner-only permissions and seeds .fsbrain/.gitignore', async () => {
    const store = createAuthStore(root);
    await store.setAuth({ trustDomain: 'example.org', enabled: true });
    const file = path.join(root, '.fsbrain', 'auth.json');
    const mode = (await stat(file)).mode & 0o777;
    expect(mode).toBe(0o600);
    const entries = await readdir(path.join(root, '.fsbrain'));
    expect(entries).not.toContain('auth.json.tmp');
    expect(entries.filter((name) => name.endsWith('.tmp'))).toEqual([]);
    expect((await readFile(path.join(root, '.fsbrain', '.gitignore'), 'utf8')).trim()).toBe('*');
  });

  it('uses independent temporary files across store instances', async () => {
    const first = createAuthStore(root);
    const second = createAuthStore(root);
    await Promise.all([
      first.setAuth({ audience: 'first' }),
      second.setAuth({ audience: 'second' }),
    ]);
    expect(['first', 'second']).toContain((await first.getAuth()).audience);
    const entries = await readdir(path.join(root, '.fsbrain'));
    expect(entries.filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('treats a corrupt file as defaults instead of locking the vault', async () => {
    const store = createAuthStore(root);
    await store.setAuth({ trustDomain: 'example.org', enabled: true });
    await writeFile(path.join(root, '.fsbrain', 'auth.json'), '{corrupt', 'utf8');
    const settings = await store.getAuth();
    expect(settings.enabled).toBe(false);
  });

  it('sanitizes an on-disk enabled flag that lacks a trust domain to disabled', async () => {
    await writeFile(path.join(root, 'auth-seed.json'), JSON.stringify({ enabled: true }), 'utf8');
    const store = createAuthStore(root);
    // Simulate a hand-edited file: enabled but no trust domain.
    const { mkdir, rename } = await import('node:fs/promises');
    await mkdir(path.join(root, '.fsbrain'), { recursive: true });
    await rename(path.join(root, 'auth-seed.json'), path.join(root, '.fsbrain', 'auth.json'));
    const settings = await store.getAuth();
    expect(settings.enabled).toBe(false);
  });

  it('serializes concurrent updates so neither clobbers the other', async () => {
    const store = createAuthStore(root);
    await store.setAuth({ trustDomain: 'example.org' });
    await Promise.all([
      store.setAuth({ enabled: true }),
      store.setAuth({
        agents: [{ id: 'spiffe://example.org/agent/a', match: 'exact', access: 'read' }],
      }),
    ]);
    const settings = await store.getAuth();
    expect(settings.enabled).toBe(true);
    expect(settings.agents).toHaveLength(1);
  });
});
