import { parseRepositorySource } from '../source.js';
import type { AuthTokens, FetchLike, ParsedSource, RepositoryInfo } from '../types.js';
import { listBitbucketRepositories } from './bitbucket.js';
import { listGitHubRepositories } from './github.js';

export interface ListRepositoriesOptions extends AuthTokens {
  fetch?: FetchLike;
}

export async function listRepositoriesFromSource(
  source: string,
  options: ListRepositoriesOptions = {},
): Promise<RepositoryInfo[]> {
  return listRepositories(parseRepositorySource(source), options);
}

export async function listRepositories(
  source: ParsedSource,
  options: ListRepositoriesOptions = {},
): Promise<RepositoryInfo[]> {
  if (source.provider === 'github') {
    return listGitHubRepositories(source, {
      token: options.githubToken,
      fetch: options.fetch,
    });
  }

  return listBitbucketRepositories(source, {
    token: options.bitbucketToken,
    fetch: options.fetch,
  });
}
