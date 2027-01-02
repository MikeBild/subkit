---
slug: first-workflow
summary: Take your first workflow from a sentence in the chat to a checked run.
order: 5
section: start
audience: public
---
## Your first workflow

By the end of this chapter you have a confirmed workflow and a first run whose steps you can read.
You describe a task in the chat, let SubKit try it out, confirm it once and read the result.
It works the same in SubKit Cloud and on a self-hosted engine.

To try the included sample records first, follow the personal setup through your first Test run. [Set SubKit up for yourself](setup.md#set-subkit-up-for-yourself)

### What you need

- A SubKit account in a workspace.
  - Cloud: `https://subkit-cloud.mikebild.dev`
  - Self-hosted: `https://<your-engine>`. In a browser the address opens the Cockpit.
- Permission to create and run workflows. Ask your administrator if a button is missing.
- An AI provider for ongoing work. A new Cloud workspace can first try three answered messages during seven days. A self-hosted engine uses an already configured provider or shows the sample with fictional data.

### Sign in

1. Open the Cockpit.
2. Select **Sign in with an account**.

After a new Cloud registration you land directly in the chat. Otherwise your last selected entry point opens in the workspace.
Self-hosted without an identity provider? Select **Sign in with API key** instead and enter your key.

### Describe the task

1. In the navigation, open **Chat**.
2. Select **New conversation**.
3. Describe the task in your own words: what goes in, what should happen, what comes out.
   Example: "Fetch the open issues of my GitHub repository and give me a short list with title and link."
4. Answer the questions SubKit asks. If the task needs a service, SubKit asks you to connect it
   or to sign in to it.

Good to know: a small task is easier to check. You can extend the workflow later in the same chat.

### Try it out

When the workflow is ready, SubKit tries it out in a trial run. A trial run reads from your systems for real and holds back every request that would change something, so nothing is written. Up to here SubKit asks nothing, and nothing outside SubKit has changed.

Without the chat, you create a workflow under **Workflows** with **Create workflow**. The wizard guides you through **How**, **What**, **When** and **Check**.

### Confirm it once

A new workflow does not touch anything outside SubKit until a person confirms it. After the trial run passes, the chat shows one card for that:

| Line | What it says |
| --- | --- |
| **Runs in** | Where the workflow runs: **Production** or **Test**. |
| **What it does** | Each connector with what the workflow reads or writes there. |
| **Then runs on its own** | The schedule, if the workflow has one. |
| “The first run uses the inputs from the trial run.” | The first real run repeats the trial run, this time with its writes. |

The card appears only when one click can do what it says. If a step still needs a limit, the chat names what to repair instead and repairs it first. If you asked for a draft only, for example “save it as a draft”, SubKit saves it and asks nothing; ask to run it or turn it on when you want the card. A card you have answered does not come back for a follow-up question.

Choose one of three buttons:

- **Save and run now** saves the workflow, turns it on and starts the first run. The chat carries on with the result.
- **Only save** saves it as a draft. Nothing runs yet.
- **Not now** turns nothing on. Ask in the chat to run it later, and the card opens again.

Until you confirm, the page of a workflow with a schedule says that the schedule starts after the first confirmation. While the card is open, **Open confirmation** takes you to it. If you change the schedule of a confirmed workflow, the old one keeps running until the change is confirmed, and the page shows both.

If the trial run left no inputs, the first button reads **Turn on in production** or **Turn on in test**: it saves and turns the workflow on without a run.

In Slack, Google Chat and Telegram, use the button to open the card in the Cockpit. Sign in as the conversation owner to confirm.

You can also answer in the Cockpit chat. When this is the only open card, “yes” or “go” does the same as **Save and run now**, and “only save” does the same as **Only save**. If several cards are open, SubKit asks once which one you mean. An approval rule of your workspace that covers every effect of the workflow confirms it for you. The card then reads “Confirmed by rule ‘…’.” [When SubKit asks](setup.md#when-subkit-asks) explains these rules.

This one confirmation covers saving, turning on, the schedule and the first run, also for a workflow that only reads. A confirmed version keeps running without asking, scheduled runs included, until you revoke it under **Overview › Approvals**. A new version needs no new confirmation as long as it touches no more systems, addresses or write permissions than the confirmed one. If it reaches further, SubKit asks again and names the difference. With two-person approval the card reads “Saved. A second person still has to approve before it runs.”

**Starting from the chat.** If you turn on **Ask before writing**, it adds only one kind of question: SubKit asks before a write that isn’t confirmed yet. A start from the chat therefore runs without a question when the confirmation covers exactly this run: the same version, the same environment and unchanged effects. The audit trail names the confirmation that covered the start. SubKit still asks in two cases: when a run passes on data from an earlier run, and when you told the conversation to confirm every start. [When SubKit asks](setup.md#when-subkit-asks) explains the setting.

**When SubKit asks again without a new version.** A confirmation is tied to the connectors as they were checked. If a connector is signed in again or its configuration changes, the workflow needs a new confirmation, even though its steps are the same.

**A connector that exists only in Test.** If it needs no sign-in, such as a public weather API, the card says “Moves 1 public Connector to production: …”, and your confirmation moves it there together with the workflow. The workflow keeps its version, nothing has to be created twice, and the audit trail records the move. The connector is then no longer in Test, also for other workflows that use it. A new workflow on it still gets its trial run: the trial run reads through the moved connector and holds every write. A Test run that would send a write is refused. A connector with a sign-in or a key stays in Test. The card then says that it exists only in test, and you ask SubKit in the chat to move it to production. Moving it needs the permission `connector:promote`.

**When a step needs a limit.** A step needs a limit before a confirmation can cover it. A limit says where the step may send or store something, which values may change, and how much it may send. When a limit is missing, the status reads **Change needed before approval** and offers **Set limits**.

1. Select **Set limits**. SubKit reads what the step did in earlier runs and lists the limits it suggests.
2. Check the list and select **Apply limits**. SubKit saves a new version and shows it for confirmation. Values that a limit lists are saved in the workflow, so check them before you confirm.
3. If the step has never run, select **Start trial run**. A trial run reads from your systems for real and holds back every request that would change something, so nothing is written.

Four kinds of steps can get a limit that they could not get before:

- **A connector that adds its own query parameters.** The fixed parameters of the connector count as part of the address. The dialog names them, but not their values.
- **Paging in the content a step sends.** The limit contains the highest number of pages. From page to page only the paging fields change.
- **A header whose value changes per run, such as `Idempotency-Key`.** The limit names the header and the rule its value must meet. The name of the header stays fixed. If the name or the rule changes, you review the step again.
- **A tool call on an MCP server.** The limit names the one tool, which argument values may vary, and whether the call reads or changes data. A call that may change data is never repeated automatically; its step carries `max_retries: 0`. SubKit checks the description of the tool before every call. If the server describes the tool differently later, the next run stops and you review it again.

Some things stay outside every limit, because the limit would no longer say anything:

- paging without a highest number of pages,
- a request whose address is chosen freely at run time,
- a deletion without a list of what may be deleted, unless it removes only what the workflow created itself (see below),
- a mail whose recipients come from data,
- data passed on from an earlier run.

For those steps, select **Fix it in the chat**: SubKit changes exactly those steps, checks them without live effects and saves a draft. Confirm the new version afterwards.

**Removing what the workflow created.** A workflow that creates something and later removes it again cannot list those ids in advance. SubKit keeps a record of what each workflow created instead:

- The creating step names where the one new id is in its answer, for example `records_created: {"id_path": "id"}`. It needs a connector and `POST` or `PUT` to a fixed path without placeholders, such as `/jobs`. A step that addresses an existing resource cannot record anything (`records_created_misplaced`), and an answer that holds a list of ids, such as a search result, records nothing. SubKit records each id once, per workflow, connector, environment and that path, even when the run repeats. The approval dialog shows which id the step records and where.
- The removing step addresses `<that path>/${…}`, marks this last value with `{"created_by_workflow": true}` and carries `destructive: true`, `max_retries: 0`, no `retry_on_status` and no `pagination`, so the removal is sent exactly once. The dialog says that this value may only be an id the workflow created itself. An id created under `/jobs` can only be removed under `/jobs`.
- Before the removal is sent, SubKit checks the record. An id the workflow did not create, or created in another environment, is refused with `delete_target_not_created_by_workflow`, and nothing is sent.
- An id is removed at most once. When the removal is repeated, by a retry or a later run, SubKit sends nothing and the step succeeds with exactly the output of the first removal. Only the audit trail and the logs mark it as replayed and name the run and step that removed the id; a sensitive workflow stores that output sealed. A removal confirmed before SubKit stored such outputs replays without output and still sends nothing. If the outcome of a removal stays unknown, for example after a timeout or a server error, SubKit refuses every further removal of that id with `delete_target_outcome_unknown`. Check the target system in that case.
- A trial run holds back both steps and records nothing.

### Run it again

1. On the workflow page, select **Run now**.
2. Fill in the form if the workflow asks for inputs. To type all inputs at once, use **All inputs as text**.
3. Select **Start** to confirm. For a confirmed version the dialog says **Runs in production with the confirmed version v… Its writes go out without asking again.**
   Without a confirmation, the button reads **Start a trial run**. **Confirm for production** next to it opens the approval dialog: check **Environment** and **Operations and external targets**, then select **Approve**.

You see **Run started**. If the button is unavailable, the hint says why, for example
**Switch the workflow on before starting it.** On the page of a finished run, **Run again** starts the same version once more.

**Held runs.** A run whose writes were held back shows **Held · nothing written** in the history. It never counts as succeeded and stays out of the success rate. Once your confirmation covers its version, the run page offers **Send now**: one click sends the held writes once.

### Check the result

1. On the workflow page, open the **History** tab.
   The newest run is at the top, with its status. **Succeeded** means the run finished.
2. Click the run.
   You see every step with its output. A failed step shows **Error in step "…"** with the cause.

   ![Successful run of "CRM contact sync" with one "Query a service" step, the requester "API" and the collapsed "Why it was allowed" and "Technical details" sections](images/first-workflow-run-result.en.webp)

3. Optional: Select **In the audit trail** to see who started and confirmed the run.

For confidential workflows (`execution_privacy: sensitive`) the result reads “This result is confidential and stored encrypted.” Only the person who started the run can open it with **Show result**. Over the HTTP API, the same person reads it with `GET /v1/executions/{id}/result`.

### Try out a single step

You can run one step on its own, for example after you changed it. Reads run against the real systems. Anything that writes is held back and not sent.

1. On the workflow page, expand **Build** and click the step.
2. Under **Trial run**, choose the **Input**. **From the last run** reuses what the steps before it returned in the last run. Under **Own values** you enter the earlier results as JSON: one entry per earlier step, named by its step key, with the result under `data`.
3. Select **Trial run of this step**. To cancel it, select **Stop trial run**.
4. Read the result. **Open Run** shows the whole run.

| What you read | Meaning |
| --- | --- |
| “The step succeeded.” | The result appears below, with **Raw response** and **Request**. |
| “The step writes, so it was held back. Nothing was sent.” | The step would change something in another system. In a trial run it sends nothing. |
| “The step failed.” | The error appears below. |
| “The trial run could not start.” | The step could not be started. |

Good to know:

- A trial run stops after 60 seconds at the latest.
- The trial run is missing for confidential workflows (`execution_privacy: sensitive`) and when your role may not start the workflow.
- Over the HTTP API, `POST /v1/executions` with `"source": "step"` and the step under `step` starts such a trial run. It needs `workflow:run`. Writes are always held back. It answers right away with `execution_id`. Read the result with `GET /v1/executions/{id}` and stop it with `POST /v1/executions/{id}/cancel`.

### If something does not work

| What you see | What to do |
| --- | --- |
| The run result is headed **Trial run result — not written** | The version is not confirmed yet. Follow “Confirm it once”. |
| “Not started (…): no valid approval covers this run.” | The confirmation is missing or was revoked. Ask in the chat to run the workflow, or select **Confirm for production** on the workflow page. |
| **Held · nothing written** | The writes were held back. Open the run and select **Send now** once your confirmation covers the version. |
| "… must be reconnected" | Open the connector under **Settings** › **Connectors** and select **Sign in again**. |
| **You may not start this workflow.** | Ask your administrator for a role that may run workflows. |
| A step failed | Open the run, read the error and describe it in the same chat. SubKit suggests a fix that you review again. |

### The same in the terminal

With the `subkit` command line you create workflows with `subkit workflows create`, change them with `subkit workflows update` and schedule them with `subkit schedules create`.
If a step needs a change before approval, these commands report `automation: repair required`.
Check runs like this:

```bash
subkit executions list --limit 5
subkit executions steps <run-id>
subkit executions result <run-id>
```

`subkit workflows run <workflow-slug> --follow` starts another run and streams its steps.
For more, see "Use the subkit CLI on your machine".
