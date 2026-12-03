# SubKit end-user journeys

Each journey is one user goal on a shipped surface, with acceptance criteria and an independent readback.
The runner in `qa/runner` executes the automated ones every night against `main` and for every release.
A failure becomes an issue labelled `found-by-qa` with the evidence attached.

| Surface | Journeys | Automated | Spec only |
|---|---:|---:|---:|
| [Desktop](desktop/README.md) | 84 | 82 | 2 |
| [CLI](cli/README.md) | 187 | 72 | 115 |
| [Web Clipper](clipper/README.md) | 26 | 26 | 0 |
| [MCP](mcp/README.md) | 180 | 100 | 80 |
| [Engine HTTP API](http/README.md) | 511 | 163 | 348 |
| [Cockpit](cockpit/README.md) | 638 | 286 | 352 |
