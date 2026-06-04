#!/usr/bin/env node
import { checkbox, input, select } from '@inquirer/prompts';
import { Command, CommanderError } from 'commander';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { analyzeRepository } from './analyzer.js';
import { cloneRepository as defaultCloneRepository } from './git.js';
import { renderProjectContext } from './markdown.js';
import { resolveOutputPath, type OutputPrompts } from './output.js';
import { listRepositoriesFromSource } from './providers/index.js';
import type { AuthTokens, FetchLike, RepositoryInfo } from './types.js';

interface ParsedCliOptions extends AuthTokens {
  source: string;
  all: boolean;
  limit?: number;
  output: string;
  overwrite: boolean;
  includeForks: boolean;
}

interface CliPrompts extends OutputPrompts {
  checkbox<T>(config: {
    message: string;
    choices: Array<{ name: string; value: T; description?: string }>;
    pageSize?: number;
    required?: boolean;
  }): Promise<T[]>;
}

interface RunCliDeps {
  cwd?: string;
  fetch?: FetchLike;
  stdout?: Pick<NodeJS.WriteStream, 'write'>;
  stderr?: Pick<NodeJS.WriteStream, 'write'>;
  prompts?: CliPrompts;
  listRepositories?: (source: string, options: ParsedCliOptions & { fetch?: FetchLike }) => Promise<RepositoryInfo[]>;
  cloneRepository?: (repository: RepositoryInfo, tempRoot: string, tokens: AuthTokens) => Promise<string>;
  makeTempDir?: () => Promise<string>;
  removeTempDir?: (tempRoot: string) => Promise<void>;
}

export interface RunCliResult {
  created: string[];
  skipped: string[];
}

const defaultPrompts: CliPrompts = {
  checkbox,
  select,
  input,
};

export async function runCli(
  argv = process.argv.slice(2),
  deps: RunCliDeps = {},
): Promise<RunCliResult> {
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const options = parseCliArgs(argv, stdout, stderr);
  if (!options.source) {
    return { created: [], skipped: [] };
  }
  const cwd = deps.cwd ?? process.cwd();
  const outputDir = path.resolve(cwd, options.output);
  const tokens = {
    githubToken: options.githubToken,
    bitbucketToken: options.bitbucketToken,
    bitbucketUsername: options.bitbucketUsername,
  };
  const prompts = deps.prompts ?? defaultPrompts;
  const interactive = process.stdin.isTTY && process.stdout.isTTY && prompts === defaultPrompts
    ? true
    : prompts !== defaultPrompts;

  await fs.mkdir(outputDir, { recursive: true });

  const repositories = await (deps.listRepositories ?? listRepositoriesFromSource)(options.source, {
    ...options,
    fetch: deps.fetch,
  });
  const visibleRepositories = applyRepositoryFilters(repositories, options);

  if (visibleRepositories.length === 0) {
    throw new Error('No repositories found for the provided source.');
  }

  const selectedRepositories = options.all
    ? visibleRepositories
    : await selectRepositories(visibleRepositories, prompts, interactive);

  if (selectedRepositories.length === 0) {
    stdout.write('No repositories selected. Nothing to generate.\n');
    return { created: [], skipped: [] };
  }

  const tempRoot = deps.makeTempDir
    ? await deps.makeTempDir()
    : await fs.mkdtemp(path.join(os.tmpdir(), 'aisdlc-context-'));
  const removeTempDir = deps.removeTempDir
    ?? ((directory: string) => fs.rm(directory, { recursive: true, force: true }));

  const created: string[] = [];
  const skipped: string[] = [];

  try {
    for (const repository of selectedRepositories) {
      const decision = await resolveOutputPath(repository, outputDir, {
        overwrite: options.overwrite,
        interactive,
        prompts,
      });

      if (decision.status === 'skip') {
        stdout.write(`Skipped ${repository.fullName} because ${path.basename(decision.path)} already exists.\n`);
        skipped.push(decision.path);
        continue;
      }

      stdout.write(`Processing ${repository.fullName}...\n`);
      const localPath = await (deps.cloneRepository ?? defaultCloneRepository)(repository, tempRoot, tokens);
      const analysis = await analyzeRepository(localPath, repository);
      const markdown = renderProjectContext(repository, analysis);

      await fs.writeFile(decision.path, markdown, 'utf8');
      stdout.write(`Created ${path.relative(cwd, decision.path) || decision.path}\n`);
      created.push(decision.path);
    }
  } finally {
    await removeTempDir(tempRoot);
  }

  stdout.write(`\nCreated: ${created.length}\n`);
  if (skipped.length > 0) {
    stdout.write(`Skipped: ${skipped.length}\n`);
  }

  return { created, skipped };
}

