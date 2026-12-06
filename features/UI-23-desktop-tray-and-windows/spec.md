# UI-23: Desktop tray and windows

The desktop tray shows the connection state and inbox count and offers open, capture, pause, settings and quit. The desktop windows use the same `@ui` components and tokens as the Cockpit.

Target: Desktop

## User stories

- As a desktop user I want to capture something from the tray, so that it lands in the inbox without opening the Cockpit.

## Acceptance criteria

- AC-1: The tray menu shows the connection state, the inbox count, and the entries open, capture, pause, settings and quit.
- AC-2: A capture from the tray appears in the inbox and opens in the chat. Proof: journey chat-first-11-tray-capture-to-inbox-to-chat
- AC-3: A capture while offline is queued and appears in the inbox after reconnecting. Proof: journey chat-first-11-tray-capture-offline-queued
- AC-4: "Report a problem" in the tray opens the support card in the chat. Proof: journey chat-first-13-desktop-tray-report-problem
- AC-5: The desktop windows render with the same `@ui` tokens as the Cockpit, and the Swift fixtures in `qa/desktop` list the new entries.

## Edge cases

- With the engine stopped, the tray shows the disconnected state and capture still queues.

## Out of scope

- A native desktop chat window.

## Open questions

- None.
