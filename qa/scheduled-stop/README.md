# Stop a scheduled run after its first business effect

Run on managed Linux with Docker Compose, Chromium and the QA Playwright dependency installed.

```bash
bash qa/scheduled-stop/run.sh /absolute/path/to/empty-output-directory
```

The replay verifies the signed v12.1.6 release and starts a disposable signed Engine and Cockpit. Two separate loopback HTTP servers receive synthetic reservations and fulfillment. The first reservation is committed before the first verification request enters a harness-owned barrier. The later shipment uses the verified order returned from that middle request. No business payloads leave the computer.

The normal Engine scheduler invokes the approved workflow on a one-minute UTC cron. The operator confirms Stop in Cockpit only after both receiver observations and an independent `running` status. The barrier does not self-release. The test waits up to 18 seconds for terminal status while held, then releases it to challenge the stop and let the run settle. It waits for the next genuine occurrence, pauses only after that occurrence ends, and continues collecting receipts for 20 seconds.

The oracles require a stopped first occurrence with a retained successful reservation, a successful next scheduled occurrence, and exactly two reservations and one shipment for the second order. No production end system, real shipment, hosted Actions or product time manipulation is involved.
