# Cockpit workflow step authoring

Run on managed Cloud Linux with Docker Compose, Node.js, the QA Playwright dependency and Chromium. Use an empty output directory.

```bash
bash qa/workflow-authoring/run.sh /tmp/subkit-workflow-authoring
```

The runner resolves signed v12.1.6 assets, verifies the shipped Linux engine checksum, starts the embedded Cockpit with disposable loopback-only storage and an offline mock provider, and records project teardown.

A Member chooses the Manual trigger and authors all steps in Cockpit. The public draft API supplies only the initial synthetic input contract with Daily and Weekly choices. The released trial-run UI recognizes that contract. Its two runs hold writes. The independent draft GET checks order, predicates and branch targets. The user reopens the workflow in a new browser session, tries an incomplete transformation and cancels, and compares the entire saved draft before and after. Both preview responses and rendered outputs are measured.

The Transform editor exposes JavaScript under Technical details. The regression records the visible help and executes two additional no-egress controls against the public draft preview API. One uses the direct property described by the help and one uses the actual scoped output of the named step. All values and accounts are synthetic.
