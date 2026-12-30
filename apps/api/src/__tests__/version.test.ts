import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readVersionInfo, type GitRunner } from '../version.js';

describe('readVersionInfo', () => {
  let temp = '';

  beforeEach(async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'fsbrain-version-'));
  });

  afterEach(async () => {
    await rm(temp, { recursive: true, force: true });
  });

  it('reads the workspace root package version and git metadata', async () => {
    const root = path.join(temp, 'repo');
    const moduleDir = path.join(root, 'apps', 'api', 'src');
    await mkdir(moduleDir, { recursive: true });
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ version: '1.2.3', workspaces: ['apps/*'] }),
    );
    await writeFile(
      path.join(root, 'apps', 'api', 'package.json'),
      JSON.stringify({ version: '9.9.9' }),
    );

    const calls: Array<{ args: string[]; cwd: string }> = [];
    const runGit: GitRunner = (args, cwd) => {
      calls.push({ args, cwd });
      if (args[0] === 'log') {
        return 'abc1234\x002026-12-28T19:14:11+01:00\n';
      }
      return ' M apps/web/src/App.tsx\n';
    };

    expect(readVersionInfo(moduleDir, runGit)).toEqual({
      version: '1.2.3',
      commit: 'abc1234',
      committedAt: '2026-12-28T19:14:11+01:00',
      dirty: true,
    });
    expect(calls).toEqual([
      { args: ['log', '-1', '--format=%h%x00%cI'], cwd: root },
      { args: ['status', '--porcelain', '--untracked-files=no'], cwd: root },
    ]);
  });

  it('reports a clean checkout and tolerates a missing commit date', async () => {
    await writeFile(path.join(temp, 'package.json'), JSON.stringify({ version: '0.4.0' }));
    const runGit: GitRunner = (args) => (args[0] === 'log' ? 'deadbee\n' : '');

    expect(readVersionInfo(temp, runGit)).toEqual({
      version: '0.4.0',
      commit: 'deadbee',
      dirty: false,
    });
  });

  it('omits git fields when git is unavailable', async () => {
    await writeFile(path.join(temp, 'package.json'), JSON.stringify({ version: '0.4.0' }));
    const runGit: GitRunner = () => {
      throw new Error('git: command not found');
    };

    expect(readVersionInfo(temp, runGit)).toEqual({ version: '0.4.0' });
  });

  it('falls back to the nearest package.json when there is no workspace root', async () => {
    const nested = path.join(temp, 'app', 'inner');
    await mkdir(nested, { recursive: true });
    await writeFile(path.join(temp, 'app', 'package.json'), JSON.stringify({ version: '2.0.0' }));
    const runGit: GitRunner = () => {
      throw new Error('not a git repository');
    };

    expect(readVersionInfo(nested, runGit)).toEqual({ version: '2.0.0' });
  });

  it('returns an empty object when no package.json exists', async () => {
    const runGit: GitRunner = () => {
      throw new Error('should not be called');
    };

    expect(readVersionInfo(temp, runGit)).toEqual({});
  });
});
