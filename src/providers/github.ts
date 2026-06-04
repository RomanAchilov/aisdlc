import type { FetchLike, ParsedSource, RepositoryInfo } from '../types.js';

const GITHUB_API = 'https://api.github.com';

interface GitHubListOptions {
  token?: string;
  fetch?: FetchLike;
}

interface GitHubUser {
  type?: string;
}

interface GitHubRepository {
  name: string;
  full_name: string;
  description?: string | null;
  html_url?: string;
  clone_url: string;
  default_branch?: string;
  language?: string | null;
  private?: boolean;
  visibility?: string;
  fork?: boolean;
  updated_at?: string;
}

export async function listGitHubRepositories(
  source: ParsedSource,
  options: GitHubListOptions = {},
): Promise<RepositoryInfo[]> {
  if (source.repo) {
    const repository = await githubJson<GitHubRepository>(
      `/repos/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.repo)}`,
      options,
    );
    return [toRepositoryInfo(repository)];
  }

  const account = await githubJson<GitHubUser>(`/users/${encodeURIComponent(source.owner)}`, options);
  const endpoint = account.type === 'Organization'
    ? `/orgs/${encodeURIComponent(source.owner)}/repos?per_page=100&sort=updated&type=all`
    : `/users/${encodeURIComponent(source.owner)}/repos?per_page=100&sort=updated&type=owner`;

  const repositories = await listPaginated<GitHubRepository>(endpoint, options);
  return repositories.map(toRepositoryInfo);
}

function toRepositoryInfo(repository: GitHubRepository): RepositoryInfo {
  const [owner] = repository.full_name.split('/');

  return {
    provider: 'github',
    owner,
    name: repository.name,
    fullName: repository.full_name,
    description: repository.description ?? undefined,
    htmlUrl: repository.html_url,
    cloneUrl: repository.clone_url,
    defaultBranch: repository.default_branch,
    language: repository.language ?? undefined,
    visibility: repository.private ? 'private' : normalizeVisibility(repository.visibility),
    isFork: Boolean(repository.fork),
    updatedAt: repository.updated_at,
  };
}

async function listPaginated<T>(
  endpoint: string,
  options: GitHubListOptions,
): Promise<T[]> {
  const items: T[] = [];
  let page = 1;

  while (true) {
    const separator = endpoint.includes('?') ? '&' : '?';
    const pageItems = await githubJson<T[]>(`${endpoint}${separator}page=${page}`, options);

    if (!Array.isArray(pageItems)) {
      throw new Error(`Expected GitHub list response for ${endpoint}`);
    }

    items.push(...pageItems);

    if (pageItems.length < 100) {
      return items;
    }

    page += 1;
  }
}

async function githubJson<T>(
  endpoint: string,
  options: GitHubListOptions,
): Promise<T> {
  const fetchImpl = options.fetch ?? fetch;
  const response = await fetchImpl(`${GITHUB_API}${endpoint}`, {
    headers: githubHeaders(options.token),
  });

  if (!response.ok) {
    const detail = await safeResponseText(response);
    throw new Error(`GitHub API request failed (${response.status}) for ${endpoint}${detail}`);
  }

  return response.json() as Promise<T>;
}

function githubHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'aisdlc-context',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}

function normalizeVisibility(value?: string): 'public' | 'private' | 'unknown' {
  if (value === 'public' || value === 'private') {
    return value;
  }
  return 'public';
}

async function safeResponseText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text ? `: ${text}` : '';
  } catch {
    return '';
  }
}
