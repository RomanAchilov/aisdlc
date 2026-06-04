import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizeFileName } from './output.js';
import type { AuthTokens, RepositoryInfo } from './types.js';

export type SpawnLike = typeof spawn;

export interface CloneRepositoryOptions extends AuthTokens {
  spawn?: SpawnLike;
}

export async function cloneRepository(
  repository: RepositoryInfo,
  tempRoot: string,
  options: CloneRepositoryOptions = {},
): Promise<string> {
  const targetPath = path.join(
    tempRoot,
    sanitizeFileName(`${repository.provider}-${repository.owner}-${repository.name}`),
  );
  const cloneUrl = authenticatedCloneUrl(repository, options);
  const secrets = [options.githubToken, options.bitbucketToken].filter(Boolean) as string[];

  await fs.rm(targetPath, { recursive: true, force: true });

  try {
    await runGitClone(cloneUrl, targetPath, repository.defaultBranch, options.spawn, secrets);
  } catch (error) {
    if (!repository.defaultBranch) {
      throw error;
    }

    await fs.rm(targetPath, { recursive: true, force: true });
    await runGitClone(cloneUrl, targetPath, undefined, options.spawn, secrets);
  }

  return targetPath;
}

export function authenticatedCloneUrl(
  repository: RepositoryInfo,
  tokens: AuthTokens = {},
): string {
  const token = repository.provider === 'github'
    ? tokens.githubToken
    : tokens.bitbucketToken;

  if (!token) {
    return repository.cloneUrl;
  }

  const url = new URL(repository.cloneUrl);
  if (repository.provider === 'github') {
    url.username = 'x-access-token';
    url.password = token;
  } else {
    url.username = tokens.bitbucketUsername || 'x-token-auth';
    url.password = token;
  }

  return url.toString();
}

async function runGitClone(
  cloneUrl: string,
  targetPath: string,
  branch: string | undefined,
  spawnImpl: SpawnLike = spawn,
  secrets: string[],
): Promise<void> {
  const args = ['clone', '--depth', '1', '--single-branch'];
  if (branch) {
    args.push('--branch', branch);
  }
  args.push(cloneUrl, targetPath);

  await runCommand(spawnImpl, 'git', args, secrets);
}

async function runCommand(
  spawnImpl: SpawnLike,
  command: string,
  args: string[],
  secrets: string[],
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(command, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(stderr);
        return;
      }
      reject(new Error(`${command} ${args[0]} failed with exit code ${code}: ${maskSecrets(stderr.trim(), secrets)}`));
    });
  });
}

function maskSecrets(value: string, secrets: string[]): string {
  return secrets.reduce((text, secret) => text.replaceAll(secret, '***'), value);
}
