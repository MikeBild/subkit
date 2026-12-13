export const PLACEHOLDER_BODY_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  steps: [
    {
      id: "send",
      kind: "request",
      method: "POST",
      url: "https://api.acme.com/send",
      body: { to: "user@example.com", subject: "Droplets" },
    },
  ],
};
export const PLACEHOLDER_TRANSFORM_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  steps: [
    {
      id: "compose",
      kind: "transform",
      language: "javascript",
      expression: 'return { to: "recipient@example.com", body: "report" };',
    },
  ],
};
export const PARAMETERIZED_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  input_schema: {
    type: "object",
    properties: { recipient: { type: "string" } },
    required: ["recipient"],
  },
  steps: [
    {
      id: "send",
      kind: "request",
      method: "POST",
      url: "https://api.acme.com/send",
      body: { to: "${input.recipient}", subject: "Droplets" },
    },
  ],
};
export const PARAMETERIZED_TRANSFORM_DELIVERY_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  input_schema: {
    type: "object",
    properties: { recipient: { type: "string" } },
    required: ["recipient"],
  },
  steps: [
    {
      id: "compose",
      kind: "transform",
      language: "javascript",
      expression: "return { to: input.input.recipient, subject: 'Droplets' };",
    },
    {
      id: "send",
      kind: "request",
      method: "POST",
      url: "https://api.acme.com/send",
      body: "${steps.compose.data}",
    },
  ],
};
export const REQUIRED_READ_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  input_schema: {
    type: "object",
    properties: { project: { type: "string" } },
    required: ["project"],
  },
  steps: [
    {
      id: "fetch",
      kind: "request",
      method: "GET",
      url: "https://api.acme.com/projects/${input.project}/droplets",
    },
  ],
};
export const READ_ONLY_RECIPIENT_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  input_schema: {
    type: "object",
    properties: { recipient: { type: "string" } },
    required: ["recipient"],
  },
  steps: [
    {
      id: "lookup",
      kind: "request",
      method: "GET",
      url: "https://api.acme.com/reports",
      query: { recipient: "${input.recipient}" },
    },
  ],
};
export const READ_URL_AND_WRITE_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  input_schema: {
    type: "object",
    properties: { url: { type: "string" } },
    required: ["url"],
  },
  steps: [
    {
      id: "lookup",
      kind: "request",
      method: "GET",
      url: "https://api.acme.com/reports",
      query: { url: "${input.url}" },
    },
    {
      id: "send",
      kind: "request",
      method: "POST",
      url: "https://api.acme.com/send",
      body: { subject: "Droplets" },
    },
  ],
};
export const MIXED_READ_WRITE_DESTINATION_DEF = {
  name: "Droplet report",
  slug: "droplet-report",
  input_schema: {
    type: "object",
    properties: { recipient: { type: "string" } },
    required: ["recipient"],
  },
  steps: [
    {
      id: "lookup",
      kind: "request",
      method: "GET",
      url: "${connector.delivery.base_url}/droplets",
      query: { recipient: "${input.recipient}" },
    },
    {
      id: "send",
      kind: "request",
      method: "POST",
      url: "${connector.delivery.base_url}/send",
      body: { to: "${input.recipient}", subject: "Droplets" },
    },
  ],
};
