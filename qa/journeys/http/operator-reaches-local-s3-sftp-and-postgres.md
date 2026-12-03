# operator-reaches-local-s3-sftp-and-postgres

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect an S3-compatible bucket, an SFTP folder and a PostgreSQL database that run on the same computer and check each connection.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** POST /v1/connectors driver s3 (base_url http://[::1]:<port>, config.bucket, force_path_style, aws_sigv4 credential), driver sftp (base_url sftp://127.0.0.2:<port>/qa/<marker>, config.host_key_sha256, basic credential), driver postgres (auth_type none, dsn postgres://<user>@localhost:<port>/<database>); POST /v1/connectors/{id}/test for each. The services log what they receive.  
**Read back through:** Engine HTTP API with the operator's API key; synthetic loopback S3, SFTP and PostgreSQL services on the same host  
**Status:** automated · suite `launcher-operator-reaches-local-s3-sftp-and-postgres`

**Then (acceptance criteria):**

1. Every connector type can use one: HTTP, GraphQL, S3, SFTP, PostgreSQL and MCP." Local hosts: "localhost", "every other address that starts with 127.", "[::1]". Default "connectors.local_servers | allow".

Harness: [`qa/exploratory/operator-reaches-local-s3-sftp-and-postgres/journey.mjs`](../../../qa/exploratory/operator-reaches-local-s3-sftp-and-postgres/journey.mjs)
