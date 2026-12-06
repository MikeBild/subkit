# Rules for factory work in SubKit

- Fix the defect the issue describes. Keep every other behaviour as it is.
- Never remove an existing guard (cap, retry, validation, idempotency, authorization) unless the issue asks for it.
- A fix must keep or add a product test under `apps/`, `packages/` or `tests/`. A journey under `qa/` reproduces the defect, it is not the fix's test.
- Never edit a journey, its criteria or its harness to make a product failure pass. Product code changes go to `apps/`, `packages/` and `scripts/`.
- Issues labelled `found-by-qa` name their journey and acceptance criteria. Read the journey in `qa/journeys/<surface>/<journey>.md` before you change code; `bun qa/runner/cli.ts run --target main --only <journey>` reproduces it.
- Work that automates journeys changes `qa/` only. Register each journey in `qa/journeys/catalog.json`, regenerate the specs with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green. A journey that exposes a product defect stays as `known-failing` with the defect in `reason`.
- Write journeys, specs and acceptance criteria in English. When you touch a German journey, translate it and lower its budget in `apps/engine/scripts/audit/allowlists/german-text.txt`.
- Factory jobs have no Docker. Run database-backed tests against the job's own PostgreSQL in `DATABASE_URL` through `bun run test <layer>` or with `LLM_PROVIDER=mock SKIP_DOCKER=1 TZ=UTC` set for a direct `bun test`. Multi-user (server) journeys use the job's S3-compatible object store through `QA_EXTERNAL_OBJECT_STORAGE_*`. Journeys that need Docker report `blocked` here and run on the Docker runner.
