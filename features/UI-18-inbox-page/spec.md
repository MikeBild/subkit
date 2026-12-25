# UI-18: Inbox page

The inbox is a collection of approvals, questions, errors, support requests, results and collected items, with a "Needs you" strip, grouping by kind or day, and bulk actions.

Target: Collections: Inbox, Workflows, Agents

## User stories

- As a workspace member I want to see first what needs me, so that nothing waits on me unnoticed.
- As a workspace member I want to clear many inbox items at once, so that the inbox stays short.

## Acceptance criteria

- AC-1: The header shows "Inbox" with the item count and the "Archive" action. Proof: test apps/cockpit/src/pages/inbox-pages.test.tsx#shows the heading, archive, kind icons in circles
- AC-2: Each item shows its kind icon in a coloured circle: approval shield, question help, error alert, support buoy, result chart, collected bookmark. Proof: test apps/cockpit/src/pages/inbox-pages.test.tsx#shows the heading, archive, kind icons in circles
- AC-3: The "Needs you" strip above the list shows every item that waits for the person with its reason, whatever the filter.
- AC-4: Groups show 8 items first and "+ n" for the rest, and grouping switches between kind, day and none. Proof: test apps/cockpit/src/pages/inbox-pages.test.tsx#days group today, yesterday, this week and older; story packages/ui/src/organisms/collection.stories.tsx#FilterAndMore
- AC-5: Selecting items shows a sticky bar with done, show again tomorrow and clear selection, and "done" removes the items from the list. Proof: story packages/ui/src/organisms/collection.stories.tsx#BulkSelection; journey chat-first-05-many-items-search-filter-group-bulk
- AC-6: A filter without matches shows an empty result with a reset action. Proof: story packages/ui/src/organisms/collection.stories.tsx#ResetFilter; journey chat-first-05-filter-without-matches-offers-reset
- AC-7: Clips from one source are bundled into one item with their count. Proof: test apps/cockpit/src/pages/inbox-pages.test.tsx#clips from one source are bundled into one item with their count
- AC-8: A tray capture appears in the inbox and opens in the chat. Proof: journey chat-first-11-tray-capture-to-inbox-to-chat
- AC-9: A changed intake item refreshes the inbox list and the attention count shown in the navigation without a reload. Proof: test apps/cockpit/src/app/live-events.test.ts#an intake item change refreshes the inbox and the attention badge
- AC-10: "Done" hides an open entry for this person on every device until something about it changes, and the archive shows it again. Proof: test apps/cockpit/src/app/inbox-counters-journey.test.tsx#done is kept on the server and can be taken back; test apps/engine/src/attention-snoozes/snooze.int.test.ts#hides it for this person until it is held anew
- AC-11: "Show again tomorrow" is offered only for entries the server can hide, and a refused action brings the entry and the count back. Proof: test apps/cockpit/src/app/inbox-counters-journey.test.tsx#a refused done brings the entry and the count back

## Edge cases

- After navigating back, the URL restores the search, filter and grouping.

## Out of scope

- None.

## Open questions

- None.
