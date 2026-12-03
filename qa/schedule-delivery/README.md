# Scheduled failure delivery to the Inbox

Replay on managed Linux with Docker Compose, Node and Chromium.

```sh
npm ci --prefix qa
bash qa/schedule-delivery/run.sh /path/to/empty-output-directory
```

The runner launches the verified v12.1.6 Linux Engine and its Cockpit on loopback. It activates a synthetic dev workflow whose transform fails deterministically. The operator pauses the default Inbox rule in Cockpit under Settings → Notifications → More options → Rules. The schedule continues to run on the actual UTC minute clock. After one failure with the rule paused, the operator resumes the rule and observes the next failure. Independent schedule-occurrence and execution HTTP reads distinguish the two failures. A separate request authenticated as the owner verifies the Inbox delivery by exact execution ID. The final read checks for late or duplicate delivery. The scoped teardown checks containers, volumes and networks.
