# PROJ-5: A handover waits without a clock

When SubKit cannot go on without the person, the turn ends with one card in the chat. The card says what to do and why, shows the live page on request and waits. Nothing runs, blocks or expires while it waits. Today the handover is a running device step with a limit of five minutes that keeps the turn and the device queue busy.

## User stories

- As a person I want to read what SubKit needs from me and why, so that I can decide whether I want to do it.
- As a person who comes back an hour later I want the card to be still there, so that my task is not lost.
- As a person who does not want to sign in I want to continue without it, so that I still get a result.

## Acceptance criteria

- AC-1: `browser_handover` ends the turn with a card: the reason, the website, “Open page”, “Done, continue”, “Skip this step” and “Stop”. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#the turn pauses with the reason and three answers, and the device stays free; story apps/cockpit/src/features/chat/ui/handover-card.stories.tsx#Waiting; test tests/e2e/browser-handover.e2e.test.ts#the German card stops the step, and only that reads as stopped
- AC-2: In a chat the card has no deadline shorter than that of every open question, seven days. After 60 minutes “Done, continue” still resumes the task. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#a chat has no time limit: after an hour the card still waits and can be answered
- AC-3: In a task run the wait ends five minutes before the deadline of the run, so that an answer is still possible. The answer then names the time limit and the open step, never a stop by the person. Proof: test apps/engine/src/conversations/tests/handover-task-run.integration.test.ts#ends the wait before its own time limit, names it and goes on
- AC-4: While the card waits and no page is open, another chat can use the browser and the apps of the same device. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#another chat uses the same device while the card waits; test tests/e2e/browser-handover.e2e.test.ts#the person signs in on the card
- AC-5: “Open page” shows the live page with the rules of PROJ-4. Closing the panel or losing the connection leaves the card waiting, and the page can be opened again. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#open, close and open again; test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#the end of the page on the device does not answer the card; test tests/e2e/browser-handover.e2e.test.ts#the person signs in on the card
- AC-6: “Done, continue” resumes with `handed_back`. SubKit takes a new snapshot first and checks what the person did, if anything. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#“Done, continue” lets the model look at the page again; test tests/e2e/browser-handover.e2e.test.ts#the person signs in on the card
- AC-7: “Skip this step” resumes with `continue_without`. SubKit finishes what is possible, says what stays open and does not hand over for the same website again in this task. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#“Skip this step” is not asked again for the same website; test tests/e2e/browser-handover.e2e.test.ts#skipping the step goes on without a sign-in
- AC-8: A chat message settles the card with `answered`, and SubKit continues from what the person wrote. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#a chat message answers the card and the same turn goes on with it; test tests/e2e/browser-handover.e2e.test.ts#a chat message answers the card and the work goes on with it
- AC-9: “Stop” ends the task with `stopped`. No other way to end reports a stop. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#only “Stop” is reported as a stop; test tests/e2e/browser-handover.e2e.test.ts#the German card stops the step, and only that reads as stopped
- AC-10: The tab stays open while the card waits. When the browser was closed meanwhile, “Open page” opens the last address again and the card says that entries on the page are gone. Proof: test apps/desktop/src/runner/browser/tabs.test.ts#a browser that was closed meanwhile gets the last address again; story apps/cockpit/src/features/chat/ui/handover-card.stories.tsx#AfterLongWait
- AC-11: Attention items and notifications count waiting cards, and disappear when the card is settled. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#counts the waiting card, links to the chat and drops it once answered; test apps/desktop/src/shared/attention-handover.test.ts#stays quiet when the card waits without a deadline
- AC-12: Only the person who owns the conversation and the device can open the page or settle the card. Others receive 403 or 404. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#nobody else can answer it; test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#another person gets 404, a person without the Cockpit 403
- AC-13: With an older SubKit Desktop the card works too, because “Open page” sends the same `browser.handover` command as before. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#open, close and open again
- AC-14: `computer_handover` waits in the same way, without a live page. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#the app handover waits the same way and has no live page
- AC-15: Without a page that was opened in this task nothing is handed over. SubKit is told to open the page first, or to say what stops it. Proof: test apps/engine/src/conversations/tools/device-tools/handover.integration.test.ts#without an open page there is nothing to hand over

## Design

| Part | Decision |
|---|---|
| Waiting | A question to the person (`ask_user_choice`) with the kind `device_handover`. It pauses and resumes the turn like every question. It is not a permission: settling it allows no later step. |
| Live page | A `browser.handover` command exists only while a viewer has the page open. The device works through its queue one by one, so a command that stays open would block every other chat. The end of the command never settles the card. `POST …/takeover/open` creates it for at most 30 minutes, `POST …/takeover/close` ends it, and so does a viewer that is gone for 15 seconds. The command uses the websites allowed for this chat, not those of the step that ran last. |
| Outcome | `handed_back`, `continue_without`, `answered`, `stopped`, and `time_limit` for task runs. The model receives the outcome, never page content. |
| Typed text | What the person typed stays protected after every viewer session, not only after the last one (PROJ-4 AC-12). |

## Security

- Every rule of PROJ-4 stays: sealed messages, one viewer, the check on every request and the closed local image stream.
- A card grants nothing. Buying, sending and signing in with the vault keep their own confirmations.
- The reason comes from the model and may repeat page text. It is shown as plain text without links.

## Edge cases

- Two handovers in one task: the second replaces the first only after the first is settled.
- The device is offline: the card waits, and “Open page” says that the device is not reachable.
- The engine restarts: the card is stored and waits on.

## Out of scope

- Sign-ins that stay across chats: PROJ-6.

## Open questions

- None.
