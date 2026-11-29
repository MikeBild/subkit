---
slug: telegram
summary: Connect your private Telegram chat to SubKit.
section: work
order: 22
audience: public
---
## Connect Telegram

Open **Settings → Telegram** and connect your bot with its token. Create a pairing link, open it in your private chat and press **Start**. The link is valid for 15 minutes and can be used once.

You can now send requests and respond to approvals in that chat. Notifications respect your quiet hours. The workspace vault stores the bot token.

To set up from the CLI, use `subkit channels telegram connect --bot-token <token>` and then `subkit channels telegram pair --bot-id <id>`.
