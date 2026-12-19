# SubKit end-user journeys

Each journey is one user goal on a shipped surface, with acceptance criteria and an independent readback.
The runner in `qa/runner` executes the automated ones every night against `main` and for every release.
A failure becomes an issue labelled `found-by-qa` with the evidence attached.

| Surface | Journeys | Automated | Spec only |
|---|---:|---:|---:|
| [Desktop](desktop/README.md) | 101 | 84 | 17 |
| [CLI](cli/README.md) | 189 | 100 | 89 |
| [Web Clipper](clipper/README.md) | 26 | 26 | 0 |
| [MCP](mcp/README.md) | 184 | 134 | 50 |
| [Engine HTTP API](http/README.md) | 521 | 211 | 310 |
| [Cockpit](cockpit/README.md) | 680 | 309 | 371 |
| [Messaging channels](channels/README.md) | 2 | 0 | 2 |
