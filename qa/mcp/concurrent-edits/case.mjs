export function evaluate(observed, expected) {
  const matches = value => value?.display_name === expected.display_name && value?.description === expected.description;
  return observed.edits.length === 2 && observed.edits.every(reply => reply.status === 200) &&
    observed.http.status === 200 && matches(observed.http.result) &&
    observed.mcp.protocol_error === false && observed.mcp.ok !== false && matches((observed.mcp.data ?? observed.mcp).connector) ? 'passed' : 'failed';
}

export async function observe(ports, expected) {
  const edits = await Promise.all([
    ports.edit(0, { name: expected.display_name }),
    ports.edit(1, { description: expected.description }),
  ]);
  const [http, mcp] = await Promise.all([ports.http(), ports.mcp()]);
  return { edits, http, mcp };
}