export function parseCliArgs(
  argv: string[],
  stdout: Pick<NodeJS.WriteStream, 'write'> = process.stdout,
  stderr: Pick<NodeJS.WriteStream, 'write'> = process.stderr,
): ParsedCliOptions {
  const command = new Command();

  command
    .name('aisdlc-context')
    .description('Generate AI-ready project context files from GitHub or Bitbucket repositories.')
    .argument('<source>', 'GitHub or Bitbucket repository source URL')
    .option('--all', 'select every listed repository without prompting', false)
    .option('--limit <number>', 'limit repository list before selection', parsePositiveInteger)
    .option('-o, --output <dir>', 'directory for generated files', '.')
    .option('--overwrite', 'replace existing context files without asking', false)
    .option('--include-forks', 'include forked repositories', false)
    .option('--github-token <token>', 'GitHub token. Defaults to GITHUB_TOKEN')
    .option('--bitbucket-token <token>', 'Bitbucket token. Defaults to BITBUCKET_TOKEN')
    .configureOutput({
      writeOut: (value) => stdout.write(value),
      writeErr: (value) => stderr.write(value),
    })
    .exitOverride();

  try {
    command.parse(argv, { from: 'user' });
  } catch (error) {
    if (error instanceof CommanderError && error.code === 'commander.helpDisplayed') {
      return {
        source: '',
        all: false,
        output: '.',
        overwrite: false,
        includeForks: false,
      };
    }
    throw error;
  }

  const opts = command.opts<{
    all: boolean;
    limit?: number;
    output: string;
    overwrite: boolean;
    includeForks: boolean;
    githubToken?: string;
    bitbucketToken?: string;
  }>();

  return {
    source: command.args[0],
    all: opts.all,
    limit: opts.limit,
    output: opts.output,
    overwrite: opts.overwrite,
    includeForks: opts.includeForks,
    githubToken: opts.githubToken ?? process.env.GITHUB_TOKEN,
    bitbucketToken: opts.bitbucketToken ?? process.env.BITBUCKET_TOKEN,
    bitbucketUsername: process.env.BITBUCKET_USERNAME,
  };
}

function applyRepositoryFilters(
  repositories: RepositoryInfo[],
  options: Pick<ParsedCliOptions, 'includeForks' | 'limit'>,
): RepositoryInfo[] {
  const filtered = options.includeForks
    ? repositories
    : repositories.filter((repository) => !repository.isFork);

  return typeof options.limit === 'number'
    ? filtered.slice(0, options.limit)
    : filtered;
}

async function selectRepositories(
  repositories: RepositoryInfo[],
  prompts: CliPrompts,
  interactive: boolean,
): Promise<RepositoryInfo[]> {
  if (!interactive) {
    throw new Error('Interactive selection requires a TTY. Use --all for non-interactive runs.');
  }

  return prompts.checkbox<RepositoryInfo>({
    message: 'Select repositories',
    pageSize: 20,
    required: false,
    choices: repositories.map((repository) => ({
      name: formatRepositoryChoice(repository),
      value: repository,
      description: repository.description,
    })),
  });
}

function formatRepositoryChoice(repository: RepositoryInfo): string {
  const meta = [
    repository.provider,
    repository.visibility,
    repository.language,
    repository.updatedAt?.slice(0, 10),
  ].filter(Boolean).join(' | ');
  return `${repository.fullName}${meta ? ` (${meta})` : ''}`;
}

function parsePositiveInteger(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error('--limit must be a positive number.');
  }
  return parsed;
}

function isMainModule(): boolean {
  const entryPoint = process.argv[1];
  if (!entryPoint) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(entryPoint)).href;
}

if (isMainModule()) {
  runCli().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
}
