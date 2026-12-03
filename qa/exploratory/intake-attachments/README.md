# Replay the attachment journeys

Run this script only against a fresh synthetic v12.1.6 Engine stack. Use the v12.1.6 Compose release, a unique Compose project, loopback ports, the digest and proxy override recorded in the run, and a disposable bootstrap token. The script creates a mock-LLM workspace and members through the normal bootstrap API. Use the release Compose project’s scoped teardown after the run.

From the QA repository root, install the pinned browser dependency with `npm ci --prefix qa`. Set `QA_BASE` to the fresh loopback Engine, `QA_RUNTIME` to a private directory with an `evidence/` subdirectory, and `SUBKIT_BOOTSTRAP_KEY` to the synthetic stack’s bootstrap token. Run `node qa/exploratory/intake-attachments/journey.mjs`. The default Chromium executable is `/usr/bin/chromium`.

The report records original attachment hashes, direct download status, independent search and source reads, and review evidence. The test uses the Files list as a separate source for a usable download ID when the Inbox ID is rejected. A passing goal can therefore coexist with the recorded original-download defect. [Run and expected behavior](../../../reports/runs/cloud-intake-attachments-v12.1.6-20261123/)
