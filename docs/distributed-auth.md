# Sharing one vault with agents on other machines (optional SPIFFE auth)

fsbrain is local-first, and stays that way: **auth is off by default and nothing
changes until you enable it.** This document is for the moment you want _one_
vault — one search index, one review queue, one audit log — shared by agents
running on other machines and networks.

The model is hub-and-spoke:

```
             agent laptop A                agent server B
        ┌─────────────────────┐       ┌─────────────────────┐
        │ MCP host (Claude,   │       │ any MCP host        │
        │ Cursor, OpenClaw…)  │       │                     │
        │   └─ fsbrain-mcp    │       │   └─ fsbrain-mcp    │
        │      (proxied mode) │       │      (proxied mode) │
        └──────────┬──────────┘       └──────────┬──────────┘
                   │  HTTPS + SPIFFE identity    │
                   └──────────────┬──────────────┘
                                  ▼
                     ┌─────────────────────────┐
                     │  the hub: apps/api      │
                     │  vault · index · queue  │
                     │  audit log · events     │
                     └─────────────────────────┘
```

Each agent machine runs the stdio MCP server in **proxied mode**
(`API_BASE_URL=https://vault.example.com`); the hub owns the state. Writes keep
their optimistic-concurrency guarantees (`etag` + 409), all proposals land in
the one review queue, and — once auth is on — the audit log attributes every
write to a **verified identity** instead of a self-declared header.

## Tier 0: private network, no auth

If all machines can share a VPN/tailnet (Tailscale, WireGuard), you need
nothing from this document:

```bash
# On the hub
HOST=0.0.0.0 CONTENT_ROOT=/srv/vault npm run dev:api

# On each agent machine
API_BASE_URL="http://${TAILNET_IP}:3001" MCP_ACTOR=agent:laptop-a fsbrain-mcp
```

The API listens on `127.0.0.1` unless `HOST` is set. To reach the hub by a
hostname instead of an IP address, add that name to `FSBRAIN_ALLOWED_HOSTS` on
the hub. It answers `403` to names it doesn't know.

Auth here is network membership. The rest of this document is for when that
isn't enough — public exposure, per-agent permissions, or trustworthy
attribution.

## What enabling auth changes

Keep the hub private during setup. In the web UI (shield icon → _Vault access_),
save the configuration and test a token before enabling auth. The switch uses
the saved configuration. You can also configure and enable it from the hub:

```bash
curl -X PUT http://127.0.0.1:3001/api/auth \
  -H 'Content-Type: application/json' \
  -d '{
    "enabled": true,
    "trustDomain": "example.org",
    "audience": "fsbrain",
    "jwks": { "file": "/etc/fsbrain/bundle.jwks.json" },
    "defaultAccess": "none",
    "agents": [
      { "id": "spiffe://example.org/readonly/", "match": "prefix", "access": "read" },
      { "id": "spiffe://example.org/agent/laptop-a", "match": "exact", "access": "readwrite" },
      { "id": "spiffe://example.org/agent/operator", "match": "exact", "access": "admin" }
    ]
  }'
```

The behavior contract:

| Situation                           | Behavior                                                                                                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Auth **disabled** (default)         | Vault operations are open. Anonymous remote callers cannot view rules or change settings.                                                                                                                    |
| Enabled, request from loopback      | Exempt while `allowLoopback` is on (default) — the local web UI and embedded MCP keep working with zero setup. Loopback acts as the owner (`admin`). `Host` and `Origin` must name loopback too (see below). |
| Enabled, remote request             | Must present a SPIFFE identity: an `Authorization: Bearer <JWT-SVID>` or an mTLS client certificate (X.509-SVID). Verified id → access level via your rules.                                                 |
| Verified write                      | The audit log, live events, and proposals record the **SPIFFE ID** as the actor; a client-sent `X-Actor` is ignored.                                                                                         |
| `GET /health`                       | Credential-free. Hides `contentRoot` remotely when enabled and everywhere when the loopback exemption is off.                                                                                                |
| Changing settings (`PUT /api/auth`) | Exempt loopback or a verified admin. With the exemption off, admin authentication remains available even when vault auth is disabled. Every saved change is audited as `auth_update`.                        |
| Settings storage                    | `<CONTENT_ROOT>/.fsbrain/auth.json` (owner-only `0600`, atomic writes). No secrets — a trust domain, public keys/locations, rules. A file that can't be used fails closed (see _Recovery_).                  |

The loopback exemption needs more than a loopback socket. The `Host` header, and
`Origin` when the browser sends one, must be `localhost`, `127.x.x.x` or
`[::1]`. Otherwise a web page open on the hub could rebind its own domain to
`127.0.0.1` and act as the owner. Any other request counts as remote, so open
the local web UI by one of those names. A name in `FSBRAIN_ALLOWED_HOSTS` may
reach the API but never gets the exemption. While auth is disabled, vault
operations stay open to anyone who can reach the API.

