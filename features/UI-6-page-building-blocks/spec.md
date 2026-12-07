# UI-6: Page building blocks after the click dummy

The generic organisms and templates the chat-first pages are built from exist in `packages/ui` with stories for their states: app shell, chat layout, command palette, account menu, collection, flow chain, flow diagram, settings section and chat dock.

Target: Shell; Chat; Collections: Inbox, Workflows, Agents; Settings

## User stories

- As a SubKit developer I want the page building blocks to exist with their states as stories, so that every page is assembled from the same parts.

## Acceptance criteria

- AC-1: The command palette shows the chat entry as its first option. Proof: story packages/ui/src/organisms/command-palette.stories.tsx#ChatFirst
- AC-2: Escape closes the command palette. Proof: story packages/ui/src/organisms/command-palette.stories.tsx#EscapeCloses
- AC-3: Escape closes the account menu and focus returns to its trigger. Proof: story packages/ui/src/organisms/account-menu.stories.tsx#EscapeReturnsFocus
- AC-4: The account menu shows the paused state of notifications with the option to resume. Proof: story packages/ui/src/organisms/account-menu.stories.tsx#Paused
- AC-5: The app shell shows the left rail and the chat dock at the bottom. Proof: story packages/ui/src/templates/app-shell.stories.tsx#Default
- AC-6: The chat layout collapses the conversation list and the details panel, and the conversation column stays visible. Proof: story packages/ui/src/templates/chat-layout.stories.tsx#Collapse
- AC-7: A collection search without matches shows an empty result with a way to reset the filter. Proof: story packages/ui/src/organisms/collection.stories.tsx#SearchWithoutMatch
- AC-8: Selecting several collection items shows the bulk bar with the selected count. Proof: story packages/ui/src/organisms/collection.stories.tsx#BulkSelection
- AC-9: A collapsed collection group hides its items and shows its count. Proof: story packages/ui/src/organisms/collection.stories.tsx#CollapseGroup
- AC-10: A long flow chain is displayed on one line. Proof: story packages/ui/src/molecules/flow-chain.stories.tsx#LongChainStaysOnOneLine
- AC-11: A flow chain step shows its full text in a tooltip. Proof: story packages/ui/src/molecules/flow-chain.stories.tsx#TooltipShowsFullText
- AC-12: The flow diagram shows an agent flow from trigger to result. Proof: story packages/ui/src/organisms/flow-diagram.stories.tsx#AgentFlow
- AC-13: A settings section shows a table with an entity icon in the first column. Proof: story packages/ui/src/organisms/settings-section.stories.tsx#Table
- AC-14: Enter in the chat dock sends the typed text with its screen context. Proof: story packages/ui/src/molecules/chat-dock.stories.tsx#SubmitWithEnter

## Edge cases

- At 390 pixels width the app shell and the chat layout keep the conversation column usable.

## Out of scope

- Wiring the building blocks to engine data; see UI-16 to UI-23.

## Open questions

- None.
