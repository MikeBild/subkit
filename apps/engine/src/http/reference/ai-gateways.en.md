---
slug: ai-gateways
title: AI gateways
summary: Connect a workspace to a compatible gateway and attach chargeback headers to its requests.
section: reference
order: 12
audience: public
---

## Connect the gateway

Open **Settings → AI access** and add the gateway as a connection. Select its protocol, enter the endpoint provided by your administrator and supply its key if required. List its models, test the one you intend to use and assign it to a role. You can also use `subkit ai connections list --json` to find the saved connection ID.

If your gateway is LiteLLM Proxy or Bifrost, pick it by name in the list. SubKit then recognizes it at any address and shows price estimates for models it knows. Under **Other (OpenAI-compatible)** it shows no prices.

## Attribute requests to a workspace

In the workspace settings, set `llm.cost_center` to the value your gateway expects. Under `llm.gateway_headers`, use the saved connection ID as the key and supply its metadata headers. For example, set `x-team` to `{workspace}` and `x-cost-center` to `{cost_center}`. These headers go to that connection when SubKit requests models, tests capabilities or runs a chat.

The available placeholders are `{workspace}`, `{run_id}`, `{workflow}`, `{user}` and `{cost_center}`. A header that refers to an unavailable value is omitted. Keep provider credentials in the connection’s API key field. Authentication and transport headers are reserved.

## Export usage by region

When adding a connection from the CLI, pass the deployment region confirmed by your provider with `--region`, for example `--region eu-central-1`. Open **Usage** and export the reporting period as CSV. The export includes the connection ID and the recorded region for each group of calls. Historical calls without a recorded region leave the field empty.

## Connect to a gateway with a client certificate

When creating or updating an HTTPS connection through the API, set `transport.ca_pem` to the certificate authority used by your gateway. For mutual TLS, also supply `transport.client.certificate_pem` and `transport.client.key_pem`. The private key must match the certificate.

SubKit encrypts the values in the workspace. The API returns connection metadata. When changing the server URL, supply the TLS credentials again or explicitly clear them. An update containing `{"transport":{}}` removes all TLS credentials for that connection. Omitting `transport` preserves them.
