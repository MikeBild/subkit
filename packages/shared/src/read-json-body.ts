export async function readJsonBody(body: { json(): Promise<unknown> }): Promise<unknown> {
  try {
    return await body.json();
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}