`read` permits reads and token dry runs. A read-only identity can call
`GET /api/think`, but its questions are not added to the question log.
`readwrite` adds vault mutations, proposals, and `think?synthesize=1`, which
spends the hub's provider key. It is also needed to read old versions and deleted
notes (`GET /api/history`), because they include text that someone chose to remove.
`admin` also permits settings changes. **Only
humans can resolve proposals.** Every verified SPIFFE workload, including an admin, is denied
approval and rejection. Local `agent:` actors are also denied by convention.

`defaultAccess` is `none` for new configurations and for missing or invalid
stored values. Explicit `read` and `readwrite` settings survive upgrades.
Exact rules win, followed by the longest matching prefix, then configured
order for ties. A prefix ending in `/team` matches `/team` and `/team/a`,
but excludes `/teamwork`. A trailing `/team/` selects descendants only.
Settings changes take effect on the next request. An open `/api/events` stream is
checked again before each event and heartbeat (every 15 seconds), and closes
once its caller loses access or its token expires. Reconnect with a fresh token.

## Identity option A — JWT-SVIDs without any infrastructure

You don't need SPIRE to start. A SPIFFE identity is just a signed statement;
any keypair whose public half the hub trusts (its JWKS) works, and you can
upgrade to SPIRE later **without touching the vault** — the contract (a
JWT-SVID with a `spiffe://` subject) is identical.

