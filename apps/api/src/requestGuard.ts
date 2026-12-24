import type http from 'node:http';
import net from 'node:net';

import type { ServerConfig } from './config.js';

const HOST_HEADER = /^(\[[0-9a-f:.]+\]|[^\s:/@?#\\[\]]+)(?::\d+)?$/i;

/** `Example.com.` / `[::1]` → `example.com` / `::1`. */
function normalizeHostname(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
}

/**
 * The API has no login, so a web page open in the user's browser must not be
 * able to use it. Binding to loopback doesn't stop that: the browser is already
 * on this machine. Two checks do:
 *
 * - **Host** must be an IP address, `localhost`, the configured `HOST`, or an
 *   allowed name. This blocks DNS rebinding, where an attacker's own domain is
 *   re-pointed at 127.0.0.1 so its page counts as same-origin.
 * - **Origin** / **Sec-Fetch-Site**, which only browsers send, must not name
 *   another site. This blocks cross-site requests (CSRF), including "simple"
 *   `text/plain` POSTs that skip the CORS preflight.
 *
 * Non-browser clients (MCP, curl) send neither browser header and are
 * unaffected. Returns the reason to refuse a request, or `null` to accept it.
 */
export function createRequestGuard(
  config: Pick<ServerConfig, 'host' | 'allowedHosts'>,
): (req: http.IncomingMessage) => string | null {
  const allowedHosts = new Set((config.allowedHosts ?? []).map(normalizeHostname));
  const knownHosts = new Set([...allowedHosts, 'localhost', normalizeHostname(config.host)]);

  function isSameOrigin(origin: string, hostHeader: string): boolean {
    try {
      const url = new URL(origin);
      return (
        url.host === hostHeader.toLowerCase() || allowedHosts.has(normalizeHostname(url.hostname))
      );
    } catch {
      // Opaque origins (sandboxed frames, `file:` pages) arrive as "null".
      return false;
    }
  }

  return (req) => {
    const hostHeader = req.headers.host ?? '';
    const hostname = normalizeHostname(HOST_HEADER.exec(hostHeader)?.[1] ?? '');
    if (!net.isIP(hostname) && !knownHosts.has(hostname)) {
      return 'Unrecognized Host header. To serve this hostname, add it to FSBRAIN_ALLOWED_HOSTS.';
    }

    const { origin } = req.headers;
    if (origin !== undefined && !isSameOrigin(origin, hostHeader)) {
      return 'Cross-origin requests are not allowed.';
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      return 'Cross-site requests are not allowed.';
    }
    return null;
  };
}
