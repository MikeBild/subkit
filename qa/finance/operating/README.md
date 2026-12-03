# Operating usage and accounting export

Run on managed Linux with Docker Compose, Node, Chromium, Python 3 and OpenSSL.

```bash
npm --prefix qa ci
bash qa/finance/operating/run.sh /tmp/subkit-operating-usage
```

Use an empty output directory. An optional `QA_USAGE_RELEASE_CACHE` directory supplies the four signed release files. The runner verifies the release manifest and launches the v12.1.6 Linux engine against disposable Postgres and object storage. A loopback OpenAI-compatible provider responds with predetermined token counters. The suite records the provider’s own request journal and uses only signed-engine public interfaces for workflow approval, execution, configuration, reporting, and export. It makes no SQL fixture inserts and sends no requests to a real AI provider. The engine uses UTC so these checks can isolate attribution and monetary reconciliation from the #514 calendar-bucketing behavior.

| Business goal | Independent check |
| --- | --- |
| Allocate usage by workflow | Execute the Alpha and Beta workflows, then reconcile each public workflow filter and the overall total against the provider’s two requests. |
| Explain a total by model and run | Compare the model and execution breakdowns, public run cost detail, and the actual Workflow/Model breakdown in Cockpit. |
| Identify a cost floor | One fixture model has a USD rate while the other contributes calls and token counts with no model price. |
| Correct a rate | Enter an exact replacement rate in Cockpit. Compare the same historical window before and after, then verify the next execution separately. |
| Consume the selected export | Download with Cockpit’s Export control. The filtered window includes the two early calls and excludes the independently journaled later Alpha call. The Python consumer parses token columns, decimal cost, currency, and unpriced fields. |

Known issue boundaries are kept distinct. [#514 UTC bucketing](https://github.com/MikeBild/subkit/issues/514) · [#508 decimal price input](https://github.com/MikeBild/subkit/issues/508) · [Released Usage contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/usage-and-costs.en.md)
