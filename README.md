# aisdlc-context

`aisdlc-context` is an interactive `npx` CLI that creates deterministic, AI-ready project context files from selected GitHub or Bitbucket repositories.

```bash
npx aisdlc-context "https://github.com/RomanAchilov?tab=repositories"
npx aisdlc-context "https://bitbucket.org/{workspace}"
```

The command lists repositories, lets you select the ones you need, shallow-clones each selected repository into a temporary directory, analyzes the checked-out files locally, and writes one markdown file per repository into the directory where the command was invoked:

```text
{repoName}-project-context.md
```

## Supported Sources

```bash
npx aisdlc-context "https://github.com/{owner}?tab=repositories"
npx aisdlc-context "https://github.com/{owner}/{repo}"
npx aisdlc-context "https://bitbucket.org/{workspace}"
npx aisdlc-context "https://bitbucket.org/{workspace}/{repo_slug}"
```

The first version supports GitHub and Bitbucket Cloud. GitLab and self-hosted Bitbucket Server are intentionally out of scope.

## Authentication

Public repositories work without tokens. Private repositories are available when the token has read access:

```bash
$env:GITHUB_TOKEN = "github-token"
$env:BITBUCKET_TOKEN = "bitbucket-token"
```

For Bitbucket clone authentication, the CLI uses `BITBUCKET_USERNAME` when it is set; otherwise it uses `x-token-auth` as the HTTPS username.

## Options

```text
Usage: aisdlc-context [options] <source>

Options:
  --all                       Select every listed repository without prompting.
  --limit <number>            Limit repository list before selection.
  -o, --output <dir>          Directory for generated files. Defaults to the current directory.
  --overwrite                 Replace existing context files without asking.
  --include-forks             Include forked repositories when the provider exposes fork metadata.
  --github-token <token>      GitHub token. Defaults to GITHUB_TOKEN.
  --bitbucket-token <token>   Bitbucket token. Defaults to BITBUCKET_TOKEN.
  -h, --help                  Show help.
```

If `{repoName}-project-context.md` already exists, the interactive flow asks whether to overwrite, skip, or rename the output file.

## Context File Content

Each generated file includes:

- repository metadata
- detected stack, package managers, frameworks, and runtime hints
- important files and common commands
- concise directory overview
- README excerpt with length limits
- an AI agent handoff section

The CLI does not call an AI provider. The output is generated from static local analysis of the shallow clone.

## Local Development

```bash
npm install
npm run build
npm test
node dist/cli.js "https://github.com/RomanAchilov?tab=repositories"
```
