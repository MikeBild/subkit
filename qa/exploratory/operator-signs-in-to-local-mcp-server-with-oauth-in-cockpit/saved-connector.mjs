// Observe the connector through the Cockpit and a second administrator's key.
export async function observeSavedConnector(seen, { signIn, testConnection, readConnector }) {
  const authorization = await signIn();
  seen.test = await testConnection();
  const { status, result } = await readConnector();
  seen.readback = { status, driver: result?.driver ?? null, base_url: result?.base_url ?? null,
    auth_type: result?.auth_type ?? null };
  seen.stored_config = result?.config ?? null;
  return authorization;
}
