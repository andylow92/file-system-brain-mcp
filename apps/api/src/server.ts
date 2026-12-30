import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync, unwatchFile, watchFile } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { URL } from 'node:url';

import type { ApiResponse, HealthResponse } from '@repo/shared';

import { createAuthGuard, createSvidVerifier, isLocalOwnerRequest } from './auth/verifier.js';
import { ensureContentRoot, loadConfig } from './config.js';
import { createEventBus } from './events/eventBus.js';
import { handleEventStream } from './events/sse.js';
import { createVaultWatcher } from './events/watcher.js';
import { createVaultIndex } from './index/vaultIndex.js';
import { createRequestGuard } from './requestGuard.js';
import {
  handleFileRoutes,
  runFeedbackScan,
  runMaintenanceScan,
  type PatchFileResponse,
} from './routes/files.js';
import { handleAuthRoutes } from './routes/auth.js';
import { createAuditLog } from './storage/auditLog.js';
import { createAuthStore } from './storage/authStore.js';
import { createFileRepository } from './storage/fileRepository.js';
import { createIdempotencyCache } from './storage/idempotencyCache.js';
import { createPathResolver } from './storage/pathResolver.js';
import { createProposalStore } from './storage/proposalStore.js';
import { createQuestionLog } from './storage/questionLog.js';
import { getVersionInfo } from './version.js';

export { loadConfig, ensureContentRoot, defaultContentRoot } from './config.js';
export type { ServerConfig } from './config.js';

/** PEM material for optional HTTPS/mTLS, already read from disk. */
export interface TlsMaterial {
  cert: string;
  key: string;
  /** When set, clients may present certificates verified against this CA (X.509-SVID auth). */
  clientCa?: string;
}

/**
 * Text around the blocks is fine: CA bundles carry `#` comments, and openssl
 * prints `Bag Attributes` and `subject=` lines. A leftover certificate marker
 * is not, because it means a truncated file. Node accepts one of those in a CA
 * bundle without complaint and just drops the certificate.
 */
function parseCertificateBundle(pem: string): X509Certificate[] {
  const pattern = /-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----/g;
  const blocks = pem.match(pattern);
  if (!blocks || /-----(?:BEGIN|END) CERTIFICATE-----/.test(pem.replace(pattern, ''))) {
    throw new Error('Invalid or incomplete PEM certificate bundle.');
  }
  return blocks.map((block) => new X509Certificate(block));
}

/** Validate every PEM block and the leaf/key pair before replacing a live TLS context. */
export function validateTlsMaterial(options: { cert?: string; key?: string; ca?: string }): void {
  const { cert, key, ca } = options;
  if (cert !== undefined || key !== undefined) {
    if (!cert?.trim() || !key?.trim()) throw new Error('Certificate and key cannot be empty.');
    const [leaf] = parseCertificateBundle(cert);
    if (!leaf.checkPrivateKey(createPrivateKey(key))) {
      throw new Error('TLS certificate and private key do not match.');
    }
  }
  if (ca !== undefined) parseCertificateBundle(ca);
  tls.createSecureContext(options);
}

function validateServerTls(material: TlsMaterial): tls.SecureContextOptions {
  const { cert, key, clientCa } = material;
  const options = { cert, key, ...(clientCa !== undefined ? { ca: clientCa } : {}) };
  validateTlsMaterial(options);
  return options;
}

export interface CreateServerOptions {
  /**
   * Serve HTTPS (and, with `clientCa`, accept mTLS client certificates)
   * instead of plain HTTP. Left unset by the embedded MCP server and tests —
   * `startServer` populates it from the FSBRAIN_TLS_* environment variables.
   */
  tls?: TlsMaterial;
  /**
   * Override loopback detection for the auth guard. Production leaves this
   * unset (the socket's remote address decides); tests inject it to simulate
   * remote callers without real cross-host networking.
   */
  authIsLoopback?: (req: http.IncomingMessage) => boolean;
}

