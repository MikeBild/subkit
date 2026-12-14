# UI target: chat-first Cockpit and Desktop

The click dummy is the target picture for every screen: <https://claude.ai/artifact/5vbDbigguX3EbVN2uWv3Ha>. Each section below lists what a screen must show, its states and its interactions. Every element becomes a Storybook story, and every interaction becomes a journey step. When the build and the dummy disagree, change the dummy first, then the build.

## Principles

1. **Chat first.** The composer has focus when the app opens. Every other screen has a chat dock at the bottom that carries the screen context (`@workflow`, `@agent`, `@setting`). In ⌘K, the first entry is always "… im Chat", and "+ Neu" starts in the chat. Forms stay a complete second path.
2. **Visual over text.** See [Calm UI](CALM-UI.md), R4 (one state indicator) and R5 (text budget). Steps appear as an icon chain. The role colours are: trigger orange, read white, AI indigo, write green. Kinds get icons, states get dots, and history gets 14-day bars. Text is short, the full wording goes in the tooltip, and no feature is dropped. A pattern applies to every surface at once.
3. **Interaction law.** One card per write. Card state lives on the server. A typed "ja" answers the open card. Every card has a way out. There are no modals in the chat, and every click shows its effect right away.

## Shell

- **Left rail, in this order:** workspace switcher; then Chat, Inbox (with badge), Workflows and Agents; then Vault and Audit as a quieter group.
- **Header bar:** the page context on the left, search "Suchen ⌘K" in the middle, and settings (gear) plus the account avatar on the right.
- **Account menu:** profile, connection status, language, appearance, pause notifications (1 h, until 8, unlimited) or resume, help, release notes, report a problem, install, sign out.
- **⌘K palette:** groups for Chat, Pages, Workflows, Agents, Conversations and Settings; recent items when empty.
- **States:** popovers close on Esc and on a click outside, and focus returns to the trigger. Toasts use `role=status`.

## Chat

- **Layout:** conversation list │ conversation column │ details. The list and the details can each be collapsed.
- **Chat bar:** a list toggle, a new-conversation button (only while the list is hidden), the title, a "Team" badge, "Details", and a ⋯ menu.
- **Conversation list:**
  - Search, plus a new-conversation button.
  - Groups: Pinned, Waiting for you, Today, Yesterday, This week, Older.
  - Each item shows the title, a mini icon chain of its result, the time, and markers for waiting, pinned and team.
  - The ⋯ menu offers rename, pin, share with team or make private, hide, and delete.
  - "+ Older" loads older items; "Hidden (n)" toggles hidden items.
- **Empty state:** the heading "Was soll SubKit erledigen?" and three starter cards, each with an icon chain and a short note ("ohne Login", "1 Login", "Agent").
- **Conversation:** messages, then one card per write. The card shows assumptions, a flow chain, the probe result as a table, and an approval bar ("Nur speichern" / "Speichern und einschalten" / "Anders beschreiben").
- **Card states:** open, fulfilled, superseded, expired, cancelled.
- **Past conversation:** the messages plus a result card (chain, state, "Open").
- **Details panel:**
  - **Erstellt:** what was created, with its chain.
  - **Zum Fortsetzen:** a summary for picking up again.
  - **Bezieht sich auf:** references.
  - **Herkunft:** where it came from.
  - **Verwandt:** related conversations.
- **Composer:** attachments (button, drag and drop, paste), voice dictation, the model, send, stop, @-mentions, and typed replies.

## Support from the chat

- **Entry points:** "Problem melden" on every error card, cancelled turn, failed run and `blocked` state (prefilled); `/support` or a support intent in the composer; ⌘K "Problem melden"; account menu; Settings › Hilfe; desktop tray.
- **Support card:** one sentence (editable, drafted by the agent from the history) and chips that can be toggled: context (`@conversation`, `@workflow`), diagnostics (redacted), screenshot, last error. Actions: "Senden" │ "Bearbeiten" │ "Nicht jetzt". All composer features work for the follow-up: attachments, images, dictation, @-mentions.
- **States:** draft → sent → in progress → answered, shown as a three-dot rail; queued while offline. Answered shows the support reply inline with "Reply" and "Resolved"; open requests can be withdrawn.
- **Inbox:** kind "Support" (buoy icon) between errors and results; opening it returns to the conversation.
- **Fallback:** when the chat itself is unavailable, the feedback dialog and the anonymous form remain, sending from the offline queue.

## Collections: Inbox, Workflows, Agents

- **Header:** a heading with the count, plus the primary action ("+ Neu", or "Archiv" in the Inbox).
- **Toolbar:** a search field, filter chips with counts, grouping (by category, state or none; in the Inbox by kind, day or none), and a list/tiles toggle.
- **Needs you:** no separate strip. The "Braucht dich" filter chip with its count and the state pill on the item mark it; the pill carries the reason as its tooltip.
- **Groups:** collapsible, showing 6 items at first (8 in the Inbox), with "+ n" for the rest.
- **Tile:** title, icon chain, 14-day bars and the time. The state shows only when it deviates.
- **Sub line:** omitted when it repeats the heading of the group the item sits in.
- **Loading:** the toolbar stays; placeholder tiles or rows in the current view, built from the same grid, padding and parts as the loaded items. No empty state, no "0" count and no footer while loading.
- **Row:** a lead icon or chain, the title, bars, meta information and one action.
- **Inbox:**
  - A kind icon in a coloured circle: approval (shield), question (help), error (alert), result (chart), collected (bookmark).
  - Bulk selection with a sticky bar: done, show again tomorrow, clear selection.
  - Clips are bundled by source.
- **Workflow detail:** the large FlowDiagram (effect and average duration per step), run history (runs, success rate, average duration), the latest result as a table, and the actions "Run" and "Change".
- **Agent detail:** a flow of trigger → agent (goal) → uses (service icons) → result, the 14-day bars, and "Allein starten? Erlauben".

## Vault and Audit

- **Vault:** each row shows an entity icon, the name, its meta and its last use; "+ Eintrag" adds one.
- **Audit:**
  - A timeline by day, with kind icons and filter chips that show counts.
  - Opening an entry shows details by kind: run steps, approval effects, a change diff, a created entry, or an error with collapsed technical details.
  - Each entry offers jumps to the related conversation, workflow or agent.

## Settings

- **Navigation with icons, in this order:**
  - **Connections:** AI & models, connectors, channels
  - **You:** profile & appearance, notifications, devices & desktop app
  - **Knowledge:** library, files, notes, skills
  - **Team & costs:** people & roles, approval rules, usage & budget
  - **Workspace:** name, logo & colors; setup; sign-in & access; privacy & data
  - **For developers:** API access & MCP, operations & packages
  - **Help**
- **Section types:** rows (text, badge, input, select, segmented control, bar, switch, buttons; each with an entity icon when it names a service), tables (entity icon in the first column, a state dot, a 14-day usage column for connectors, skills, library and API keys), charts, and actions.
- **KI & Modelle:** roles with an icon each. The model select offers only models whose capability matches the role.
- **Markdown editor** (notes, skills, library, files): Bearbeiten │ Geteilt │ Vorschau, a format toolbar (heading, bold, italic, list, quote, link, @), a live preview using the chat renderer, a word count, and save.

## Desktop

- **Tray:** connection state, inbox count, open, capture, pause, settings, quit.
- **Windows:** use the same `@ui` components and tokens as the Cockpit.