Mint a keypair + tokens with Node and [jose](https://github.com/panva/jose)
(already a dependency of `apps/api`):

```js
// mint.mjs — node mint.mjs > token.jwt   (writes bundle.jwks.json on first run)
import { SignJWT, exportJWK, generateKeyPair, importJWK } from 'jose';
import { readFile, writeFile } from 'node:fs/promises';

const SUB = 'spiffe://example.org/agent/laptop-a';
let keys;
try {
  keys = JSON.parse(await readFile('signing-key.json', 'utf8'));
} catch {
  const pair = await generateKeyPair('ES256', { extractable: true });
  keys = { private: await exportJWK(pair.privateKey), public: await exportJWK(pair.publicKey) };
  keys.public.alg = 'ES256';
  keys.public.kid = 'k1';
  await writeFile('signing-key.json', JSON.stringify(keys), { mode: 0o600, flag: 'wx' });
  await writeFile('bundle.jwks.json', JSON.stringify({ keys: [keys.public] }));
}
const token = await new SignJWT({})
  .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
  .setSubject(SUB)
  .setAudience('fsbrain')
  .setIssuedAt()
  .setExpirationTime('1h')
  .sign(await importJWK(keys.private, 'ES256'));
console.log(token);
```

Copy `bundle.jwks.json` to the hub (the `jwks.file` setting above — or paste
it as `inline` in the settings dialog). Run the issuer on a trusted machine
and deliver each agent only its own token. Refresh before expiry using an
atomic file replacement. Keep the signing key private because it can issue
any identity in the trust domain.

## Identity option B — SPIRE (the real thing)

With [SPIRE](https://spiffe.io/docs/latest/spire-about/) you get attested,
auto-rotating identities and never handle a signing key yourself:

1. Run a **SPIRE server** (one per trust domain) and a **SPIRE agent** on each
   machine that hosts an fsbrain agent (join-token attestation is fine for
   VMs/laptops).
2. Register each workload, e.g.
   `spire-server entry create -spiffeID spiffe://example.org/agent/laptop-a …`
3. On each agent machine, have [spiffe-helper](https://github.com/spiffe/spiffe-helper)
   (or `spire-agent api fetch jwt -audience fsbrain`) write the JWT-SVID to a
   file on a timer. The MCP server reads the file on each proxied request.
4. On the hub, either sync the trust bundle to a file (`jwks.file`) or run
   SPIRE's OIDC Discovery Provider and set `jwks.url` to its **HTTPS** keys
   endpoint. HTTP sources are rejected, including hand-edited settings.
   File JWKS rotation is detected even if the timestamp stays unchanged.

One trust domain can span all your networks — SPIRE agents dial out to the
server, so no federation is needed until a second organization is involved.

## Identity option C — mTLS X.509-SVIDs

For certificate-based identity (and/or TLS termination in the API itself),
start the hub with:

```bash
HOST=0.0.0.0 \
FSBRAIN_ALLOWED_HOSTS=vault.example.com \
FSBRAIN_TLS_CERT=/etc/fsbrain/server.pem \
FSBRAIN_TLS_KEY=/etc/fsbrain/server.key \
FSBRAIN_TLS_CLIENT_CA=/etc/fsbrain/agents-ca.pem \
npm run dev:api
```

The client certificate must verify against `agents-ca.pem` and contain
exactly one URI SAN, a SPIFFE ID in the configured trust domain. Other SAN
types may coexist. A connection without a usable certificate can still
authenticate with a bearer token. For mTLS-only operation, omit the JWKS
and configure the client CA on the API itself.

Both server and client validate PEM material before swapping TLS contexts
or dispatchers. An empty or malformed CA bundle or mismatched certificate
and key leaves the previous configuration active during rotation. Invalid
startup material fails startup. Text around the certificate blocks, such as
`#` comments or `Bag Attributes`, is ignored. If a reverse proxy terminates TLS, use
bearer authentication unless the API directly verifies the client certificate.

## Connecting an agent

On each agent machine, run the stdio MCP server in proxied mode with
credentials. The examples assume `fsbrain-mcp` is on your `PATH`. From a
built checkout, substitute `node apps/mcp/dist/server.js` for `fsbrain-mcp`.
Host config snippets are in [`CONNECT.md`](CONNECT.md).

```bash
# Rotating JWT-SVID
API_BASE_URL=https://vault.example.com \
FSBRAIN_API_TOKEN_FILE=/run/spiffe/svid.jwt \
fsbrain-mcp

# Static token supplied by the issuer
API_BASE_URL=https://vault.example.com FSBRAIN_API_TOKEN="$(cat /run/spiffe/svid.jwt)" fsbrain-mcp

# optional client TLS (X.509-SVID identity and/or a private server CA):
FSBRAIN_CLIENT_TLS_CERT=/run/spiffe/svid.pem \
FSBRAIN_CLIENT_TLS_KEY=/run/spiffe/svid.key \
FSBRAIN_CLIENT_TLS_CA=/etc/fsbrain/hub-ca.pem \
API_BASE_URL=https://vault.example.com fsbrain-mcp
```

`FSBRAIN_API_TOKEN` takes precedence over the file. A missing or empty token
file fails proxy startup. During rotation, an empty read of the same file
temporarily reuses the last nonempty token. The hub still checks expiry.
Embedded mode ignores all proxy credentials. For verified requests, the hub
records the full SPIFFE ID instead of the `MCP_ACTOR` header.

## API reference

- `GET /api/auth` — status. Exempt loopback and verified admins also get the full rule
  list; every caller gets `caller: { kind, spiffeId?, access? }` ("who am I").
- `PUT /api/auth` — partial update (only provided fields change). Exempt
  loopback or verified `admin` only.
- `POST /api/auth/test` — `{ "token": "…" }` → `{ valid, spiffeId?, access?,
reason? }`. Dry run; grants nothing.

Denial codes: `unauthorized` (no credential), `invalid_token` (signature/
expiry/audience), `not_spiffe_subject`, `wrong_trust_domain`,
`not_authorized` (verified, no access), `read_only`, `admin_required`,
`forbidden` (unknown hostname or another website, refused before auth),
`local_only` (auth settings from remote while disabled), and
`auth_misconfigured` (503 — the hub has no usable JWKS or trust domain).

## Operational notes

- **Same-host reverse proxy.** Keep the proxy private until you set
  `allowLoopback: false`. Otherwise forwarded traffic can inherit local owner
  privileges. Pass the original `Host` header through and list the public
  hostname in `FSBRAIN_ALLOWED_HOSTS`. The API ignores `X-Forwarded-For`. Turning off the exemption
  requires a reachable admin rule in the trust domain and either a configured
  JWKS or an API server verifying client certificates. Test the actual admin
  credential first. Configuration checks cannot establish that an issuer is
  available or that you possess a usable credential.
- **Recovery.** With the exemption off, use a verified admin for settings
  even after disabling vault auth. Disabling auth opens vault operations to
  the network, so isolate the hub first. To recover without credentials,
  disconnect the proxy and restrict network access before restoring
  `allowLoopback` in `<CONTENT_ROOT>/.fsbrain/auth.json`. Settings are read
  per request. Recheck the admin credential before reconnecting the proxy.
- **Broken `auth.json`.** A file that isn't a valid JSON object denies every
  request with a 500, local ones included, because it may have turned the
  loopback exemption off. If it parses but `enabled` is on without a valid
  trust domain, only exempt loopback gets in. Both are logged on the server's
  stderr. Repair the file to recover; no restart is needed. Deleting it
  restores the defaults, which leave auth **off**.
- **What this is not:** rate limiting, request quotas, or DoS protection —
  put a reverse proxy in front for those. And remember the review queue is
  still your write-gate of last resort: agents can be given `readwrite` yet
  still be steered to `propose_edit` workflows.
