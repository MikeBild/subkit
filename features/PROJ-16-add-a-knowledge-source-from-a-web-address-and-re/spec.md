# PROJ-16: Add a knowledge source from a web address and read it again with the CLI

## Summary

The HTTP API and the Cockpit can create a knowledge source from a web address and read that address again later. The CLI only accepts files. This feature adds both actions to the CLI, so that a script can refresh the documentation after a release.

## User stories

- As a person who maintains knowledge sources I want to add a web address with the CLI, so that I can script the setup.
- As a maintainer of documentation I want to read a source again with one command, so that SubKit answers from the current text.

## Acceptance criteria

- AC-1: `subkit knowledge-sources create --url <address>` creates the same source as `POST /v1/knowledge-sources/url` and prints it.
- AC-2: `subkit knowledge-sources refresh <id>` reads the address again and prints the updated source.
- AC-3: `refresh` on a source that came from a file exits with a non-zero code and shows the engine's message.
- AC-4: `create` with both `--file` and `--url`, or with neither, is refused with a clear message before any request is sent.
- AC-5: With `--json` both commands write only JSON to standard output.
- AC-6: An address the engine refuses, a missing permission and an unknown ID exit with a non-zero code and show the engine's message.
- AC-7: `subkit knowledge-sources create --help` and `subkit knowledge-sources refresh --help` show the `--url` option and the `refresh` command, and the CLI reference shows one example for each command.

## Edge cases

- `create --file` behaves exactly as before.
- When the address did not change since the last read, `refresh` succeeds and prints the current source.

## Out of scope

- Scheduled refreshes.
- Creating a source over MCP. That goes through the review in the Inbox on purpose.

## Decisions

- The CLI checks only which option is given. The engine keeps deciding which addresses are allowed.

## Open questions

- None.
