# QA-13 design

Scope stays under qa/ per the repository rule (including this design).

Reuse the signed CLI receiver trials in upload-owner-recovery.py and
streamed-file-delivery.py through a receipt adapter and verified release launcher.
Use a separate Compose suite for concurrent replacements, with the established
installed-cockpit-positive launcher and separate synthetic HTTP reader identity.
No product code or criteria change.

Inputs: runner/core/plan.ts selectedCases selects automated catalog cases;
runner/README.md supplies QA_RELEASE, QA_RUNTIME and isolated project ports.
release.sh verifies the runner-selected assets, including main's signed build.
Historical v12.1.6 is not a target restriction (binding check decision).

Core: concurrentCase({cli, versions, read}, row) collects overlapping CLI results
and independent version bytes before asserting all three versions and current.
Receiver adapter maps trials to passed/failed, reserving blocked for environmental
exceptions; saves original observations with per-case receipts and teardown.

Tests: AC-1 rejects lost versions, duplicate bytes, wrong current and failed CLI
writes; AC-2/3 exercise real receiver trials with a controlled subprocess client;
AC-4 selects each real catalog entry, tests missing Docker exit 77, and runs each
--target main command. Full factory checks run on the committed result.
Compose behavior remains blocked without Docker; the receiver cases run locally.
## Acceptance rework

- Authorize downloads through the existing workspace approval helper before the
  concurrent case; retain the separate read-only identity and every byte check.
  A direct run against the job PostgreSQL and S3 reproduces 409 before this setup
  and verifies all four reads after it.
- Record every owner receiver request before body parsing and routing. Keep the
  successful-event journal for corrected-upload integrity assertions.
- Check Python availability in shell and emit the blocked receipt without Python.
- The upload launcher owns a dedicated temporary root, stops its receiver on exit,
  removes that root and observes its absence before claiming verified cleanup.
  The Python adapter handles termination so subprocess and server contexts unwind.
- Regression tests cover rejected routes, malformed payloads, missing Python and
  process-group interruption for both registered upload suites.

## Acceptance round 2

Give each registration its own file identity and immutable metadata. Route upload,
finalize and readback to that identity; retain digest-based dedup for the separate
retransmission journey. The export verdict requires matching filename, size,
digest and JSON type, exact disk bytes, and successful finalization after upload.
Controlled clients cover unrelated registrations, incorrect metadata, missing
finalization, and a valid export alongside an unrelated registration.

## AC-1 byte comparison repair

The content branch in concurrent-files/journey.mjs feeds concurrentCase.read.
Extract that response conversion into content.mjs and test the same adapter with
real HTTP Response bodies. Read arrayBuffer and retain byte length and SHA-256,
computed by the same fingerprint function for the exact UTF-8 source buffers.
Compare version 1 with original, versions 2/3 with the unordered replacement
fingerprints, and current with version 3 including status. Record expected and
observed fingerprints before assertions so failed receipts remain diagnostic.
Keep Promise.all writers, identity setup, version metadata and other suites intact.
Regression matrix: BOM on each of 1/2/3/current, both replacement orders, plus
passing multilingual UTF-8 controls. Text decoding is unsuitable because it strips
a leading BOM.
