<p align="center">
  <a href="https://github.com/Lightheart-Technology"><img src="doc/images/logos/lightheart.svg" width="92" alt="Lightheart Technology"></a>
</p>
<h1 align="center">WordClaw</h1>
<p align="center"><strong>AI agents draft content. Editors decide what goes live.</strong></p>
<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="doc/concepts/features.md">Features</a> ·
  <a href="doc/reference/api-reference.md">API reference</a> ·
  <a href="https://github.com/Lightheart-Technology/wordclaw/releases">Releases</a>
</p>

[![Node.js CI](https://github.com/Lightheart-Technology/wordclaw/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/Lightheart-Technology/wordclaw/actions/workflows/test.yml)
[![Coverage CI](https://img.shields.io/github/actions/workflow/status/Lightheart-Technology/wordclaw/test.yml?branch=main&label=coverage%20ci)](https://github.com/Lightheart-Technology/wordclaw/actions/workflows/test.yml)

**WordClaw** is a content platform from [Lightheart Technology](https://github.com/Lightheart-Technology). It gives AI agents a structured way to work with content through REST and MCP. Editors can review drafts, compare revisions and approve changes in the supervisor interface.

For example, a customer submits a project brief. An agent drafts a proposal using the fields your team defined. An editor checks the proposal and requests a revision. The customer can still read the last approved version while the team works on the next one.

For active product direction, see the [roadmap](doc/reference/roadmap.md) and [RFC index](doc/rfc/index.md).

## What It Includes

- [Content reliability](doc/guides/content-reliability.md) covers version checks, submission retries, worker recovery and the database upgrade.
- [Studio](doc/guides/studio.md) for versioned brand profiles, prompts, presets, usage limits, document synchronization and temporary sharing.

- Structured content with JSON Schema validation, globals, localization, versioning, rollback, and published-vs-working-copy reads.
- Governance primitives such as workflows, dry-run mutation paths, audit logs, idempotency, and tenant isolation.
- Schema-aware assets, reusable forms, background jobs, preview tokens, and reverse-reference inspection.
- REST-first and MCP-first agent surfaces, plus a supervisor UI for oversight.
- Optional semantic search via pgvector and embeddings when `OPENAI_API_KEY` is configured.

For the fuller capability breakdown, see [Features](doc/concepts/features.md).

## Quick Start

```bash
git clone https://github.com/Lightheart-Technology/wordclaw.git
cd wordclaw
npm install
cp .env.example .env
docker compose up -d
npm run db:migrate
npm run dev:all
```

That gives you:

- API: `http://localhost:4000/api`
- Swagger/OpenAPI docs: `http://localhost:4000/documentation`
- MCP endpoint: `http://localhost:4000/mcp`
- Supervisor UI (dev): `http://localhost:5173/ui/`

Verify the runtime:

```bash
curl http://localhost:4000/health
curl http://localhost:4000/api/deployment-status
npx tsx src/cli/index.ts capabilities status
```

If `deployment-status` reports `domainCount: 0`, bootstrap the first domain before creating content types or content items. Prefer the dedicated CLI path locally:

```bash
npx tsx src/cli/index.ts domains create \
  --name "Local Development" \
  --hostname local.development
```

Equivalent bootstrap paths are MCP `create_domain` and REST `POST /api/domains`. `AUTH_REQUIRED=false` only opens public discovery; write-capable routes still need a credential unless `ALLOW_INSECURE_LOCAL_ADMIN=true` is active in a non-production environment.

The step-by-step version lives in [Getting Started](doc/tutorials/getting-started.md).

## First Commands

```bash
npx tsx src/cli/index.ts capabilities status
npx tsx src/cli/index.ts mcp call guide_task --json '{"taskId":"discover-deployment"}'
npx tsx src/cli/index.ts domains list
npx tsx src/cli/index.ts mcp inspect --mcp-transport http --api-key writer
npx tsx src/cli/index.ts workspace guide
npx tsx src/cli/index.ts content guide
npx tsx src/cli/index.ts content guide --content-type-id 1
```

Use `content guide` without `--content-type-id` when you need to bootstrap a new schema first. It now returns starter guidance for agent memory, task-log, and checkpoint-style content models.

Live verification helpers now live under `scripts/verification/` and are exposed as `npm run verify:*` commands.

## Documentation

### Start Here

- [Getting Started](doc/tutorials/getting-started.md)
- [Runtime Configuration](doc/reference/runtime-configuration.md)
- [Docker Deployment](doc/guides/docker-deployment.md)

### Agent and Operator Surfaces

- [CLI Guide](doc/guides/cli-guide.md)
- [Claude/OpenClaw Memory + RAG](doc/guides/claude-openclaw-memory-rag.md)
- [MCP Integration](doc/guides/mcp-integration.md)
- [API Reference](doc/reference/api-reference.md)
- [LangGraph MCP Starter](doc/guides/langgraph-mcp-starter.md)

### Product and Architecture

- [Features](doc/concepts/features.md)
- [Roadmap](doc/reference/roadmap.md)
- [Architecture](doc/reference/architecture.md)
- [Data Model](doc/reference/data-model.md)
- [Native Vector RAG Guide](doc/guides/native-vector-rag.md)

### Examples and History

- [Demos](doc/guides/demos.md)
- [RFC Index](doc/rfc/index.md)

## Contributing

1. Fork the repository.
2. For major features or architecture changes, start with an RFC in `doc/rfc/`.
3. Create a feature branch.
4. Commit your changes.
5. Open a pull request.

## Releases

A push to `main` compares conventional commits with the last stable version tag.
A feature increments the minor version. A fix, performance improvement or revert
increments the patch version. A breaking change footer or `!` increments the major
version. Documentation, tests and CI changes alone do not start a release.

1. Open the **Release** workflow summary for the latest push. Its link opens a PR
   from `release/v<version>-<commit>` with the package version, lockfile and changelog.
   Keep the generated `chore(release)` title. A maintainer opens the PR so the
   workflow only needs permission to write repository contents.
2. Require the GitHub Actions checks `test` and `integration-test` on `main`. Keep the
   release branch up to date. If new releasable changes land, use the newer release
   branch and close the superseded PR. CI rejects stale versions and incomplete notes.
3. Merge the green version PR. The workflow creates the GitHub release and tag
   on that exact commit. No npm package is published. A rerun on an already tagged
   commit leaves the version unchanged.

For local verification use a clone with full history and tags. Run
`node --test scripts/ci/release.test.mjs` and `node scripts/ci/release.mjs check`.
Both commands leave the working tree unchanged.

## License

Copyright © 2026 Lightheart Holding BV. Licensed under the [MIT License](LICENSE).
