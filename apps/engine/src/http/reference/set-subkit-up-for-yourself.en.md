---
slug: set-subkit-up-for-yourself
title: Set SubKit up for yourself
summary: Choose your first task and set your personal preferences.
section: work
order: 13
audience: public
---
## Set SubKit up for yourself

At first sign-in, choose the first task you want SubKit to handle. You need permission to run workflows or change settings.

1. Choose a suggested task or describe your own.
2. Review your choice and select **Apply these**. For a suggested task, SubKit saves the first relevant service if you have not chosen one yet. If you can view connections, you can open an existing one in the test environment. If you can also create connections, you can set one up here using the service template.

For any of the six suggested tasks, choose **Try it with sample data first** to see the result on the same screen. Choose **Open draft in chat** to continue working on that draft. As with every new workflow, the chat tries it out and ends in one card: **Save and run now** saves it, turns it on and starts the first run. [Your first workflow](setup.md#your-first-workflow) walks you through it.

In an empty workspace, **Save reviewed draft** saves the sample right here if you can create and approve workflows. Confirm the displayed version for Test, then choose **Start approved sample in Test**. The chat opens with that run as its context. With two-person approval, leave setup open: the start button appears after the second person approves.

Choose **Not now** to skip this step. SubKit applies its defaults for any outstanding environment, approver and notification choices.

On the overview, **First steps** shows workspace progress. Depending on your permissions, you can connect a service, start the first workflow and connect a second channel. The run gets a checkmark when a saved workflow is running or has succeeded. A draft preview does not count.

One day after you connect Gmail or Google Calendar, the overview suggests a **Morning brief** once. **Set up** opens this setup with the morning brief already chosen, so you can try it with sample data, review the workflow and schedule it. The suggestion disappears as soon as the workflow exists. **Don’t show again** hides it for you for good.

### Your personal settings

| Question | Choices | Sets |
| --- | --- | --- |
| “What should SubKit do for you first?” | **File invoices**, **Daily numbers by email**, **Summarize the week**, **List open tickets**, **Watch the pricing page**, **Unlock access after payment**, **Morning brief** (today’s Google Calendar events and unread mail, on weekday mornings) or **Something else** with your own text | The first suggestion in chat and the suggestion for your first workflow run on the overview. |
| “Which services do you use for it?” | Gmail, Google Drive, Google Sheets, Slack, Jira, GitHub, Notion, HubSpot, Stripe or **Other service** | Which connectors “First steps” offers first. |
| “Who approves what SubKit may do?” | **Me** (recommended), **Someone else on the team** or **Two of us: one builds, one approves**, each with an email address | Who gets approval notifications, whether an invitation is prepared and, for two of us, whether every workflow approval needs two people. |
| “Where should new things run first?” | **Test first** (recommended) or **Straight to production** | The default environment for new workflows and tasks. |
| “When may SubKit notify you?” | **Right away** (recommended), **Only during my working hours** or **Once a day as a summary** | Notifications and quiet hours. |
| “How much may SubKit spend on AI per month?” (administrators only) | **$20**, **$50** (recommended), **$200** or **No limit** | The monthly AI budget of the workspace. |

Administrators can change the budget in workspace settings. The AI budget applies to the whole workspace; “Usage and costs” explains what happens at 80% and 100%. Under **Settings** › **Setup** this row leads to **Settings** › **Budget**, the one place where the budget is changed.

The first two answers only change what the Cockpit suggests to you first. They connect no service and create no workflow. The other three change how SubKit works:

- **Default environment.** A new task and the review of a new workflow start in this environment. You still choose the environment of a single workflow or task yourself.
- **Approvals and notifications.** Both are described in “Notifications and quiet hours”.

### Two of us: one builds, one approves

With this answer, every workflow approval in the workspace needs two different people. The first person approves, the approval waits, and only the approval of a second person who may approve lets the workflow run. Nobody can approve alone, also not in chat or through a task.

- Only an administrator switches this on. If you are not one, you read that an administrator has to switch it on.
- It needs at least two people who may approve. If the named person has not joined yet, two-person approval starts by itself once they have joined.
- A waiting approval ends after 72 hours. It also ends when the workflow changes before the second approval.
- Choosing **Me** later does not switch two-person approval off. Only an administrator switches it off again, and that is recorded in the audit log.

“Reference: pair approval, invitations, offline reports and notification pause” lists the routes and states.

### Change answers later

1. Open **Settings** and, in it, **Setup**.
2. Select **Change** on the answer you want to change.
3. Choose the new answer and then **Apply**. You read “Setting applied”.

Each change applies right away to the setting named.

When SubKit asks before a step is not a setup answer. Your request and your rules decide it; “When SubKit asks” explains how, including the rule **Ask before writing**.

The overview of **Settings** shows your choice in one line, for example “Test first · Right away”.

### Good to know

- The answers belong to you, not to the workspace. Every person sets SubKit up for themselves.
- The audit trail records every change as “Setup choices changed”.
- The recommended values are: **Test first**, **Me** and **Right away**, and for administrators **$50** as the monthly AI budget.
- If you, as an administrator, name an address that is not in the workspace yet, SubKit prepares an invitation and sends no email. The invited person joins the workspace as a member; that is why “Role: Member” is shown next to the field. This role may approve.
- If you name a person whose role may not approve, SubKit stores the choice and warns under **Settings** › **Setup**: “… cannot approve with the current role. Approval notifications stay with you until an administrator changes the role.”
- If you name an unknown address without the Administrator role, it is stored but nobody is invited. As soon as an administrator invites or adds the address, SubKit links your choice by itself; the notifications go to the person once they have joined.
- If you choose **Only during my working hours**, you enter your **Working days** besides **From** and **Until**. Monday to Friday are preset.

### Your personal notes

When you tell SubKit in a chat how you like things done, it keeps a short note, with your own words as the source. Only you can read these notes. No teammate and no admin can. SubKit uses the notes that fit your question in its answers to you.

1. In the Cockpit, open **Notes**.
2. Under **Which notes**, choose **In use** or **Archived**.
3. Click a note. **Why do you know this?** shows the message you wrote it in. **Open the message** takes you to the conversation.

Each note belongs to an area: **About you**, **How you like things**, **People**, **Routines** or **Lessons**. Its status shows how sure SubKit is:

| Status | Meaning |
| --- | --- |
| **Confirmed by you** | You confirmed or wrote these yourself. |
| **Learned** | You said these in several conversations. |
| **Mentioned once** | You said these once. Confirm what is right. |

### Ask SubKit to remember something

Write in the chat, for example: “Remember that I am on vacation from December 10 to 14.” SubKit reads your message right away and shows the result as a card:

- **Noted** shows what it kept. **Open note** takes you to the note.
- **Nothing noted** says why: the text was not in your own words (pasted or quoted text does not count), it looked like a password or key, your notes are full, it is already noted, or the end date was unclear.

A plan or an event with a date keeps that date as its end. The note shows **Holds until** with the day. After that day, SubKit no longer uses it in chat and archives it the next time it tidies up.

### What SubKit tidies up on its own

SubKit archives a note on its own in three cases. It never deletes one.

| Reason shown | When |
| --- | --- |
| **Its end date passed** | The day under **Holds until** is over. |
| **Inferred once, never confirmed** | SubKit inferred it from one message, you never confirmed it, and it has not changed in 60 days. |
| **Kept in another note with the same text** | Two notes in one area said the same thing. The stronger one stays. |

You find these notes under **Archived** and can restore them. A restored note whose end date has passed no longer has an end date.

### Keep your notes up to date

Open a note to change it.

| Action | What it does |
| --- | --- |
| **Confirm** | Marks the note as correct. It then counts as **Confirmed by you**. |
| **Edit** | Your new text replaces the note. The old text stays under **Earlier versions**. |
| **Archive** | SubKit no longer uses the note. You find it under **Archived**. |
| **Restore** | Brings an archived note back into use. |
| **Forget** | Deletes the note, its earlier versions and the stored quotes for good. This cannot be undone. |
| **Share with the team** | Sends the text and your quotes to the team’s **Inbox**. There a teammate can turn them into knowledge. Your note itself stays private. |
| **Export** | Downloads your notes in use as a Markdown file. |

Sharing needs `intake:write`.

### Stop new notes

1. Open **Settings** › **General**.
2. Switch off **Save new notes**.

SubKit then stops writing new notes. Existing notes stay until you forget them. The switch is on by default.

Good to know:

- Notes belong to one person. API keys and system accounts have no notes.
- Only you, signed in to the Cockpit, can change your notes.
- Notes never keep passwords, keys or tokens. SubKit refuses a text that looks like one.
- Up to 300 notes can be in use, each with up to 600 characters.
- An end date can be at most two years ahead.
- The audit log records that a note was forgotten or exported, never its text.
- When the whole workspace is deleted, all notes in it are deleted as well.

### If something does not work

| What you see | What to do |
| --- | --- |
| “The recommended settings were not saved” | Nothing was changed. **Continue without saving** lets you go on with the recommended settings. This browser remembers your choice; in another browser the step appears again. |
| “The setting was not applied” | Your earlier choice still applies. Try again. |
| “Your setup could not be loaded” | Select **Try again**. |
| “Enter a valid email address, for example anna@example.com.” | Check the address of the person who should approve. |
| “Choose at least one service.” | Choose a service or **Other service**. |
| The step does not appear | You already answered it or skipped it with **Not now**, or you lack both `workflow:run` and `settings:write`. Your answers are under **Settings › Setup**. |
| “You have reached the limit of notes in use. Archive or forget one first.” | Archive or forget a note you no longer need. |
| “The text looks like it contains a password, key or token. Notes never keep those.” | Remove the password, key or token from the text. |
| “A newer note on the same subject is in use. Archive or forget that one first.” | Archive or forget the newer note, then try again. |
| “Your role can’t add to the team’s inbox. Ask an admin.” | Ask an administrator for `intake:write`. |

### The same over the HTTP API

`GET /v1/identity/me/setup` reads your answers. The field `unset` names what you have not chosen yet, and `recommended` the recommended values.
`PUT /v1/identity/me/setup` stores answers. Fields you leave out keep their value.

```bash
curl -s -X PUT "$SUBKIT_URL/v1/identity/me/setup" \
  -H "Authorization: Bearer $SUBKIT_KEY" \
  -H "Content-Type: application/json" \
  -d '{"ask_before_writing":true,"default_environment":"dev"}'
```

Every field is listed in “Reference: desktop app, rules, schedules and problem reports”.

The switch **Save new notes** is the field `save_new_notes`. Your notes are under `/v1/identity/me/notes`: `GET /v1/identity/me/notes` lists them, `GET /v1/identity/me/notes/{id}` reads one with its sources and earlier versions, and `POST /v1/identity/me/notes/export` exports them as Markdown. Changes to a note only work signed in to the Cockpit.
