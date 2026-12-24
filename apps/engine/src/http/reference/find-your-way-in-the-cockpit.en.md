---
slug: find-your-way-in-the-cockpit
title: Find your way in the Cockpit
summary: Use the rail, search, the chat field, error notices and environment labels in the Cockpit.
section: work
order: 15
audience: public
---
## Find your way in the Cockpit

This chapter is for anyone who works in the Cockpit every day.
Afterwards you can move between the areas with the keyboard, ask from any page, read an error notice and tell whether something runs in test or in production.

### The layout

| Place | Content | Shortcut |
| --- | --- | --- |
| Rail, left | The workspace switcher, then **Chat**, **Inbox**, **Workflows** and **Agents**. Below, quieter: **Vault** and **Audit**. | 1 to 4, in the installed app ⌘1 to ⌘4 |
| Header | The page on the left, **Search or jump …** in the middle, **Settings** and your account on the right. | ⌘K, on Windows and Linux Ctrl+K |
| Chat field, bottom | A message to the chat with the page as context. | |

1. Press 1 to 4 to open an area of the rail. The keys work while no text field has the focus.
2. Press ⌘K to search pages, workflows, agents, conversations and settings. Without a match, the first entry asks in the chat.
3. Type into the chat field at the bottom of a page. The chat knows which page you came from; **Remove context** drops it.

**Connectors**, **Sources**, **Skills**, **Files**, **Notes**, **Usage** and **API access** are in **Settings**.

### Read an error notice

When something goes wrong, the notice appears where it happened: in the card, in the dialog or above the list. Every notice has the same structure.

| Part | What it says |
| --- | --- |
| Title | What happened. |
| Text | What that means for you. When it has nothing of its own, you read “Nothing was changed.” |
| One button | The one action that helps, for example **Try again**, **Sign in again**, **Review approval**, **Fix it in the chat** or **Ask an administrator**. |
| **Details** | Collapsed. It holds **Code**, **HTTP status**, **Request ID** and **Time**. |

1. Read the title and the text.
2. Select the action offered.
3. If it does not help, expand **Details** and select **Copy details** or **Report a bug**.

When a list or a page cannot be loaded, it offers **Try again**. “Report a bug” describes how to report a problem.

### Tell test from production

SubKit separates two environments: **Test** and **Production**. A label with one of these two words appears wherever the environment decides about the effect:

- on the items in the **Inbox**,
- on the connectors of a workflow and in the connector catalog,
- in the approval dialog and on the notice about an approval that ends,
- under **Details** of a task.

Read the label before you approve or renew something. An approval only ever applies to the environment named.

### View Markdown documents

Skills, knowledge sources, items in the **Inbox** and files that contain Markdown open in the same document view.

1. Open the document.
2. Under **View**, choose between **Rendered** and **Markdown**. **Rendered** shows the formatted text, **Markdown** the source for reading and copying.
3. In longer documents, jump to a heading through **Contents**. The table of contents appears from three headings on when the column is wide enough.

### Mark an entry as done

The number next to **Inbox** is the same everywhere: in the rail on the left, in the page title, on the app icon and in the menu bar of the desktop app. It counts the rows of your inbox.

1. Open the **Inbox**.
2. Select one or more entries and choose **Done**.
3. The entry disappears on all your devices and every number goes down.

Good to know:

- **Done** does not fix the cause. A failure or an approval comes back as soon as something changes, for example after a new failure. An entry without a time comes back after 7 days.
- When you fix the cause, the entry disappears by itself, for example after an approval or once **Test connection** succeeds again.
- Other people still see the entry.
- Under **Archive**, choose **Show again** to bring it back.
- Over the HTTP API, `POST /v1/attention/dismiss` with `attention_key` marks an entry as done. `POST /v1/attention/unsnooze` shows it again.
- The audit log records who marked an entry as done.

### Show an entry again tomorrow

Not every entry in the **Inbox** has to be handled right away. You can hide one until tomorrow morning. This only changes your own list.

1. Open the **Inbox**.
2. Select one or more entries and choose **Show again tomorrow**.
3. You read, for example, “1 moved to tomorrow”. The entry returns at 8 a.m. tomorrow, in your device’s time.

Good to know:

- Collected clips cannot be moved to tomorrow. The action is not offered for them.
- A hidden entry sends you no push notification.
- It comes back earlier when it needs you for a different reason.
- Over the HTTP API, `POST /v1/attention/snooze` with `attention_key` and `until` hides an entry for at most 30 days. `POST /v1/attention/unsnooze` shows it again. `GET /v1/attention` lists hidden entries under `snoozed`.
- The audit log records “Entry snoozed” and “Snooze ended”.

### If something does not work

| What you see | What to do |
| --- | --- |
| 1 to 4 do nothing | A text field has the focus. Click outside it, or use ⌘K. |
| The hint names only ⌘K | The hint always shows the Mac shortcut. On Windows and Linux, Ctrl+K works. |
| “This could not be loaded” | Select **Try again**. |
