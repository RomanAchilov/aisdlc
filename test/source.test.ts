import { describe, expect, it } from 'vitest';
import { isSupportedRepositorySource, parseRepositorySource } from '../src/source.js';

describe('parseRepositorySource', () => {
  it('parses GitHub owner URLs', () => {
    expect(parseRepositorySource('https://github.com/RomanAchilov?tab=repositories')).toEqual({
      provider: 'github',
      owner: 'RomanAchilov',
      repo: undefined,
      original: 'https://github.com/RomanAchilov?tab=repositories',
    });
  });

  it('parses GitHub repository URLs', () => {
    expect(parseRepositorySource('https://github.com/RomanAchilov/demo.git')).toMatchObject({
      provider: 'github',
      owner: 'RomanAchilov',
      repo: 'demo',
    });
  });

  it('parses GitHub organization repository listing URLs', () => {
    expect(parseRepositorySource('https://github.com/orgs/acme/repositories')).toMatchObject({
      provider: 'github',
      owner: 'acme',
      repo: undefined,
    });
  });

  it('parses Bitbucket workspace URLs', () => {
    expect(parseRepositorySource('https://bitbucket.org/team')).toEqual({
      provider: 'bitbucket',
      owner: 'team',
      repo: undefined,
      original: 'https://bitbucket.org/team',
    });
  });

  it('parses Bitbucket repository URLs', () => {
    expect(parseRepositorySource('https://bitbucket.org/team/app/src/main/')).toMatchObject({
      provider: 'bitbucket',
      owner: 'team',
      repo: 'app',
    });
  });

  it('rejects unsupported sources', () => {
    expect(isSupportedRepositorySource('C:\\work\\repos')).toBe(false);
    expect(() => parseRepositorySource('https://gitlab.com/acme/app')).toThrow(/Unsupported repository host/);
  });
});
