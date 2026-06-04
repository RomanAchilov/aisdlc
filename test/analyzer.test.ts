import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyzeRepository } from '../src/analyzer.js';
import { renderProjectContext } from '../src/markdown.js';
import type { RepositoryInfo } from '../src/types.js';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aisdlc-analysis-test-'));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

describe('analyzeRepository', () => {
  it('detects stack, commands, important files, README, and directory overview', async () => {
    await fs.mkdir(path.join(tempRoot, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempRoot, 'node_modules', 'ignored'), { recursive: true });
    await fs.writeFile(path.join(tempRoot, 'README.md'), '# Demo App\n\nA small app.', 'utf8');
    await fs.writeFile(path.join(tempRoot, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n', 'utf8');
    await fs.writeFile(
      path.join(tempRoot, 'package.json'),
      JSON.stringify({
        scripts: {
          dev: 'vite',
          build: 'vite build',
          test: 'vitest',
          lint: 'eslint .',
        },
        dependencies: {
          react: '^19.0.0',
          vite: '^6.0.0',
        },
        devDependencies: {
          typescript: '^5.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tempRoot, 'src', 'index.ts'), 'console.log("demo");\n', 'utf8');
    await fs.writeFile(path.join(tempRoot, 'node_modules', 'ignored', 'index.js'), 'ignored', 'utf8');

    const repository = fixtureRepository();
    const analysis = await analyzeRepository(tempRoot, repository);
    const markdown = renderProjectContext(repository, analysis);

    expect(analysis.stack).toEqual(expect.arrayContaining(['Node.js', 'TypeScript', 'React', 'Vite']));
    expect(analysis.packageManagers).toEqual(['pnpm']);
    expect(analysis.commands).toEqual(expect.arrayContaining(['pnpm install', 'pnpm build', 'pnpm test', 'pnpm lint']));
    expect(analysis.entryPoints).toEqual(['src/index.ts']);
    expect(markdown).toContain('## README Excerpt');
    expect(markdown).toContain('src/index.ts');
    expect(markdown).not.toContain('node_modules/ignored/index.js');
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
