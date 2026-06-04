import fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import type { FileEntry, FileSnippet, ProjectAnalysis, RepositoryInfo } from './types.js';

const MAX_FILE_BYTES = 80_000;
const MAX_SNIPPET_CHARS = 6_000;
const MAX_README_CHARS = 10_000;
const MAX_SNIPPETS = 20;
const MAX_FILES = 5_000;

const IGNORED_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  '.cache',
  '.tmp',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.pytest_cache',
  '__pycache__',
  'node_modules',
  'dist',
  'build',
  'coverage',
  'target',
  'vendor',
  '.venv',
  'venv',
]);

const IMPORTANT_BASENAMES = new Set([
  'README.md',
  'README',
  'readme.md',
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'tsconfig.json',
  'jsconfig.json',
  'vite.config.ts',
  'vite.config.js',
  'next.config.js',
  'next.config.mjs',
  'nuxt.config.ts',
  'nuxt.config.js',
  'svelte.config.js',
  'astro.config.mjs',
  'pyproject.toml',
  'requirements.txt',
  'Pipfile',
  'poetry.lock',
  'go.mod',
  'Cargo.toml',
  'pom.xml',
  'build.gradle',
  'settings.gradle',
  'composer.json',
  'Gemfile',
  'Dockerfile',
  'docker-compose.yml',
  'compose.yaml',
  'bitbucket-pipelines.yml',
  '.gitlab-ci.yml',
]);

const SOURCE_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.astro',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.cs',
  '.php',
  '.rb',
]);

export async function analyzeRepository(
  repositoryRoot: string,
  repository: RepositoryInfo,
): Promise<ProjectAnalysis> {
  const warnings: string[] = [];
  const files = await collectFiles(repositoryRoot, warnings);
  const importantFiles = pickImportantFiles(files);
  const snippets = await readImportantSnippets(repositoryRoot, importantFiles, warnings);
  const readme = await readReadme(repositoryRoot, files, warnings);
  const inferred = inferProject(repository, files, snippets);

  return {
    files,
    importantFiles,
    snippets,
    readmePath: readme?.path,
    readmeExcerpt: readme?.content,
    stack: inferred.stack,
    packageManagers: inferred.packageManagers,
    commands: inferred.commands,
    entryPoints: inferred.entryPoints,
    warnings,
  };
}

async function collectFiles(rootPath: string, warnings: string[]): Promise<FileEntry[]> {
  const files: FileEntry[] = [];
  await walk(rootPath, '', files, warnings);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function walk(
  rootPath: string,
  relativePath: string,
  files: FileEntry[],
  warnings: string[],
): Promise<void> {
  if (files.length >= MAX_FILES) {
    return;
  }

  const absolutePath = path.join(rootPath, relativePath);
  let entries: Dirent[];

  try {
    entries = await fs.readdir(absolutePath, { withFileTypes: true });
  } catch (error) {
    warnings.push(`Could not read directory ${relativePath || '.'}: ${errorMessage(error)}`);
    return;
  }

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) {
      continue;
    }

    const childRelativePath = path.join(relativePath, entry.name);

    if (entry.isDirectory()) {
      await walk(rootPath, childRelativePath, files, warnings);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    try {
      const stat = await fs.stat(path.join(rootPath, childRelativePath));
      files.push({
        path: toPosixPath(childRelativePath),
        size: stat.size,
      });
    } catch (error) {
      warnings.push(`Could not stat ${toPosixPath(childRelativePath)}: ${errorMessage(error)}`);
    }

    if (files.length >= MAX_FILES) {
      warnings.push(`File listing reached ${MAX_FILES} files and was truncated.`);
      return;
    }
  }
}

