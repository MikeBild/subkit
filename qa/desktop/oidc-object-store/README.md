# Portable storage for the Desktop OIDC fixture

The normal Linux browser preflight uses its release Compose object store. This alternate path runs pinned RustFS 1.0.6 as a fixture-owned process. It has no Node server dependency. The archive checksum pins both Linux x86-64 and macOS arm64 downloads to upstream release assets. The managed Linux replay validates the Linux pin. The macOS arm64 pin is available to the native owner for platform validation.

The rejected s3rver candidate was removed (its npm audit reported three high and one moderate vulnerability). RustFS is the object store in use.

## Linux replay

Prepare the signed v12.1.6 inputs with the standard release resolver as described in the [existing OIDC fixture](../oidc-server-fixture/README.md). Include `SHA256SUMS` and its detached signature under `$QA_RUNTIME/evidence`, and provide the signed Linux Engine and CLI in `$QA_RUNTIME`. Install the QA Playwright dependency. Use an empty job-scoped runtime with these inputs.

```bash
QA_CHROMIUM_EXECUTABLE=/usr/bin/chromium bash qa/desktop/oidc-object-store/run.sh
```

The launcher rechecks the signed Engine, CLI and Compose digests, starts a loopback RustFS service with random fixture credentials, creates the disposable bucket and checks AWS SigV4 PUT, GET, DELETE and a 404 after deletion. It then runs the existing released Engine and signed CLI OIDC preflight against that bucket. The Engine's own object-store preflight must report success. Linux reaches the Desktop confirmation screen and ends before form submission.

## Native owner handoff

Source `probe.sh` and `rustfs.sh` from the fixture. Choose a dedicated loopback `QA_OIDC_S3_PORT` and independent random values for `QA_OIDC_S3_ACCESS` and `QA_OIDC_S3_SECRET`. Call `prepare_rustfs "$scratch/archive"`, `start_rustfs "$scratch"`, then `s3_roundtrip "$scratch" "$evidence_file"`. Set the Engine's path-style object-store environment to the same port, credentials, bucket `subkit` and region `us-east-1`. The owner must stop `RUSTFS_PID` and remove only that scratch directory on exit. The helpers use Bash, curl with SigV4 support, OpenSSL, jq and unzip. The native owner should verify the RustFS executable starts and the receiver remains loopback-only on the target macOS arm64 runner.

[Upstream RustFS 1.0.6 archives and checksums](https://github.com/rustfs/rustfs/releases/tag/1.0.6)
