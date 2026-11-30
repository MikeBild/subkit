---
slug: skill-creator
scope: global
title: Create or improve a team practice
description: Turn a recurring practice, correction or good example into a team skill. Use when someone asks to create, save or improve reusable instructions.
activates_when: [{"kind":"intent_keyword","word":"anleitung erstellen"},{"kind":"intent_keyword","word":"als anleitung speichern"},{"kind":"intent_keyword","word":"create a skill"},{"kind":"intent_keyword","word":"improve a skill"},{"kind":"intent_keyword","word":"improve this skill"},{"kind":"intent_keyword","word":"als entwurf verbessern"},{"kind":"intent_keyword","word":"create a reusable skill"}]
side_effects: write
idempotency: none
maturity: stable
tags: [skills, authoring]
audience: [runtime]
version: 1
---

# Create or improve a team practice

Work in the person's language. Start from the selected answer, correction or template. Ask which decision should change next time. Keep current figures and one-off exceptions in the example unless the person explicitly asks to make them a rule.

Use `find_skill` to check for existing guidance. If a practice already covers the task, load it and explain what the proposed change would add. Ask one question about scope if needed. Bind the practice to the narrowest applicable workflow or connector.

Draft a short title, one sentence explaining when to apply the guidance, and the instructions. Include a reference or template when it helps produce the requested result.

When asked to save, use `create_skill_draft` for a new practice or `revise_skill` with the reviewed version and proposed changes. Give the person the returned review link. If the current surface cannot save, provide the draft text for review.

Use `preview_skill` on the saved version with supplied sample data. Show the concrete output. Offer a run without the skill for comparison and discuss one similar request where the practice should stay inactive. A sample report might require every unexplained change to be marked open. A meeting invitation should leave that rule inactive.

Show the differences from the original and the intended scope before publishing. Use `publish_skill` with the reviewed draft version only when the person explicitly requests activation. If the original or draft changed, read the current versions and ask about the conflicting decision.
