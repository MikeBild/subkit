# SubKit end-user journeys

Each journey is one user goal on a shipped surface, with acceptance criteria and an independent readback.
The runner in `qa/runner` executes the automated ones every night against `main` and for every release.
A failure becomes an issue labelled `found-by-qa` with the evidence attached.

| Surface | Journeys | Automated | Spec only |
|---|---:|---:|---:|
| [Desktop](desktop/README.md) | 87 | 82 | 5 |
| [CLI](cli/README.md) | 187 | 72 | 115 |
| [Web Clipper](clipper/README.md) | 26 | 26 | 0 |
| [MCP](mcp/README.md) | 180 | 100 | 80 |
| [Engine HTTP API](http/README.md) | 512 | 163 | 349 |
| [Cockpit](cockpit/README.md) | 662 | 291 | 371 |
| [Messaging channels](channels/README.md) | 2 | 0 | 2 |
