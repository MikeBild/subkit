# UI-22: Settings in the order of the click dummy

Settings follow the navigation of the click dummy, use rows, tables, charts and actions with entity icons, and edit notes, skills, library and files with the one markdown editor.

Target: Settings

## User stories

- As a workspace admin I want settings grouped by what I want to do, so that I find a setting without searching.
- As a workspace member I want to edit a note with a preview and use it in the chat, so that knowledge stays in one place.
- As a workspace admin I want a workspace approval rule to confirm the final runs it covers, so that routine creations need no click.

## Acceptance criteria

- AC-1: The settings navigation shows, in this order, Connections, You, Knowledge, Team and costs, Workspace, For developers and Help, each with an icon. Proof: test apps/cockpit/src/pages/settings-personal.pages.test.tsx#lists every area it may open in the click-dummy's order and opens general; test apps/cockpit/src/features/settings/model/settings-areas.test.ts#old area links open their new place and the vault leaves settings; story apps/cockpit/src/features/settings/ui/settings-shell.stories.tsx#Admin; story packages/ui/src/templates/settings-layout.stories.tsx#Compact
- AC-2: Tables show the entity icon in the first column and a state dot, and the tables for connectors, skills, library and API keys show a 14-day usage column. Proof: test apps/cockpit/src/features/connectors/connectors-page.test.tsx#UI-22 AC-2: each connector row leads with its entity icon, shows a status dot and 14 days of real usage; test apps/cockpit/src/features/knowledge/screens.test.tsx#the skills list hides creation without skill:write; story apps/cockpit/src/features/knowledge/ui/sources-list.stories.tsx#Default
- AC-3: The AI and models section shows each role with an icon, and the model select lists only models whose capability matches the role. Proof: journey chat-first-09-settings-role-models-reconnect-revoke
- AC-4: Assigning a model without the capability shows the rejection. Proof: journey chat-first-09-role-without-capability-refused
- AC-5: The markdown editor offers Edit, Split and Preview, a format toolbar, a live preview with the chat renderer, a word count and save. Proof: journey chat-first-08-note-edit-preview-use-in-chat
- AC-6: A rejected upload keeps the draft text in the editor. Proof: journey chat-first-08-refused-upload-keeps-draft
- AC-7: A workspace approval rule saved in the settings confirms a final-run card whose effects it all covers, and the card shows the name of the rule (#1170). Proof: journey chat-first-16-workspace-rule-confirms-the-final-run
- AC-8: A workspace approval rule that misses one effect of a workflow leaves its final-run card open for one human confirmation (#1170). Proof: journey chat-first-16-rule-that-misses-an-effect-keeps-the-card-open

## Edge cases

- A setting that only an admin may change shows as read-only for a member.

## Out of scope

- New settings that the dummy does not show.

## Open questions

- None.
