import fs from 'node:fs/promises';
import path from 'node:path';
import type { RepositoryInfo } from './types.js';

export interface OutputPrompts {
  select<T>(config: {
    message: string;
    choices: Array<{ name: string; value: T; description?: string }>;
  }): Promise<T>;
  input(config: {
    message: string;
    default?: string;
    validate?: (value: string) => boolean | string | Promise<boolean | string>;
  }): Promise<string>;
}

export interface ResolveOutputOptions {
  overwrite: boolean;
  interactive: boolean;
  prompts: OutputPrompts;
}

export interface OutputDecision {
  status: 'write' | 'skip';
  path: string;
}

type ExistingFileAction = 'overwrite' | 'skip' | 'rename';

export function contextFileName(repository: RepositoryInfo): string {
  return `${sanitizeFileName(repository.name)}-project-context.md`;
}

export function sanitizeFileName(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'repository';
}

export async function resolveOutputPath(
  repository: RepositoryInfo,
  outputDir: string,
  options: ResolveOutputOptions,
): Promise<OutputDecision> {
  let targetPath = path.join(outputDir, contextFileName(repository));

  if (options.overwrite || !(await pathExists(targetPath))) {
    return { status: 'write', path: targetPath };
  }

  if (!options.interactive) {
    return { status: 'skip', path: targetPath };
  }

  while (await pathExists(targetPath)) {
    const action = await options.prompts.select<ExistingFileAction>({
      message: `${path.basename(targetPath)} already exists`,
      choices: [
        { name: 'Overwrite existing file', value: 'overwrite' },
        { name: 'Skip this repository', value: 'skip' },
        { name: 'Rename output file', value: 'rename' },
      ],
    });

    if (action === 'overwrite') {
      return { status: 'write', path: targetPath };
    }

    if (action === 'skip') {
      return { status: 'skip', path: targetPath };
    }

    const nextPath = await nextAvailablePath(targetPath);
    const fileName = await options.prompts.input({
      message: 'New markdown file name',
      default: path.basename(nextPath),
      validate: validateMarkdownFileName,
    });
    targetPath = path.join(outputDir, normalizeMarkdownFileName(fileName));
  }

  return { status: 'write', path: targetPath };
}

export async function nextAvailablePath(filePath: string): Promise<string> {
  const directory = path.dirname(filePath);
  const extension = path.extname(filePath);
  const baseName = path.basename(filePath, extension);

  for (let index = 2; index < 10_000; index += 1) {
    const candidate = path.join(directory, `${baseName}-${index}${extension}`);
    if (!(await pathExists(candidate))) {
      return candidate;
    }
  }

  throw new Error(`Could not find an available output path for ${filePath}`);
}

export async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function normalizeMarkdownFileName(fileName: string): string {
  const sanitized = sanitizeFileName(path.basename(fileName));
  return sanitized.toLowerCase().endsWith('.md') ? sanitized : `${sanitized}.md`;
}

function validateMarkdownFileName(fileName: string): boolean | string {
  if (!fileName.trim()) {
    return 'File name is required.';
  }
  if (fileName.includes('/') || fileName.includes('\\')) {
    return 'Enter a file name, not a path.';
  }
  return true;
}
