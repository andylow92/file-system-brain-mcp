import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { VersionInfo } from '@repo/shared';

/** Run `git` in `cwd` and return stdout; throws when git is unavailable or fails. */
export type GitRunner = (args: string[], cwd: string) => string;

function runGitCommand(args: string[], cwd: string): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 2000,
    // Never let a read-only version probe take repository locks.
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
}

interface PackageRoot {
  dir: string;
  version?: string;
}

/**
 * Walk up from `startDir` to the workspace root (the package.json with
 * `workspaces`). Falls back to the nearest package.json, so a bundled or copied
 * build outside the monorepo still reports its own version.
 */
function findPackageRoot(startDir: string): PackageRoot | undefined {
  let dir = path.resolve(startDir);
  let nearest: PackageRoot | undefined;
  for (;;) {
    const packageJsonPath = path.join(dir, 'package.json');
    try {
      const parsed = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
        version?: unknown;
        workspaces?: unknown;
      };
      const version =
        typeof parsed.version === 'string' && parsed.version.trim()
          ? parsed.version.trim()
          : undefined;
      const found: PackageRoot = { dir, ...(version ? { version } : {}) };
      if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
        return found;
      }
      nearest ??= found;
    } catch {
      // No readable package.json here (or invalid JSON); keep walking up.
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return nearest;
    }
    dir = parent;
  }
}

function readGitInfo(rootDir: string, runGit: GitRunner): Omit<VersionInfo, 'version'> {
  const info: Omit<VersionInfo, 'version'> = {};
  try {
    // One call for the short hash and the committer date, NUL-separated.
    const [commit, committedAt] = runGit(['log', '-1', '--format=%h%x00%cI'], rootDir)
      .trim()
      .split('\0');
    if (commit) info.commit = commit;
    if (committedAt) info.committedAt = committedAt;
  } catch {
    // Not a git checkout, or git is not installed: omit commit fields.
  }
  try {
    // Tracked changes only: unrelated untracked files in the checkout do not
    // mean the running code differs from the commit.
    info.dirty =
      runGit(['status', '--porcelain', '--untracked-files=no'], rootDir).trim().length > 0;
  } catch {
    // Leave `dirty` absent when git cannot answer.
  }
  return info;
}

/**
 * Version of the checkout that contains this module. Discovery starts from the
 * module's own directory, never `process.cwd()`: the API can be launched from
 * anywhere (or from an embedded MCP process), and it must still describe the
 * code that is actually running.
 */
export function readVersionInfo(
  startDir = path.dirname(fileURLToPath(import.meta.url)),
  runGit: GitRunner = runGitCommand,
): VersionInfo {
  const root = findPackageRoot(startDir);
  if (!root) {
    return {};
  }
  return {
    ...(root.version ? { version: root.version } : {}),
    ...readGitInfo(root.dir, runGit),
  };
}

let cachedVersionInfo: VersionInfo | undefined;

/** The running server's version, read once per process so a later pull can't change it. */
export function getVersionInfo(): VersionInfo {
  cachedVersionInfo ??= readVersionInfo();
  return cachedVersionInfo;
}
