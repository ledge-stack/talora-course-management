# Contributing to Talora

Thank you for contributing to Talora. Please follow these guidelines:

Before making changes, read [`AGENTS.md`](AGENTS.md), [`PRODUCT.md`](PRODUCT.md), and (for interface changes) [`DESIGN.md`](DESIGN.md) and [`docs/NOCTURNE_DESIGN_SYSTEM.md`](docs/NOCTURNE_DESIGN_SYSTEM.md). Product requirements and privacy boundaries in those files are part of the implementation contract.

## Monorepo Workflow

The project uses npm workspaces structured into `apps/` and `packages/`:

- `apps/web`: Next.js web application & API adapters
- `apps/mobile`: Flutter mobile application
- `apps/worker`: Background worker engine
- `packages/*`: Shared domain, database, contracts, auth, and observability packages

## Branching & Pull Requests

1. Create a feature branch from the repository's current default branch (`master` at the time of writing; check GitHub before branching).
2. Ensure changes match the product record, system architecture, PRD, and current authorization/privacy policy.
3. For any web or mobile UI/UX change, use the pinned Impeccable skill (`.agents/skills/impeccable/SKILL.md`), preserve the approved product rules, keep its hook enabled, and report visual checks that could not be run.
4. Run relevant checks before opening a PR:
   ```bash
   npm test
   npm run lint
   npm run format
   ```
5. Open a pull request targeting the repository's configured default branch. Include a user-impact summary, security/privacy notes, migration/API-contract changes, tests run, and any remaining limitations.