export function createServer(
  config = loadConfig(),
  options: CreateServerOptions = {},
): http.Server {
  const secureOptions = options.tls ? validateServerTls(options.tls) : undefined;
  ensureContentRoot(config.contentRoot);
  const pathResolver = createPathResolver(config.contentRoot);
  const repository = createFileRepository(pathResolver);
  // Read once at startup: the label describes the code this process runs, not
  // whatever a later `git pull` puts in the checkout.
  const versionInfo = getVersionInfo();
  const auditLog = createAuditLog(config.contentRoot);
  const proposalStore = createProposalStore(config.contentRoot);
  const questionLog = createQuestionLog(config.contentRoot);
  // Optional SPIFFE auth (Settings → Vault access). Disabled by default: the
  // guard waves every request through untouched until the owner enables it.
  const authStore = createAuthStore(config.contentRoot, {
    mtls: secureOptions?.ca !== undefined,
  });
  const svidVerifier = createSvidVerifier();
  const isLocalOwner = (req: http.IncomingMessage) =>
    isLocalOwnerRequest(req, options.authIsLoopback);
  const authGuard = createAuthGuard({ authStore, verifier: svidVerifier, isLocalOwner });
  const patchIdempotency = createIdempotencyCache<PatchFileResponse>();
  const eventBus = createEventBus();
  // Surface out-of-band edits (direct file writes, git, another process) so the
  // human's view stays live even for changes that never hit the API.
  const watcher = createVaultWatcher({ contentRoot: config.contentRoot, eventBus });
  // A cached retrieval index so search / semantic / context don't re-read the
  // whole vault per query. It subscribes to the same bus, so any write (API or
  // out-of-band) invalidates it and the next query rebuilds — never stale.
  const vaultIndex = createVaultIndex({ repository, eventBus, contentRoot: config.contentRoot });

  // Optional "dream cycle": when MAINTENANCE_INTERVAL_MS is a positive number,
  // periodically scan the vault for hygiene problems (broken links, orphans,
  // near-duplicates) and file each fix as a proposal for human review. Off by
  // default (unset); on-demand scanning is always available via the endpoints.
  const maintenanceIntervalMs = Number(process.env.MAINTENANCE_INTERVAL_MS);
  let maintenanceTimer: NodeJS.Timeout | undefined;
  if (Number.isFinite(maintenanceIntervalMs) && maintenanceIntervalMs > 0) {
    maintenanceTimer = setInterval(() => {
      void runMaintenanceScan({ vaultIndex, proposalStore, eventBus, pathResolver }).catch(() => {
        // Best-effort: a scheduled scan must never crash the server.
      });
    }, maintenanceIntervalMs);
    // Don't keep the process (or a test's event loop) alive just for the scan.
    maintenanceTimer.unref?.();
  }

  // Optional outreach feedback loop: when FEEDBACK_INTERVAL_MS is a positive
  // number, periodically compare reviewed draft→final pairs and file each
  // distilled lesson as a proposal for human review. Off by default; on-demand
  // scanning is always available via `POST /api/feedback/scan`.
  const feedbackIntervalMs = Number(process.env.FEEDBACK_INTERVAL_MS);
  let feedbackTimer: NodeJS.Timeout | undefined;
  if (Number.isFinite(feedbackIntervalMs) && feedbackIntervalMs > 0) {
    feedbackTimer = setInterval(() => {
      void runFeedbackScan({ vaultIndex, proposalStore, eventBus, pathResolver }).catch(() => {
        // Best-effort: a scheduled scan must never crash the server.
      });
    }, feedbackIntervalMs);
    feedbackTimer.unref?.();
  }

  function sendJson<T>(res: http.ServerResponse, statusCode: number, body: ApiResponse<T>) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  }

  const rejectionFor = createRequestGuard(config);

  const handler = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    if (!req.url || !req.method) {
      sendJson(res, 400, {
        success: false,
        error: { code: 'bad_request', message: 'Missing request URL or method.' },
      });
      return;
    }

    const rejection = rejectionFor(req);
    if (rejection) {
      sendJson(res, 403, { success: false, error: { code: 'forbidden', message: rejection } });
      return;
    }

    // A same-host proxy must not inherit the local filesystem view.
    if (req.method === 'GET' && req.url.startsWith('/health')) {
      let showRoot = false;
      try {
        const settings = await authStore.getAuth();
        showRoot = settings.allowLoopback && (!settings.enabled || isLocalOwner(req));
      } catch {
        // Keep liveness up and redact when settings cannot be read.
      }
      const data: HealthResponse = {
        status: 'ok',
        ...(showRoot ? { contentRoot: config.contentRoot } : {}),
        timestamp: new Date().toISOString(),
      };

      sendJson(res, 200, { success: true, data });
      return;
    }

    // The auth gate runs before every other route. With auth disabled (the
    // default) it allows everything and this server behaves exactly as it
    // always has; when enabled, it writes the 401/403 for denied requests.
    let url: URL;
    try {
      url = new URL(req.url, 'http://internal');
    } catch {
      sendJson(res, 400, {
        success: false,
        error: { code: 'bad_request', message: 'Invalid request URL.' },
      });
      return;
    }
    let gate;
    try {
      gate = await authGuard.guard(req, res, url);
    } catch {
      // Unreadable or corrupt auth settings must fail closed, not open.
      sendJson(res, 500, {
        success: false,
        error: {
          code: 'io_error',
          message:
            'Failed to load the vault access settings. Repair .fsbrain/auth.json on the server; its log has the details.',
        },
      });
      return;
    }
    if (!gate) {
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/api/events')) {
      handleEventStream(req, res, eventBus, () =>
        authGuard.authorize(req, url).then(
          () => true,
          () => false,
        ),
      );
      return;
    }

    const authResult = await handleAuthRoutes(req, res, url, {
      authStore,
      verifier: svidVerifier,
      gate,
      auditLog,
      eventBus,
    });
    if (authResult.handled) {
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/version') {
      sendJson(res, 200, { success: true, data: versionInfo });
      return;
    }

    const routeResult = await handleFileRoutes(req, res, {
      ...(gate.spiffeId ? { spiffeId: gate.spiffeId } : {}),
      readOnly: gate.access === 'read',
      repository,
      pathResolver,
      auditLog,
      proposalStore,
      questionLog,
      patchIdempotency,
      eventBus,
      vaultIndex,
    });
    if (routeResult.handled) {
      return;
    }

    sendJson(res, 404, {
      success: false,
      error: { code: 'not_found', message: 'Endpoint not found.' },
    });
  };

  // Node ends the process on an unhandled rejection, so one bad request (say, a
  // client that disconnects mid-body) must never escape the handler.
  const listener = (req: http.IncomingMessage, res: http.ServerResponse) => {
    handler(req, res).catch(() => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      sendJson(res, 500, {
        success: false,
        error: { code: 'io_error', message: 'Failed to handle the request.' },
      });
    });
  };

  // An https.Server exposes the full http.Server surface this codebase uses
  // (listen/close/address/events); the cast keeps every existing consumer —
  // the embedded MCP bootstrap included — compiling against plain HTTP.
  const server = secureOptions
    ? (https.createServer(
        {
          ...secureOptions,
          ...(secureOptions.ca
            ? {
                // Request certs but do not require them at the TLS layer:
                // certless clients fall through to bearer (JWT-SVID) auth.
                requestCert: true,
                rejectUnauthorized: false,
              }
            : {}),
        },
        listener,
      ) as unknown as http.Server)
    : http.createServer(listener);

  // Tear down the watcher and the index (their bus subscriptions) when the
  // server closes so tests and short-lived embedded instances don't leak.
  server.on('close', () => {
    watcher.close();
    vaultIndex.close();
    if (maintenanceTimer) {
      clearInterval(maintenanceTimer);
    }
    if (feedbackTimer) {
      clearInterval(feedbackTimer);
    }
  });
  return server;
}