export function pickImportantFiles(files: FileEntry[]): FileEntry[] {
  const directMatches = files.filter((file) => {
    const baseName = path.posix.basename(file.path);
    return IMPORTANT_BASENAMES.has(file.path) || IMPORTANT_BASENAMES.has(baseName);
  });
  const workflowFiles = files.filter((file) => file.path.startsWith('.github/workflows/') && /\.ya?ml$/i.test(file.path));
  const sourceCandidates = files
    .filter((file) => SOURCE_EXTENSIONS.has(path.posix.extname(file.path)))
    .filter((file) => /(^|\/)(src|app|pages|routes|server|api|lib|cmd)\//.test(file.path))
    .slice(0, 12);

  return uniqueByPath([...directMatches, ...workflowFiles, ...sourceCandidates])
    .filter((file) => file.size <= MAX_FILE_BYTES)
    .slice(0, MAX_SNIPPETS);
}

async function readImportantSnippets(
  rootPath: string,
  files: FileEntry[],
  warnings: string[],
): Promise<FileSnippet[]> {
  const snippets: FileSnippet[] = [];

  for (const file of files) {
    try {
      const content = await readRepositoryFile(rootPath, file.path);
      if (isProbablyBinary(content)) {
        continue;
      }

      snippets.push({
        path: file.path,
        content: truncate(content.trim(), MAX_SNIPPET_CHARS),
      });
    } catch (error) {
      warnings.push(`Could not read ${file.path}: ${errorMessage(error)}`);
    }
  }

  return snippets;
}

async function readReadme(
  rootPath: string,
  files: FileEntry[],
  warnings: string[],
): Promise<FileSnippet | undefined> {
  const readme = files.find((file) => /^readme(\.[a-z0-9]+)?$/i.test(path.posix.basename(file.path)));
  if (!readme || readme.size > MAX_FILE_BYTES) {
    return undefined;
  }

  try {
    const content = await readRepositoryFile(rootPath, readme.path);
    if (isProbablyBinary(content)) {
      return undefined;
    }
    return {
      path: readme.path,
      content: truncate(content.trim(), MAX_README_CHARS),
    };
  } catch (error) {
    warnings.push(`Could not read README ${readme.path}: ${errorMessage(error)}`);
    return undefined;
  }
}

function inferProject(
  repository: RepositoryInfo,
  files: FileEntry[],
  snippets: FileSnippet[],
): Pick<ProjectAnalysis, 'stack' | 'packageManagers' | 'commands' | 'entryPoints'> {
  const fileSet = new Set(files.map((file) => file.path));
  const stack = new Set<string>();
  const packageManagers = new Set<string>();
  const commands = new Set<string>();
  const entryPoints = new Set<string>();

  if (repository.language) {
    stack.add(repository.language);
  }

  inferLanguageFromExtensions(files, stack);

  const packageJson = snippets.find((snippet) => snippet.path === 'package.json');
  if (packageJson) {
    stack.add('Node.js');
    const manager = detectPackageManager(fileSet);
    packageManagers.add(manager);
    addInstallCommand(manager, fileSet, commands);
    try {
      const pkg = JSON.parse(packageJson.content) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      inferNodeStack({ ...pkg.dependencies, ...pkg.devDependencies }, stack);
      inferPackageScripts(manager, pkg.scripts, commands);
    } catch {
      commands.add(`${manager} install`);
    }
  }

  if (fileSet.has('requirements.txt')) {
    stack.add('Python');
    commands.add('pip install -r requirements.txt');
  }
  if (fileSet.has('pyproject.toml')) {
    stack.add('Python');
    commands.add('pip install -e .');
  }
  if (fileSet.has('go.mod')) {
    stack.add('Go');
    commands.add('go test ./...');
  }
  if (fileSet.has('Cargo.toml')) {
    stack.add('Rust');
    commands.add('cargo test');
  }
  if (fileSet.has('pom.xml')) {
    stack.add('Java/Maven');
    commands.add('mvn test');
  }
  if ([...fileSet].some((file) => file.endsWith('.csproj'))) {
    stack.add('.NET');
    commands.add('dotnet test');
  }
  if (fileSet.has('Dockerfile') || fileSet.has('docker-compose.yml') || fileSet.has('compose.yaml')) {
    stack.add('Docker');
  }
  if ([...fileSet].some((file) => file.startsWith('.github/workflows/')) || fileSet.has('bitbucket-pipelines.yml')) {
    stack.add('CI/CD');
  }

  for (const candidate of [
    'src/index.ts',
    'src/index.js',
    'src/main.ts',
    'src/main.js',
    'src/App.tsx',
    'src/App.jsx',
    'app/page.tsx',
    'pages/index.tsx',
    'server.js',
    'main.py',
    'app.py',
    'cmd/main.go',
  ]) {
    if (fileSet.has(candidate)) {
      entryPoints.add(candidate);
    }
  }

  return {
    stack: [...stack],
    packageManagers: [...packageManagers],
    commands: [...commands],
    entryPoints: [...entryPoints],
  };
}

function inferLanguageFromExtensions(files: FileEntry[], stack: Set<string>): void {
  const extensionMap: Record<string, string> = {
    '.ts': 'TypeScript',
    '.tsx': 'TypeScript',
    '.js': 'JavaScript',
    '.jsx': 'JavaScript',
    '.py': 'Python',
    '.go': 'Go',
    '.rs': 'Rust',
    '.java': 'Java',
    '.kt': 'Kotlin',
    '.cs': 'C#',
    '.php': 'PHP',
    '.rb': 'Ruby',
  };

  for (const file of files) {
    const language = extensionMap[path.posix.extname(file.path)];
    if (language) {
      stack.add(language);
    }
  }
}

function detectPackageManager(fileSet: Set<string>): string {
  if (fileSet.has('pnpm-lock.yaml')) return 'pnpm';
  if (fileSet.has('yarn.lock')) return 'yarn';
  if (fileSet.has('bun.lock') || fileSet.has('bun.lockb')) return 'bun';
  return 'npm';
}

function addInstallCommand(manager: string, fileSet: Set<string>, commands: Set<string>): void {
  if (manager === 'npm' && fileSet.has('package-lock.json')) {
    commands.add('npm ci');
    return;
  }
  commands.add(`${manager} install`);
}

function inferNodeStack(deps: Record<string, string>, stack: Set<string>): void {
  const has = (name: string) => Object.prototype.hasOwnProperty.call(deps, name);

  if (has('typescript')) stack.add('TypeScript');
  if (has('react')) stack.add('React');
  if (has('next')) stack.add('Next.js');
  if (has('vue')) stack.add('Vue');
  if (has('nuxt')) stack.add('Nuxt');
  if (has('svelte')) stack.add('Svelte');
  if (has('vite')) stack.add('Vite');
  if (has('express')) stack.add('Express');
  if (has('fastify')) stack.add('Fastify');
  if (has('@nestjs/core')) stack.add('NestJS');
  if (has('electron')) stack.add('Electron');
}

function inferPackageScripts(
  manager: string,
  scripts: Record<string, string> = {},
  commands: Set<string>,
): void {
  for (const scriptName of ['dev', 'start', 'build', 'test', 'lint', 'typecheck']) {
    if (!scripts[scriptName]) {
      continue;
    }

    if (manager === 'npm') {
      commands.add(`npm run ${scriptName}`);
    } else if (manager === 'bun') {
      commands.add(`bun run ${scriptName}`);
    } else {
      commands.add(`${manager} ${scriptName}`);
    }
  }
}

async function readRepositoryFile(rootPath: string, filePath: string): Promise<string> {
  const resolvedRoot = path.resolve(rootPath);
  const resolvedPath = path.resolve(rootPath, filePath);

  if (!resolvedPath.startsWith(`${resolvedRoot}${path.sep}`) && resolvedPath !== resolvedRoot) {
    throw new Error(`Refusing to read outside repository: ${filePath}`);
  }

  return fs.readFile(resolvedPath, 'utf8');
}

function uniqueByPath(files: FileEntry[]): FileEntry[] {
  const seen = new Set<string>();
  const unique: FileEntry[] = [];

  for (const file of files) {
    if (seen.has(file.path)) {
      continue;
    }
    seen.add(file.path);
    unique.push(file);
  }

  return unique;
}

function isProbablyBinary(content: string): boolean {
  return content.includes('\u0000');
}

function truncate(content: string, maxChars: number): string {
  if (content.length <= maxChars) {
    return content;
  }
  return `${content.slice(0, maxChars)}\n\n... truncated ...`;
}

function toPosixPath(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
