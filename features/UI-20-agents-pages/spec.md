# UI-20: Agents: collection and detail

The agents page lists every agent with its flow and 14-day bars. The detail shows trigger, agent goal, the services it uses and its result, and the permission to start on its own.

Target: Collections: Inbox, Workflows, Agents

## User stories

- As a workspace member I want to see what an agent does and what it may use, so that I can allow it to start on its own.

## Acceptance criteria

- AC-1: The agents collection shows each agent as a tile with its flow chain, 14-day bars and time. Proof: test apps/cockpit/src/pages/tasks-pages.test.tsx#shows each agent as a tile with its chain, bars and a needs strip with the reason
- AC-2: The detail shows the flow trigger, agent with its goal, the service icons it uses and its result, plus the 14-day bars. Proof: test apps/cockpit/src/pages/tasks-pages.test.tsx#shows trigger, goal, uses and inbox
- AC-3: The detail offers "Start on its own? Allow", and allowing it shows the agent as allowed to start on its own. Proof: test apps/cockpit/src/pages/tasks-pages.test.tsx#asks to allow starting alone; test apps/cockpit/src/pages/tasks-pages.test.tsx#an allowed agent shows that it starts on its own
- AC-4: A failed agent run offers "Discuss in chat", and after the repair the next run is shown as successful. Proof: journey chat-first-03-agent-failed-run-repaired-in-chat
- AC-5: A declined permission keeps the run stopped and shows the declined state. Proof: journey chat-first-03-agent-permission-declined-run-stays-stopped

## Edge cases

- An agent without runs shows empty bars and no success rate.

## Out of scope

- Creating agents outside the chat.

## Open questions

- None.
