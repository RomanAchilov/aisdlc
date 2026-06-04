export type Provider = 'github' | 'bitbucket';

export type RepositoryVisibility = 'public' | 'private' | 'unknown';

export interface ParsedSource {
  provider: Provider;
  owner: string;
  repo?: string;
  original: string;
}

export interface RepositoryInfo {
  provider: Provider;
  owner: string;
  name: string;
  fullName: string;
  description?: string;
  htmlUrl?: string;
  cloneUrl: string;
  defaultBranch?: string;
  language?: string;
  visibility: RepositoryVisibility;
  isFork: boolean;
  updatedAt?: string;
}

export interface AuthTokens {
  githubToken?: string;
  bitbucketToken?: string;
  bitbucketUsername?: string;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface FileEntry {
  path: string;
  size: number;
}

export interface FileSnippet {
  path: string;
  content: string;
}

export interface ProjectAnalysis {
  files: FileEntry[];
  importantFiles: FileEntry[];
  snippets: FileSnippet[];
  readmePath?: string;
  readmeExcerpt?: string;
  stack: string[];
  packageManagers: string[];
  commands: string[];
  entryPoints: string[];
  warnings: string[];
}