/**
 * Read the optional TLS environment variables:
 *   FSBRAIN_TLS_CERT / FSBRAIN_TLS_KEY   — serve HTTPS (both required together)
 *   FSBRAIN_TLS_CLIENT_CA                — additionally accept mTLS client
 *                                          certificates (X.509-SVIDs) verified
 *                                          against this CA bundle
 * Unset (the default) keeps plain HTTP — local vaults and tailnet/VPN
 * deployments that terminate TLS elsewhere need none of this.
 */
function loadTlsFromEnv(): { material: TlsMaterial; paths: string[] } | undefined {
  const certPath = process.env.FSBRAIN_TLS_CERT?.trim();
  const keyPath = process.env.FSBRAIN_TLS_KEY?.trim();
  const clientCaPath = process.env.FSBRAIN_TLS_CLIENT_CA?.trim();
  if (!certPath && !keyPath && !clientCaPath) {
    return undefined;
  }
  if (!certPath || !keyPath) {
    throw new Error('FSBRAIN_TLS_CERT and FSBRAIN_TLS_KEY must be set together.');
  }
  const material: TlsMaterial = {
    cert: readFileSync(certPath, 'utf8'),
    key: readFileSync(keyPath, 'utf8'),
    ...(clientCaPath ? { clientCa: readFileSync(clientCaPath, 'utf8') } : {}),
  };
  return { material, paths: [certPath, keyPath, ...(clientCaPath ? [clientCaPath] : [])] };
}

export function startServer(config = loadConfig()): http.Server {
  const tlsFromEnv = loadTlsFromEnv();
  const server = createServer(config, tlsFromEnv ? { tls: tlsFromEnv.material } : {});

  // SVIDs are short-lived by design (SPIRE rotates them in place), so reload
  // the secure context whenever any of the PEM files change — no restart.
  if (tlsFromEnv) {
    const reload = () => {
      try {
        const next = loadTlsFromEnv();
        if (next) {
          const secureOptions = validateServerTls(next.material);
          (server as unknown as tls.Server).setSecureContext(secureOptions);
        }
      } catch {
        // Keep serving with the previous context on a partial/failed rotation.
      }
    };
    for (const pemPath of tlsFromEnv.paths) {
      // Unref so rotation-watching never keeps a closing process alive.
      watchFile(pemPath, { interval: 5000 }, reload).unref();
    }
    server.on('close', () => {
      for (const pemPath of tlsFromEnv.paths) {
        unwatchFile(pemPath, reload);
      }
    });
  }

  const scheme = tlsFromEnv ? 'https' : 'http';
  const listener = () => {
    const address = server.address();
    const bound =
      typeof address === 'object' && address ? `${address.address}:${address.port}` : config.port;
    // eslint-disable-next-line no-console
    console.log(`API server listening on ${scheme}://${bound}`);
    // eslint-disable-next-line no-console
    console.log(`CONTENT_ROOT resolved to: ${config.contentRoot}`);
  };

  server.listen(config.port, config.host, listener);
  return server;
}
