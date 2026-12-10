# SubKit end-user journeys

Each journey is one user goal on a shipped surface, with acceptance criteria and an independent readback.
The runner in `qa/runner` executes the automated ones every night against `main` and for every release.
A failure becomes an issue labelled `found-by-qa` with the evidence attached.

| Surface | Journeys | Automated | Spec only |
|---|---:|---:|---:|
| [Desktop](desktop/README.md) | 87 | 80 | 7 |
| [CLI](cli/README.md) | 187 | 78 | 109 |
| [Web Clipper](clipper/README.md) | 26 | 26 | 0 |
| [MCP](mcp/README.md) | 182 | 101 | 81 |
| [Engine HTTP API](http/README.md) | 513 | 163 | 350 |
| [Cockpit](cockpit/README.md) | 677 | 294 | 383 |
| [Messaging channels](channels/README.md) | 2 | 0 | 2 |
