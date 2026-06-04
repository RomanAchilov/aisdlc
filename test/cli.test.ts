import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseCliArgs, runCli } from '../src/cli.js';
import type { RepositoryInfo } from '../src/types.js';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aisdlc-cli-test-'));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

describe('parseCliArgs', () => {
  it('parses CLI options and token flags', () => {
    const options = parseCliArgs([
      'https://github.com/acme?tab=repositories',
      '--all',
      '--limit',
      '2',
      '--output',
      'contexts',
      '--overwrite',
      '--include-forks',
      '--github-token',
      'github-token',
      '--bitbucket-token',
      'bitbucket-token',
    ]);

    expect(options).toMatchObject({
      source: 'https://github.com/acme?tab=repositories',
      all: true,
      limit: 2,
      output: 'contexts',
      overwrite: true,
      includeForks: true,
      githubToken: 'github-token',
      bitbucketToken: 'bitbucket-token',
    });
  });
});

describe('runCli', () => {
  it('writes generated context files to the invocation directory', async () => {
    const cwd = path.join(tempRoot, 'caller');
    const clone = path.join(tempRoot, 'clone');
    await fs.mkdir(path.join(clone, 'src'), { recursive: true });
    await fs.mkdir(cwd, { recursive: true });
    await fs.writeFile(path.join(clone, 'README.md'), '# Demo\n', 'utf8');
    await fs.writeFile(
      path.join(clone, 'package.json'),
      JSON.stringify({
        scripts: {
          build: 'tsc',
        },
        devDependencies: {
          typescript: '^5.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(clone, 'src', 'index.ts'), 'export const value = 1;\n', 'utf8');

    const repository = fixtureRepository();
    const written: string[] = [];
    const result = await runCli([
      'https://github.com/acme?tab=repositories',
      '--all',
      '--overwrite',
    ], {
      cwd,
      stdout: { write: (value: string) => { written.push(value); return true; } },
      stderr: { write: () => true },
      listRepositories: async () => [repository],
      cloneRepository: async () => clone,
      makeTempDir: async () => path.join(tempRoot, 'tmp-clones'),
      removeTempDir: async () => undefined,
    });

    const outputPath = path.join(cwd, 'demo-project-context.md');
    const context = await fs.readFile(outputPath, 'utf8');

    expect(result.created).toEqual([outputPath]);
    expect(context).toContain('# demo Project Context');
    expect(context).toContain('- Provider: GitHub');
    expect(context).toContain('- `npm run build`');
    expect(written.join('')).toContain('Created demo-project-context.md');
    await expect(fs.stat(path.join(tempRoot, 'tmp-clones', 'demo-project-context.md'))).rejects.toThrow();
  });

  it('uses injected prompts for interactive repository selection', async () => {
    const cwd = path.join(tempRoot, 'caller');
    const clone = path.join(tempRoot, 'clone');
    await fs.mkdir(clone, { recursive: true });
    await fs.mkdir(cwd, { recursive: true });
    await fs.writeFile(path.join(clone, 'README.md'), '# Demo\n', 'utf8');

    const repository = fixtureRepository();
    const result = await runCli(['https://bitbucket.org/acme'], {
      cwd,
      stdout: { write: () => true },
      stderr: { write: () => true },
      listRepositories: async () => [repository],
      cloneRepository: async () => clone,
      prompts: {
        checkbox: async <T>() => [repository as T],
        select: async <T>() => 'overwrite' as T,
        input: async () => 'unused.md',
      },
    });

    expect(result.created).toHaveLength(1);
  });

  it('skips existing output before cloning in non-interactive mode', async () => {
    const cwd = path.join(tempRoot, 'caller');
    await fs.mkdir(cwd, { recursive: true });
    await fs.writeFile(path.join(cwd, 'demo-project-context.md'), 'existing', 'utf8');

    let cloneCalled = false;
    const result = await runCli([
      'https://github.com/acme?tab=repositories',
      '--all',
    ], {
      cwd,
      stdout: { write: () => true },
      stderr: { write: () => true },
      listRepositories: async () => [fixtureRepository()],
      cloneRepository: async () => {
        cloneCalled = true;
        return tempRoot;
      },
    });

    expect(cloneCalled).toBe(false);
    expect(result).toEqual({
      created: [],
      skipped: [path.join(cwd, 'demo-project-context.md')],
    });
  });
});

function fixtureRepository(): RepositoryInfo {
  return {
    provider: 'github',
    owner: 'acme',
    name: 'demo',
    fullName: 'acme/demo',
    description: 'Demo repo',
    htmlUrl: 'https://github.com/acme/demo',
    cloneUrl: 'https://github.com/acme/demo.git',
    defaultBranch: 'main',
    language: 'TypeScript',
    visibility: 'public',
    isFork: false,
    updatedAt: '2026-01-01T00:00:00Z',
  };
}
