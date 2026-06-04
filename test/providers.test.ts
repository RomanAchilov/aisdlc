import { describe, expect, it } from 'vitest';
import { parseRepositorySource } from '../src/source.js';
import { listBitbucketRepositories } from '../src/providers/bitbucket.js';
import { listGitHubRepositories } from '../src/providers/github.js';
import type { FetchLike } from '../src/types.js';

describe('provider API normalization', () => {
  it('normalizes GitHub repository lists', async () => {
    const seenHeaders: HeadersInit[] = [];
    const fetchMock: FetchLike = async (input, init) => {
      seenHeaders.push(init?.headers ?? {});
      const url = String(input);
      if (url.endsWith('/users/RomanAchilov')) {
        return jsonResponse({ type: 'User' });
      }
      if (url.includes('/users/RomanAchilov/repos')) {
        return jsonResponse([
          {
            name: 'demo',
            full_name: 'RomanAchilov/demo',
            description: 'Demo repo',
            html_url: 'https://github.com/RomanAchilov/demo',
            clone_url: 'https://github.com/RomanAchilov/demo.git',
            default_branch: 'main',
            language: 'TypeScript',
            private: false,
            visibility: 'public',
            fork: false,
            updated_at: '2026-01-01T00:00:00Z',
          },
        ]);
      }
      return jsonResponse({ message: 'not found' }, 404);
    };

    const repositories = await listGitHubRepositories(
      parseRepositorySource('https://github.com/RomanAchilov?tab=repositories'),
      { token: 'github-token', fetch: fetchMock },
    );

    expect(repositories).toEqual([
      {
        provider: 'github',
        owner: 'RomanAchilov',
        name: 'demo',
        fullName: 'RomanAchilov/demo',
        description: 'Demo repo',
        htmlUrl: 'https://github.com/RomanAchilov/demo',
        cloneUrl: 'https://github.com/RomanAchilov/demo.git',
        defaultBranch: 'main',
        language: 'TypeScript',
        visibility: 'public',
        isFork: false,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
    expect(JSON.stringify(seenHeaders)).toContain('Bearer github-token');
  });

  it('normalizes Bitbucket workspace repository lists', async () => {
    const fetchMock: FetchLike = async (input, init) => {
      expect(JSON.stringify(init?.headers)).toContain('Bearer bitbucket-token');
      const url = String(input);
      if (url.includes('/repositories/team?')) {
        return jsonResponse({
          values: [
            {
              slug: 'demo',
              name: 'Demo',
              full_name: 'team/demo',
              description: 'Demo repo',
              links: {
                html: { href: 'https://bitbucket.org/team/demo' },
                clone: [
                  { name: 'ssh', href: 'git@bitbucket.org:team/demo.git' },
                  { name: 'https', href: 'https://bitbucket.org/team/demo.git' },
                ],
              },
              mainbranch: { name: 'main' },
              language: 'TypeScript',
              is_private: true,
              updated_on: '2026-01-01T00:00:00+00:00',
            },
          ],
        });
      }
      return jsonResponse({ error: 'not found' }, 404);
    };

    const repositories = await listBitbucketRepositories(
      parseRepositorySource('https://bitbucket.org/team'),
      { token: 'bitbucket-token', fetch: fetchMock },
    );

    expect(repositories).toEqual([
      {
        provider: 'bitbucket',
        owner: 'team',
        name: 'demo',
        fullName: 'team/demo',
        description: 'Demo repo',
        htmlUrl: 'https://bitbucket.org/team/demo',
        cloneUrl: 'https://bitbucket.org/team/demo.git',
        defaultBranch: 'main',
        language: 'TypeScript',
        visibility: 'private',
        isFork: false,
        updatedAt: '2026-01-01T00:00:00+00:00',
      },
    ]);
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}
