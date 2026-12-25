import type http from 'node:http';
import { promises as fs } from 'node:fs';
import type { TLSSocket } from 'node:tls';

import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

import {
  accessAllows,
  parseSpiffeId,
  resolveAgentAccess,
  type ApiResponse,
  type AuthAccess,
  type AuthSettings,
} from '@repo/shared';

import type { AuthStore } from '../storage/authStore.js';
import { wantsSynthesis } from '../think/synthesize.js';

/**
 * Request-time enforcement for the optional SPIFFE auth layer.
 *
 * Behavior contract (see docs/distributed-auth.md):
 * - Auth disabled (default): vault requests pass untouched. With the loopback
 *   exemption off, an admin can still authenticate to manage auth settings.
 * - Auth enabled: loopback requests stay exempt while `allowLoopback` is on
 *   (the local web UI and the embedded MCP keep working with zero setup), as
 *   long as their `Host` and `Origin` also name loopback; every other request
 *   must present a verifiable SPIFFE identity — an mTLS client certificate
 *   (X.509-SVID) or a `Bearer` JWT-SVID — in the configured trust domain.
 * - On success the verified SPIFFE ID *replaces* the self-declared `X-Actor`
 *   header, so the audit log, live events, and proposals attribute the write
 *   to a cryptographic identity that cannot be spoofed by a remote client.
 */

/** Asymmetric algorithms only — never accept HS* against a public JWKS. */
const ALLOWED_JWT_ALGORITHMS = [
  'RS256',
  'RS384',
  'RS512',
  'PS256',
  'PS384',
  'PS512',
  'ES256',
  'ES384',
  'ES512',
  'EdDSA',
];

/** Small skew allowance so freshly minted short-TTL SVIDs never flap. */
const CLOCK_TOLERANCE_SECONDS = 30;

export type AuthErrorCode =
  | 'unauthorized'
  | 'invalid_token'
  | 'wrong_trust_domain'
  | 'not_spiffe_subject'
  | 'not_authorized'
  | 'read_only'
  | 'admin_required'
  | 'auth_misconfigured';

export class AuthVerifyError extends Error {
  constructor(
    message: string,
    public code: AuthErrorCode,
    /** HTTP status this error maps to. */
    public status: number,
  ) {
    super(message);
    this.name = 'AuthVerifyError';
  }
}

/** True for 127.0.0.0/8 and ::1 (including the IPv4-mapped form). */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const bare = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
  return bare === '::1' || bare.startsWith('127.');
}

const LOOPBACK_AUTHORITY = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d{1,5})?$/i;

/**
 * Whether a request qualifies for the local owner exemption. A loopback socket
 * is not enough: a page open in the owner's browser can rebind its own domain
 * to 127.0.0.1 and reach this server from there. The browser still sends that
 * page's name in `Host` and `Origin`, so both must name loopback too.
 */
