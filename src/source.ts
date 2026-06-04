import type { ParsedSource, Provider } from './types.js';

const SUPPORTED_HOSTS: Record<string, Provider> = {
  'github.com': 'github',
  'www.github.com': 'github',
  'bitbucket.org': 'bitbucket',
  'www.bitbucket.org': 'bitbucket',
};

const RESERVED_GITHUB_SEGMENTS = new Set([
  'repositories',
  'projects',
  'packages',
  'people',
  'teams',
]);

export function parseRepositorySource(source: string): ParsedSource {
  let url: URL;

  try {
    url = new URL(source);
  } catch {
    throw new Error(`Unsupported repository source: ${source}. Use a GitHub or Bitbucket Cloud URL.`);
  }

  const provider = SUPPORTED_HOSTS[url.hostname.toLowerCase()];
  if (!provider) {
    throw new Error(`Unsupported repository host: ${url.hostname}. Only github.com and bitbucket.org are supported.`);
  }

  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => stripGitSuffix(decodeURIComponent(segment)));

  if (provider === 'github') {
    return parseGitHubUrl(source, segments);
  }

  return parseBitbucketUrl(source, segments);
}

export function isSupportedRepositorySource(source: string): boolean {
  try {
    parseRepositorySource(source);
    return true;
  } catch {
    return false;
  }
}

function parseGitHubUrl(original: string, segments: string[]): ParsedSource {
  const owner = segments[0] === 'orgs' ? segments[1] : segments[0];
  const repoCandidate = segments[0] === 'orgs' ? segments[2] : segments[1];
  const repo = repoCandidate && !RESERVED_GITHUB_SEGMENTS.has(repoCandidate)
    ? repoCandidate
    : undefined;

  if (!owner) {
    throw new Error(`Cannot parse GitHub owner from source: ${original}`);
  }

  return {
    provider: 'github',
    owner,
    repo,
    original,
  };
}

function parseBitbucketUrl(original: string, segments: string[]): ParsedSource {
  const [owner, repoCandidate] = segments;
  const repo = repoCandidate && repoCandidate !== 'workspace'
    ? repoCandidate
    : undefined;

  if (!owner) {
    throw new Error(`Cannot parse Bitbucket workspace from source: ${original}`);
  }

  return {
    provider: 'bitbucket',
    owner,
    repo,
    original,
  };
}

function stripGitSuffix(value: string): string {
  return value.endsWith('.git') ? value.slice(0, -4) : value;
}
