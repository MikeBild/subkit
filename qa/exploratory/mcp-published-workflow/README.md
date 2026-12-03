# Connected MCP workflow revision

Run `qa/exploratory/mcp-published-workflow/run.sh` from QA main on managed Linux with Docker Compose, Node, Chromium, Python, GitHub CLI and release registry access. Install Playwright with `npm ci --prefix qa` or supply `QA_PLAYWRIGHT_MODULE`.

The launcher verifies the signed release and uses a fresh loopback engine. The journey retains one MCP Streamable HTTP session while a signed-in person activates a synthetic transform workflow and its revision. It explicitly refreshes the catalog and reopens the executions in Cockpit by following visible History links. It records actual MCP requests and synthetic responses, version IDs, and browser captures. The launcher removes only its own resources. The replay performs no external workflow calls.
