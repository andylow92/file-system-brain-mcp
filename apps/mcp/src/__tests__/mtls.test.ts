import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createServer } from '@repo/api';
import { Agent, request } from 'undici';
import { expect, it } from 'vitest';

const bundle = fileURLToPath(new URL('../../dist/server.js', import.meta.url));
const localWithoutFixtures =
  !process.env.CI && (!existsSync(bundle) || spawnSync('openssl', ['version']).status !== 0);

// Exercise the actual TLS handshake and undici dispatcher, not a mock TLSSocket.
// The Linux CI runner provides OpenSSL. No private key fixtures live in the repo.
it.skipIf(localWithoutFixtures)(
  'attributes a bundled MCP write to its client certificate',
  async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fsbrain-mtls-'));
    const file = (name: string) => path.join(dir, name);
    const read = (name: string) => readFileSync(file(name), 'utf8');
    const openssl = (...args: string[]) =>
      execFileSync('openssl', args, { cwd: dir, stdio: 'ignore', timeout: 5000 });
    const identity = 'spiffe://example.org/agent/editor';
    const client = new Client({ name: 'mtls-test', version: '1' });
    let server: ReturnType<typeof createServer> | undefined;
    try {
      const keyArgs = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
      openssl(
        'req',
        '-x509',
        ...keyArgs,
        '-days',
        '1',
        '-subj',
        '/CN=Test CA',
        '-addext',
        'basicConstraints=critical,CA:TRUE',
        '-keyout',
        'ca.key',
        '-out',
        'ca.pem',
      );
      for (const [name, san, usage] of [
        ['server', 'IP:127.0.0.1', 'serverAuth'],
        ['client', `URI:${identity}`, 'clientAuth'],
      ]) {
        openssl(
          'req',
          '-new',
          ...keyArgs,
          '-subj',
          `/CN=${name}`,
          '-keyout',
          `${name}.key`,
          '-out',
          `${name}.csr`,
        );
        writeFileSync(file('extensions'), `subjectAltName=${san}\nextendedKeyUsage=${usage}\n`);
        openssl(
          'x509',
          '-req',
          '-in',
          `${name}.csr`,
          '-CA',
          'ca.pem',
          '-CAkey',
          'ca.key',
          '-CAcreateserial',
          '-days',
          '1',
          '-extfile',
          'extensions',
          '-out',
          `${name}.pem`,
        );
      }
      server = createServer(
        { contentRoot: file('vault'), host: '127.0.0.1', port: 0 },
        { tls: { cert: read('server.pem'), key: read('server.key'), clientCa: read('ca.pem') } },
      );
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('No server port');
      const url = `https://127.0.0.1:${address.port}`;
      const dispatcher = new Agent({ connect: { ca: read('ca.pem') } });
      try {
        const setup = await request(`${url}/api/auth`, {
          dispatcher,
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            enabled: true,
            allowLoopback: false,
            trustDomain: 'example.org',
            agents: [{ id: identity, match: 'exact', access: 'admin' }],
          }),
        });
        await setup.body.dump();
        expect(setup.statusCode).toBe(200);
        const anonymous = await request(`${url}/api/tree`, { dispatcher });
        await anonymous.body.dump();
        expect(anonymous.statusCode).toBe(401);
      } finally {
        await dispatcher.close();
      }
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [bundle],
        env: {
          API_BASE_URL: url,
          CONTENT_ROOT: file('unused'),
          FSBRAIN_CLIENT_TLS_CERT: file('client.pem'),
          FSBRAIN_CLIENT_TLS_KEY: file('client.key'),
          FSBRAIN_CLIENT_TLS_CA: file('ca.pem'),
        },
      });
      await client.connect(transport);
      const result = await client.callTool({
        name: 'create_note',
        arguments: { path: 'example.md', content: '# Verified' },
      });
      expect(result.isError).not.toBe(true);
      expect(read('vault/example.md')).toContain('# Verified');
      const audit = read('vault/.fsbrain/audit.jsonl').trim().split('\n');
      expect(audit.map((line) => JSON.parse(line))).toMatchObject([
        { actor: 'human', action: 'auth_update' },
        { actor: identity, action: 'create', path: 'example.md' },
      ]);
    } finally {
      await client.close().catch(() => undefined);
      if (server?.listening) await new Promise<void>((resolve) => server?.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
