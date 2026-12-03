# Read and copy a long Cockpit knowledge source

Run on managed Linux with Docker Compose, Node, Playwright and Chromium.

```bash
npm ci --prefix qa
bash qa/task-budget/run.sh /path/to/empty-output-directory runbook-reading
```

The replay seeds one synthetic runbook and a two-heading control through the
released knowledge API. A separately invited member uses released Cockpit
Contents and View controls. Chromium permission is scoped to the disposable
loopback origin so the genuine copy action can be read through the clipboard.
The member's independent source HTTP read supplies the comparison bytes.
The routine records heading IDs, visible next text, scroll offsets and
focus. The tilde-fence Contents assertion stays red on v12.1.6. Raw Markdown
and the clipboard are verified independently of that navigation defect.
