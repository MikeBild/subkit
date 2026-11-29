---
slug: telegram
summary: Verbinde deinen privaten Telegram-Chat mit SubKit.
section: work
order: 22
audience: public
---
## Telegram verbinden

Öffne **Einstellungen → Telegram** und verbinde deinen Bot mit seinem Token. Erzeuge einen Kopplungslink, öffne ihn im privaten Chat und tippe auf **Start**. Der Link ist 15 Minuten lang gültig und einmal verwendbar.

In diesem Chat kannst du Anfragen senden und Freigaben erteilen. Benachrichtigungen berücksichtigen deine Ruhezeiten. Der Bot-Token liegt im Tresor deines Arbeitsbereichs.

Für die Einrichtung im Terminal verwendest du `subkit channels telegram connect --bot-token <token>` und anschließend `subkit channels telegram pair --bot-id <id>`.
