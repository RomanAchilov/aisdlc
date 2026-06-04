import type { FetchLike, ParsedSource, RepositoryInfo } from '../types.js';

const BITBUCKET_API = 'https://api.bitbucket.org/2.0';

interface BitbucketListOptions {
  token?: string;
  fetch?: FetchLike;
}

interface BitbucketRepository {
  slug?: string;
  name?: string;
  full_name?: string;
  description?: string;
  links?: {
    html?: { href?: string };
    clone?: Array<{ href?: string; name?: string }>;
  };
  mainbranch?: { name?: string };
  language?: string;
  is_private?: boolean;
  updated_on?: string;
  parent?: unknown;
}

interface BitbucketPage<T> {
  values: T[];
  next?: string;
}

export async function listBitbucketRepositories(
  source: ParsedSource,
  options: BitbucketListOptions = {},
): Promise<RepositoryInfo[]> {
  if (source.repo) {
    const repository = await bitbucketJson<BitbucketRepository>(
      `/repositories/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.repo)}`,
      options,
    );
    return [toRepositoryInfo(repository, source.owner)];
  }

  const repositories = await listPaginated<BitbucketRepository>(
    `/repositories/${encodeURIComponent(source.owner)}?pagelen=100&sort=-updated_on`,
    options,
  );
  return repositories.map((repository) => toRepositoryInfo(repository, source.owner));
}

function toRepositoryInfo(repository: BitbucketRepository, fallbackOwner: string): RepositoryInfo {
  const fullName = repository.full_name
    ?? `${fallbackOwner}/${repository.slug ?? repository.name ?? 'repository'}`;
  const [owner] = fullName.split('/');
  const name = repository.slug ?? repository.name ?? fullName.split('/').at(-1) ?? 'repository';

  return {
    provider: 'bitbucket',
    owner,
    name,
    fullName,
    description: repository.description || undefined,
    htmlUrl: repository.links?.html?.href,
    cloneUrl: pickHttpsCloneUrl(repository) ?? `https://bitbucket.org/${fullName}.git`,
    defaultBranch: repository.mainbranch?.name,
    language: repository.language || undefined,
    visibility: repository.is_private ? 'private' : 'public',
    isFork: Boolean(repository.parent),
    updatedAt: repository.updated_on,
  };
}

async function listPaginated<T>(
  endpoint: string,
  options: BitbucketListOptions,
): Promise<T[]> {
  const items: T[] = [];
  let next: string | undefined = endpoint;

  while (next) {
    const page: BitbucketPage<T> = await bitbucketJson<BitbucketPage<T>>(next, options);
    if (!Array.isArray(page.values)) {
      throw new Error(`Expected Bitbucket list response for ${endpoint}`);
    }

    items.push(...page.values);
    next = page.next;
  }

  return items;
}

async function bitbucketJson<T>(
  endpointOrUrl: string,
  options: BitbucketListOptions,
): Promise<T> {
  const fetchImpl = options.fetch ?? fetch;
  const url = endpointOrUrl.startsWith('http')
    ? endpointOrUrl
    : `${BITBUCKET_API}${endpointOrUrl}`;
  const response = await fetchImpl(url, {
    headers: bitbucketHeaders(options.token),
  });

  if (!response.ok) {
    const detail = await safeResponseText(response);
    throw new Error(`Bitbucket API request failed (${response.status}) for ${endpointOrUrl}${detail}`);
  }

  return response.json() as Promise<T>;
}

function bitbucketHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'aisdlc-context',
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}

function pickHttpsCloneUrl(repository: BitbucketRepository): string | undefined {
  return repository.links?.clone?.find((link) => link.name === 'https')?.href
    ?? repository.links?.clone?.find((link) => link.href?.startsWith('https://'))?.href;
}

async function safeResponseText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text ? `: ${text}` : '';
  } catch {
    return '';
  }
}
