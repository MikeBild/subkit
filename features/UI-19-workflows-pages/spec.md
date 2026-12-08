# UI-19: Workflows: collection and detail

The workflows page lists every workflow as a tile or row with its flow chain and 14-day bars. The detail shows the large flow diagram, the run history and the latest result as a table.

Target: Collections: Inbox, Workflows, Agents

## User stories

- As a workspace member I want to see at a glance which workflows run and which fail, so that I fix the right one.
- As a workspace member I want to change a workflow either in the chat or in the form, so that I can choose the faster path for me.

## Acceptance criteria

- AC-1: The header shows "Workflows" with the count and "+ New", which starts in the chat. Proof: test apps/cockpit/src/pages/workflows-pages.test.tsx#shows the count, + Neu, chips with counts
- AC-2: The toolbar shows a search field, filter chips with counts, grouping by category, state or none, and a list and tiles toggle. Proof: test apps/cockpit/src/pages/workflows-pages.test.tsx#shows the count, + Neu, chips with counts; story packages/ui/src/organisms/collection.stories.tsx#Rows
- AC-3: A tile shows the title, the flow chain, 14-day bars and the time, and shows the state only when it deviates. Proof: test apps/cockpit/src/pages/workflows-pages.test.tsx#tiles with chains and bars; test apps/cockpit/src/pages/workflows-pages.test.tsx#a failing workflow carries its reason on the state pill, without a separate strip; test apps/cockpit/src/pages/workflows-pages.test.tsx#while loading it shows placeholder tiles instead of an empty list or a zero count
- AC-4: Groups show 6 items first and "+ n" for the rest. Proof: story packages/ui/src/organisms/collection.stories.tsx#FilterAndMore
- AC-5: The detail shows the flow diagram with effect and average duration per step, the run history with runs, success rate and average duration, the latest result as a table, and the actions "Run" and "Change". Proof: test apps/cockpit/src/pages/workflows-pages.test.tsx#shows the flow diagram, run history, latest result and the two actions; story apps/cockpit/src/features/workflows/ui/workflow-detail.stories.tsx#Default; story packages/ui/src/organisms/run-history.stories.tsx#Default
- AC-6: A change made through the chat dock and the same change made through the form produce the same saved workflow. Proof: journey chat-first-07-chat-dock-and-form-make-same-change
- AC-7: A form error keeps the input and offers to continue in the chat. Proof: journey chat-first-07-form-error-keeps-input-and-offers-chat

## Edge cases

- With 40 workflows, search, filter and grouping keep the URL in sync, and navigating back restores them.
- "Run" on a version that was confirmed at its final run starts without a card; read-only workflows included (#1170).
- A version whose effects grow beyond the confirmed ones, for example a new write target, asks once again before it writes there.
- A workflow turned on with "Turn on in production" shows no second run card, and its schedule runs on the same grant; target 14.11.1.

## Out of scope

- Editing steps inside the flow diagram.

## Open questions

- None.
