---
slug: first-run-setup
summary: Create the admin account and workspace after the first start.
section: start
order: 4
audience: operator
---
## First-run setup

Run `docker compose logs engine` and open the setup link printed after `Open` on first start. Anyone with this link can create the first workspace. It is valid for 15 minutes. Open it on the machine running SubKit or use the HTTPS address of your instance.

Enter the workspace name, your admin email and a password of at least twelve characters. Until your workspace connects an AI provider or saves a workflow, the empty chat offers **Try it with sample data**: a sample workflow runs on fictional tickets without an AI key. To ask your own AI question, connect a provider under **Settings → AI & models**.

Choose the key backup option to download the vault master key. Store the file somewhere secure and separate from the server. Together with a database backup, it can decrypt stored secrets. Completing setup signs you into the Cockpit, where you can try your first task. To sign in again later, select **Sign in with email and password** and enter the workspace, your admin email and this password.

### For automation

The CLI uses the same one-time token and issues an API key for the system account.

For scripts that use `subkit init --defaults`, pass the provider explicitly with `--llm-provider` or use `--llm-protocol` for a gateway. Set `LLM_API_KEY` in your shell before running the example. Leave out the `--llm-*` options to start without AI access.

```bash
docker compose exec engine subkit init \
  --token "$(docker compose logs engine 2>&1 | grep -oE 'subkit init --token [a-f0-9]{64}' | tail -1 | cut -d' ' -f4)" \
  --admin-email you@example.com \
  --tenant-name "My Org" \
  --llm-provider anthropic \
  --llm-api-key "$LLM_API_KEY"
```

Replace the email address, the name and the key with your own values.
`subkit init` checks the key with one small test call before it saves anything.
If the provider refuses it, the setup stops and nothing is stored. The same token works for the next try.

If setup is waiting for an engine replica, run the command again with the same workspace and admin email once the engine is available. SubKit resumes setup and reuses the saved revision when the AI access details match. You receive the admin key once the configuration is active.

Open `http://localhost:3000` in your browser. The address takes you straight to the Cockpit at `/cockpit`.
The engine index, with every address for tools and AI clients, is at `/engine`.
If no sign-in provider is configured, sign in with a personal API key.
The key `subkit init` prints belongs to a system account. It works for the API and the CLI, but not for Cockpit sign-in.
Issue a personal admin key instead:

```bash
docker compose exec engine engine --issue-admin-key --tenant my-org
```

The tenant slug is your workspace name in lowercase with hyphens, so "My Org" becomes `my-org`.
Paste the printed `wf_live_…` key into the API-key sign-in of the Cockpit.
Then build your first workflow with "Your first workflow".

