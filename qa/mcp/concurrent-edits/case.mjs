import { isDeepStrictEqual } from 'node:util';

// Stable stored metadata exposed by both detail channels. Exclude runtime health,
// timestamps and description provenance, which the requested description may change.
export function expectedFields(created, name, description) {
  const fields = ['id', 'tenant_id', 'slug', 'driver', 'environment', 'auth_type', 'base_url',
    'dsn', 'config', 'operator_quirks', 'category', 'category_source', 'template_slug',
    'template_name', 'template_source', 'template_version', 'template_snapshot', 'enabled'];
  return { ...Object.fromEntries(fields.map(field => [field, created[field]])),
    display_name: name, description };
}

export function differences(observed, expected) {
  const channels = { http: observed.http.result, mcp: (observed.mcp.data ?? observed.mcp).connector };
  return Object.entries(channels).flatMap(([channel, value]) =>
    Object.entries(expected).flatMap(([field, baseline]) =>
      isDeepStrictEqual(value?.[field], baseline) ? [] :
        [{ channel, field, expected: baseline, actual: value?.[field] ?? null }]));
}

export function evaluate(observed, expected) {
  return observed.edits.length === 2 && observed.edits.every(reply => reply.status === 200) &&
    observed.http.status === 200 &&
    observed.mcp.protocol_error === false && observed.mcp.ok !== false && differences(observed, expected).length === 0 ? 'passed' : 'failed';
}

export async function observe(ports, expected) {
  const edits = await Promise.all([
    ports.edit(0, { name: expected.display_name }),
    ports.edit(1, { description: expected.description }),
  ]);
  const [http, mcp] = await Promise.all([ports.http(), ports.mcp()]);
  return { edits, http, mcp };
}
