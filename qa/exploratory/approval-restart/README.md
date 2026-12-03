# Pending pair approval through graceful engine restart

From the QA repo root on managed Linux, install Playwright with `npm ci --prefix qa` or set `QA_PLAYWRIGHT_MODULE`. Run `qa/exploratory/approval-restart/run.sh` with Docker Compose, Chromium, Node, Python, GitHub CLI and release registry access.

The runner verifies signed v12.1.6 and uses one disposable loopback Compose project. A no-restart control and a separate workflow awaiting the second approval both target a local synthetic handoff receiver. The launcher generates a service-scoped stop/start command for the engine, checks readiness, and verifies all peer service start times and identities remained unchanged. Browser-session approval and independent provider readback are exercised through released interfaces. The launcher removes only its own Compose resources.

This journey waits before execution admission under the pair approval policy. It does not claim coverage of a paused active workflow, a persisted timer, scheduler catch-up, or an abrupt crash.
