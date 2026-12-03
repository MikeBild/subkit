# DynamoDB Local shipping journeys

Replay in managed Linux with Docker, Chromium, Playwright and curl built
with SigV4 support, and Java 21:

```sh
bash qa/exploratory/cockpit-file-history/run.sh /path/to/empty-output dynamodb
```

The native runner verifies the Engine and CLI against the signed release
manifest and pins the native DynamoDB Local 2.6.1 JAR by its source image digest. The connector is
bound to an owned loopback recorder that forwards requests to the real
in-memory DynamoDB Local API. It records the AWS operation, whether a
SigV4 header arrived, the typed request, and the native response. It keeps
no signing headers. Independent curl reads bypass this recorder and the
Engine. The local service does not establish behavior against hosted AWS
or validate real IAM policies.

A reviewer provisions the named connector and approves a finite workflow
authority through a Cockpit session. A separate member approves the unmodified
stock recipe via Cockpit Run once and reopens the persisted step in Cockpit.
Configured measurements use finite authority, name the owned connector ID, and add
explicit request bounds and can omit the optional continuation field
when the caller has no key. The cohort uses the default DynamoDB Query
sort order and tests no unsupported index or sort-direction option.
