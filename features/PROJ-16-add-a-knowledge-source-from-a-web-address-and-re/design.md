# PROJ-16 design: add a knowledge source from a web address and read it again with the CLI

## Components

Reused
- Engine operations `knowledge.create_from_url` and `knowledge.refresh` (`apps/engine/src/api/operations/knowledge-sources.ts`), unchanged.
- `withCommandErrors` prints the engine's message (JSON on standard output with `--json`, text on standard error without) and the CLI entry sets the exit code.

Changed
- `apps/subkit/src/engine-client/knowledge.ts`: `createKnowledgeSourceFromUrl(body)` and `refreshKnowledgeSource(id)`.
- `apps/subkit/src/commands/knowledge-sources.ts`: `create` takes `--file` or `--url`; new command `refresh <id>`.
- `apps/engine/src/llm/manifests/cli-manifest.json`: `--url`, so the output guard does not call it an invented flag.
- CLI reference (`knowledge/seeds/subkit-cli.md`), the knowledge guide seed, the manual (de, en) and the generated llms files.

## Types and functions (pure core)

```ts
type SourceOrigin = { kind: "file"; path: string } | { kind: "url"; url: string };
sourceOrigin(args: { file?: string; url?: string }): SourceOrigin // throws on both or neither
```

## Edges

- HTTP through the typed engine client. Tests start the real CLI as a process against a real engine on the job's PostgreSQL; the web page is a local HTTP server.

## Inputs and triggers

- `--url` reaches `POST /v1/knowledge-sources/url` as the body `{ url, name?, description?, category?, tags?, scope?, workflow_id? }` (`CreateKnowledgeSourceFromUrlBody`).
- `refresh` reaches `POST /v1/knowledge-sources/{id}/refresh`; the engine reads the stored `source_uri` (`apps/engine/src/knowledge/url-source.ts`).

## Test plan

All in `apps/engine/src/http/tests/knowledge-sources-url-cli.integration.test.ts`, one test per criterion, named after it, plus the unchanged address and `create --file`. The flag in the manifest is covered by `output-guard/tests/cli.test.ts`.

## Decisions

- Without `--name` the CLI sends no name, so the engine derives it from the address as it does for HTTP.
- Both commands always print the source as JSON, like `get` and `patch`; `--json` also turns errors into JSON.
- The profile is read before the options are compared, as before, so errors about the profile keep their form; no request is sent for a refused combination.
- Rejected: checking the address in the CLI. The engine decides which addresses are allowed.