export function isLocalOwnerRequest(
  req: http.IncomingMessage,
  isLoopback = (request: http.IncomingMessage) => isLoopbackAddress(request.socket.remoteAddress),
): boolean {
  if (!isLoopback(req)) return false;
  const { host, origin } = req.headers;
  if (!host || !LOOPBACK_AUTHORITY.test(host)) return false;
  return origin === undefined || LOOPBACK_AUTHORITY.test(origin.replace(/^https?:\/\//i, ''));
}

export interface SvidVerifier {
  /**
   * Verify a JWT-SVID bearer token against the given settings. Returns the
   * verified SPIFFE ID; throws `AuthVerifyError` with a specific code for
   * every rejection path.
   */
  verifyBearer(token: string, settings: AuthSettings): Promise<string>;
}

/**
 * Cache local resolvers by content. Read file sources on each verification
 * because a rotation can preserve both size and mtime. Remote sets manage
 * their own refetching.
 */
export function createSvidVerifier(): SvidVerifier {
  const localCache = new Map<string, JWTVerifyGetKey>();
  const urlCache = new Map<string, JWTVerifyGetKey>();

  async function resolveKeySet(settings: AuthSettings): Promise<JWTVerifyGetKey> {
    const jwks = settings.jwks;
    if (!jwks) {
      throw new AuthVerifyError(
        'Bearer tokens cannot be verified: no JWKS is configured for this vault (mTLS only). Configure a JWKS source in auth settings.',
        'auth_misconfigured',
        503,
      );
    }
    try {
      const inline = jwks.inline?.trim();
      const file = jwks.file?.trim();
      const url = jwks.url?.trim();
      if (inline || file) {
        const raw = inline || (await fs.readFile(file!, 'utf8'));
        let resolver = localCache.get(raw);
        if (!resolver) {
          resolver = createLocalJWKSet(JSON.parse(raw));
          localCache.clear();
          localCache.set(raw, resolver);
        }
        return resolver;
      }
      if (url) {
        const endpoint = new URL(url);
        if (endpoint.protocol !== 'https:') throw new Error('JWKS URL must use HTTPS.');
        let resolver = urlCache.get(url);
        if (!resolver) {
          resolver = createRemoteJWKSet(endpoint);
          urlCache.clear();
          urlCache.set(url, resolver);
        }
        return resolver;
      }
    } catch (error) {
      if (error instanceof AuthVerifyError) throw error;
      throw new AuthVerifyError(
        'The configured JWKS could not be loaded — check the auth settings on the server.',
        'auth_misconfigured',
        503,
      );
    }
    throw new AuthVerifyError(
      'The configured JWKS could not be loaded — check the auth settings on the server.',
      'auth_misconfigured',
      503,
    );
  }

  async function verifyBearer(token: string, settings: AuthSettings): Promise<string> {
    if (!settings.trustDomain) {
      throw new AuthVerifyError(
        'No valid trust domain is configured for this vault — check the auth settings on the server.',
        'auth_misconfigured',
        503,
      );
    }
    const keySet = await resolveKeySet(settings);
    let subject: string | undefined;
    try {
      const { payload } = await jwtVerify(token, keySet, {
        audience: settings.audience,
        algorithms: ALLOWED_JWT_ALGORITHMS,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        requiredClaims: ['sub', 'aud', 'exp'],
      });
      subject = payload.sub;
    } catch (error) {
      if (error instanceof AuthVerifyError) throw error;
      // jose's message names the exact claim/signature failure; safe to relay.
      const detail = error instanceof Error ? error.message : 'verification failed';
      throw new AuthVerifyError(`Invalid bearer token: ${detail}`, 'invalid_token', 401);
    }
    const spiffe = subject ? parseSpiffeId(subject) : null;
    if (!spiffe) {
      throw new AuthVerifyError(
        'Token subject is not a SPIFFE ID (expected sub like spiffe://<trust-domain>/<path>).',
        'not_spiffe_subject',
        401,
      );
    }
    if (spiffe.trustDomain !== settings.trustDomain) {
      throw new AuthVerifyError(
        `Identity ${spiffe.id} is outside this vault's trust domain (${settings.trustDomain}).`,
        'wrong_trust_domain',
        401,
      );
    }
    return spiffe.id;
  }

  return { verifyBearer };
}

/**
 * Extract a verified SPIFFE ID from an mTLS client certificate, when the
 * connection is TLS, the server requested certs, and Node verified the chain
 * against the configured client CA. Returns `undefined` when the connection
 * carries no usable certificate (the caller falls through to bearer auth).
 * Exported for unit tests (minting real client certificates needs openssl).
 */
export function peerSpiffeId(
  req: http.IncomingMessage,
  settings: AuthSettings,
): string | undefined {
  const socket = req.socket as TLSSocket;
  if (!socket.encrypted || typeof socket.getPeerCertificate !== 'function') return undefined;
  if (!socket.authorized) return undefined;
  const cert = socket.getPeerCertificate();
  const san = cert?.subjectaltname;
  if (!san) return undefined;
  // Node quotes SAN values containing delimiters. Reject ambiguous encodings
  // instead of interpreting text inside a quoted value as a separate URI.
  if (san.includes('"') || san.includes('\\')) return undefined;
  const uris = san
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith('URI:'));
  if (uris.length !== 1) return undefined;
  const parsed = parseSpiffeId(uris[0].slice('URI:'.length));
  return parsed && parsed.trustDomain === settings.trustDomain ? parsed.id : undefined;
}

/** How an admitted request got in, and what it may do. */
export interface AuthGate {
  /** Whether auth is currently enabled (routes use this for redaction rules). */
  enabled: boolean;
  /** Whether the request qualifies for the local owner exemption. */
  loopback: boolean;
  /** Verified SPIFFE identity, present only for SVID-authenticated requests. */
  spiffeId?: string;
  /** Effective vault access. Only exempt loopback and verified admins are owners. */
  access: AuthAccess;
}

export interface AuthGuardOptions {
  authStore: AuthStore;
  verifier: SvidVerifier;
  /** Decides the local owner exemption; see `isLocalOwnerRequest`. */
  isLocalOwner: (req: http.IncomingMessage) => boolean;
}

/**
 * The access level a request needs. Reads (GET/HEAD — every read in this API
 * uses GET) need `read`; anything else needs `readwrite`; changing the auth
 * config itself needs `admin`. Three routes don't follow their method:
 * `POST /api/auth/test` is a dry-run verification with read semantics, a
 * synthesized `think` answer spends the hub's provider key, and old versions
 * include text that someone chose to remove, so both of those need `readwrite`.
 */
export function requiredAccess(method: string, url: URL): AuthAccess {
  const { pathname, searchParams } = url;
  if (pathname === '/api/auth' && method !== 'GET' && method !== 'HEAD') return 'admin';
  if (pathname === '/api/auth/test') return 'read';
  if (pathname === '/api/think' && wantsSynthesis(searchParams)) return 'readwrite';
  if (pathname === '/api/history') return 'readwrite';
  return method === 'GET' || method === 'HEAD' ? 'read' : 'readwrite';
}

export interface AuthGuard {
  /**
   * Check a request against the current settings. Throws `AuthVerifyError` when
   * access is denied; any other error means the settings could not be loaded.
   */
  authorize(req: http.IncomingMessage, url: URL): Promise<AuthGate>;
  /** `authorize`, answering a denied request itself and returning `null`. */
  guard(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<AuthGate | null>;
}

export function createAuthGuard(options: AuthGuardOptions): AuthGuard {
  const { authStore, verifier, isLocalOwner } = options;

  function deny(res: http.ServerResponse, error: AuthVerifyError): void {
    const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8' };
    if (error.status === 401) {
      headers['WWW-Authenticate'] = 'Bearer realm="fsbrain"';
    }
    const body: ApiResponse<never> = {
      success: false,
      error: { code: error.code, message: error.message },
    };
    res.writeHead(error.status, headers);
    res.end(JSON.stringify(body));
  }

  async function authorize(req: http.IncomingMessage, url: URL): Promise<AuthGate> {
    const settings = await authStore.getAuth();
    const loopback = settings.allowLoopback && isLocalOwner(req);

    if (loopback) {
      return { enabled: settings.enabled, loopback, access: 'admin' };
    }

    // Keep an authenticated recovery path when an admin disables enforcement
    // behind a same-host proxy. Never implicitly restore the loopback exemption.
    const manageWhileDisabled =
      !settings.enabled && !settings.allowLoopback && url.pathname === '/api/auth';
    if (!settings.enabled && !manageWhileDisabled) {
      return { enabled: false, loopback, access: 'readwrite' };
    }

    let spiffeId: string | undefined;
    try {
      spiffeId = peerSpiffeId(req, settings);
      if (!spiffeId) {
        const header = req.headers.authorization;
        const token =
          typeof header === 'string' && header.startsWith('Bearer ')
            ? header.slice('Bearer '.length).trim()
            : undefined;
        if (!token) {
          if (manageWhileDisabled) {
            // Anonymous status stays public. The settings route rejects anonymous PUTs.
            return { enabled: false, loopback, access: 'readwrite' };
          }
          throw new AuthVerifyError(
            'This vault requires a SPIFFE identity: send a JWT-SVID as `Authorization: Bearer …` or connect with an mTLS client certificate.',
            'unauthorized',
            401,
          );
        }
        spiffeId = await verifier.verifyBearer(token, settings);
      }

      const access = resolveAgentAccess(spiffeId, settings.agents, settings.defaultAccess);
      if (access === null) {
        throw new AuthVerifyError(
          `Identity ${spiffeId} verified, but this vault grants it no access.`,
          'not_authorized',
          403,
        );
      }
      const needed = requiredAccess(req.method ?? 'GET', url);
      if (!accessAllows(access, needed)) {
        throw new AuthVerifyError(
          needed === 'admin'
            ? `Changing auth settings requires admin access; ${spiffeId} has ${access}.`
            : `Identity ${spiffeId} has read-only access to this vault.`,
          needed === 'admin' ? 'admin_required' : 'read_only',
          403,
        );
      }

      // The verified identity becomes the actor for every downstream consumer
      // (audit log, live events, proposals) — a remote client's self-declared
      // X-Actor is discarded rather than trusted.
      req.headers['x-actor'] = spiffeId;
      return { enabled: settings.enabled, loopback, spiffeId, access };
    } catch (error) {
      throw error instanceof AuthVerifyError
        ? error
        : new AuthVerifyError('Authentication failed.', 'unauthorized', 401);
    }
  }

  return {
    authorize,
    async guard(req, res, url) {
      try {
        return await authorize(req, url);
      } catch (error) {
        if (!(error instanceof AuthVerifyError)) throw error;
        deny(res, error);
        return null;
      }
    },
  };
}
