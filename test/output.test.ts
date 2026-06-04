import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextAvailablePath, resolveOutputPath, sanitizeFileName } from '../src/output.js';
import type { RepositoryInfo } from '../src/types.js';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aisdlc-output-test-'));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

describe('output file helpers', () => {
  it('sanitizes repository names for markdown file names', () => {
    expect(sanitizeFileName('my repo:api/v1')).toBe('my-repo-api-v1');
    expect(sanitizeFileName('')).toBe('repository');
  });

  it('finds the next available rename path', async () => {
    const filePath = path.join(tempRoot, 'demo-project-context.md');
    await fs.writeFile(filePath, 'existing', 'utf8');

    expect(await nextAvailablePath(filePath)).toBe(path.join(tempRoot, 'demo-project-context-2.md'));
  });

  it('asks for rename when an output file already exists', async () => {
    const repository = fixtureRepository();
    const original = path.join(tempRoot, 'demo-project-context.md');
    await fs.writeFile(original, 'existing', 'utf8');

    const decision = await resolveOutputPath(repository, tempRoot, {
      overwrite: false,
      interactive: true,
      prompts: {
        select: async <T>() => 'rename' as T,
        input: async () => 'custom-context.md',
      },
    });

    expect(decision).toEqual({
      status: 'write',
      path: path.join(tempRoot, 'custom-context.md'),
    });
  });

  it('skips existing output in non-interactive mode without overwrite', async () => {
    const repository = fixtureRepository();
    const original = path.join(tempRoot, 'demo-project-context.md');
    await fs.writeFile(original, 'existing', 'utf8');

    await expect(resolveOutputPath(repository, tempRoot, {
      overwrite: false,
      interactive: false,
      prompts: {
        select: async <T>() => 'overwrite' as T,
        input: async () => 'unused.md',
      },
    })).resolves.toEqual({
      status: 'skip',
      path: original,
    });
  });
});

function fixtureRepository(): RepositoryInfo {
  return {
    provider: 'github',
    owner: 'acme',
    name: 'demo',
    fullName: 'acme/demo',
    cloneUrl: 'https://github.com/acme/demo.git',
    visibility: 'public',
    isFork: false,
  };
}
