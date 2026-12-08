# UI-20: Agents: collection and detail

The agents page lists every agent with its flow and 14-day bars. The detail shows trigger, agent goal, the services it uses and its result, and the permission to start on its own.

Target: Collections: Inbox, Workflows, Agents

## User stories

- As a workspace member I want to see what an agent does and what it may use, so that I can allow it to start on its own.

## Acceptance criteria

- AC-1: The agents collection shows each agent as a tile with its flow chain, 14-day bars and time. Proof: test apps/cockpit/src/pages/agents-page.test.tsx#shows each agent as a tile with its chain, bars and the reason on its state pill
- AC-2: The detail shows the flow trigger, agent with its goal, the service icons it uses and its result, plus the 14-day bars. Proof: test apps/cockpit/src/pages/tasks-pages.test.tsx#shows trigger, goal, uses and inbox
- AC-3: The detail offers "Start on its own? Allow", and allowing it shows the agent as allowed to start on its own. Proof: test apps/cockpit/src/pages/tasks-pages.test.tsx#asks to allow starting alone; test apps/cockpit/src/pages/tasks-pages.test.tsx#an allowed agent shows that it starts on its own
- AC-4: A failed agent run offers "Discuss in chat", and after the repair the next run is shown as successful. Proof: journey chat-first-03-agent-failed-run-repaired-in-chat
- AC-5: A declined permission keeps the run stopped and shows the declined state. Proof: journey chat-first-03-agent-permission-declined-run-stays-stopped
- AC-6: A fourth group "Planned" holds ready, scheduled and sleeping agents with its own filter and badge; only an agent whose run is running counts as running, and completed or aborted agents are planned. Proof: test apps/cockpit/src/features/tasks/model/agent-collection.test.ts#only a task whose run is actually running counts as running; test apps/cockpit/src/features/tasks/model/agent-collection.test.ts#each chip counts exactly its group and the chips add up to all; test apps/cockpit/src/pages/agents-page.test.tsx#planned agents get their own filter and badge, apart from the one that runs
- AC-7: An agent with a one-time start shows its date and time in the person's time zone instead of "on event". Proof: test apps/cockpit/src/features/tasks/model/agent-collection.test.ts#a one-time start shows its date and time in the person's time zone
- AC-8: The planned group, filter and badge show "Geplant" in German and "Planned" in English, and the language switch changes both. Proof: test apps/cockpit/src/features/tasks/model/agent-collection.test.ts#speaks English when the language switches
- AC-9: Each group has its own story, and each story shows only the agents of that group. Proof: story apps/cockpit/src/features/tasks/ui/agent-collection.stories.tsx#Needs; story apps/cockpit/src/features/tasks/ui/agent-collection.stories.tsx#Running; story apps/cockpit/src/features/tasks/ui/agent-collection.stories.tsx#Planned; story apps/cockpit/src/features/tasks/ui/agent-collection.stories.tsx#Paused

## Edge cases

- An agent without runs shows empty bars and no success rate.
- Without planned agents the planned group and its filter are hidden.

## Out of scope

- Creating agents outside the chat.

## Open questions

- None.
