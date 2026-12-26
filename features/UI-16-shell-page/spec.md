# UI-16: Shell: rail, header, command palette and account menu

The Cockpit shell follows the click dummy: a left rail with the workspace switcher, a header with page context, search and account, the command palette and the account menu, and a chat dock on every page except the chat.

Target: Shell

## User stories

- As a workspace member I want every page to share one rail and one header, so that I always find chat, inbox and settings in the same place.
- As a workspace member I want a chat field on every page, so that I can ask about what I am looking at.

## Acceptance criteria

- AC-1: The left rail lists, in this order, the workspace switcher, Chat, Inbox with its badge count, Workflows, Agents, then Vault and Audit as a quieter group. Proof: test apps/cockpit/src/app/navigation.test.ts#lists exactly Chat, Eingang, Workflows, Agenten; story packages/ui/src/organisms/workspace-switcher.stories.tsx#Compact; test apps/cockpit/src/app/intake-journey.test.tsx#accepting a reviewed entry clears the counter
- AC-2: The header shows the page context on the left, the search "Search ⌘K" in the middle, and settings and the account avatar on the right. Proof: story packages/ui/src/templates/app-shell.stories.tsx#Navigate; test apps/cockpit/src/app/nav-shortcuts-model.test.ts#⌘K on a Mac and Ctrl+K elsewhere open the palette
- AC-3: The account menu lists profile, connection status, language, appearance, pause notifications for 1 hour, until 8 or without limit, help, release notes, report a problem, install and sign out. Proof: story packages/ui/src/organisms/account-menu.stories.tsx#Open; story packages/ui/src/organisms/account-menu.stories.tsx#PauseForAnHour; test apps/cockpit/src/app/account-menu-model.test.ts#the pause stays in the menu
- AC-4: The command palette groups results into Chat, Pages, Workflows, Agents, Conversations and Settings, and shows recent items when the query is empty. Proof: test apps/cockpit/src/app/shell-palette-model.test.ts#groups pages, workflows, agents, conversations and settings; test apps/cockpit/src/app/shell-palette-model.test.ts#an empty query shows recent records first; story packages/ui/src/organisms/command-palette.stories.tsx#Recent
- AC-5: Escape or a click outside closes a popover, and focus returns to its trigger. Proof: story packages/ui/src/organisms/account-menu.stories.tsx#EscapeReturnsFocus; story packages/ui/src/organisms/command-palette.stories.tsx#EscapeCloses
- AC-6: Every page except the chat shows the chat dock, and sending from it opens the chat with the page context such as `@workflow`. Proof: journey chat-first-07-chat-dock-and-form-make-same-change; test apps/cockpit/src/app/chat-dock-model.test.ts#shows on every page except the chat; test apps/cockpit/src/app/chat-dock-model.test.ts#sending opens a new conversation with the text and the page context; test apps/cockpit/src/app/chat-dock-journey.test.tsx#sending from a page starts the conversation with the page context
- AC-7: Toasts are announced with `role=status`. Proof: story packages/ui/src/organisms/sonner.stories.tsx#AnnouncedAsStatus
- AC-8: The rail, the hand icon in the header, the inbox title, the app badge and the desktop menu bar show the same number: the rows of the inbox. This owner decision of 2026-12-24 supersedes the collected-only rail count of #1353. Proof: test apps/cockpit/src/app/inbox-counters-journey.test.tsx#title, rail and header show the number of listed rows; test apps/cockpit/src/features/pwa/installation-worker-shell.test.ts#the badge counts the same rows as the inbox; test apps/desktop/src/main/feed-flow.test.ts#the tray counts the same rows as the inbox

## Edge cases

- The routes stay the same; only their place in the rail changes.

## Out of scope

- Theme and branding settings; they stay in Settings.

## Open questions

- None.
