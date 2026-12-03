# HubSpot stock recipe operator replay

Use managed Linux with Docker Compose, Chromium and Playwright from the QA lockfile. Supply published v12.1.6 metadata in `QA_RELEASE` from the release resolver. The shared launcher verifies the signed Engine, CLI and Compose artifacts.

```sh
bash qa/exploratory/installed-cockpit-positive/run.sh /path/to/empty-evidence \
  "$PWD/qa/exploratory/hubspot-stock-ui/journey.mjs"
```

The engine-served recipe, including version and workflow, must match the exact tagged catalog entry recorded in `stock-v12.1.6.json`. The fixture provisions saved drafts through HTTP and activates them with an authenticated Cockpit owner session. A separate member invokes them in shipped Cockpit Chat and selects **Run once** where offered. The offline model fixture chooses the named tool and passes the explicit synthetic inputs. Each saved run is reopened in Cockpit. Direct loopback state reads independently establish receiver effects.

The CRM receiver is a narrow HubSpot-shaped fixture with two same-name contacts, two same-label pipelines and stages, and two same-name owners. It stores synthetic contact properties and implements the measured REST operations in memory. It intentionally uses a credential-free loopback connector to test stock business payloads independently of provider authentication. The run establishes neither live HubSpot authentication nor production search indexing. The release does not supply a stock deal reassignment recipe. Pipeline and owner lookups are read-only controls.
