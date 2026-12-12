export const expected = 'The signed CLI links to exactly one new review conversation whose independently saved scope contains exactly the two selected note IDs and excludes the third.';

export function reviewVerdict(actual) {
  let valid = false;
  try {
    const url = new URL(actual.receipt.conversation_url);
    const id = url.pathname.split('/').at(-1);
    const added = actual.after.filter(id => !actual.before.includes(id));
    valid = actual.exit === 0 && url.origin === actual.base && url.pathname === '/cockpit/chat/' + id &&
      added.length === 1 && added[0] === id && actual.selected.length === 2 &&
      new Set(actual.selected).size === 2 && Array.isArray(actual.saved) &&
      JSON.stringify([...actual.saved].sort()) === JSON.stringify([...actual.selected].sort()) &&
      !actual.saved.includes(actual.excluded);
  } catch {}
  return { status: valid ? 'passed' : 'failed', expected, actual };
}

export async function exerciseReview({ request, cli }) {
  const notes = [];
  for (const title of ['North dispatch', 'Unselected dispatch', 'South dispatch']) {
    notes.push(await request('/v1/intake/items', 'POST', {
      title, body: 'Synthetic dispatch observation: ' + title, category: 'dispatch',
      captured_at: new Date().toISOString(), client_request_id: crypto.randomUUID(),
    }));
  }
  if (new Set(notes.map(note => note.id)).size !== 3 || notes.some(note => !note.id))
    throw new Error('Fixture did not create three distinct notes');
  const selected = [notes[0].id, notes[2].id];
  const list = async () => (await request('/v1/conversations?owner=me')).items.map(item => item.id);
  const before = await list();
  const command = await cli(['intake', 'review', '--items', selected.join(','), '--lang', 'en', '--json']);
  let receipt = null;
  try { receipt = JSON.parse(command.stdout); } catch {}
  const actual = { ...command, receipt, selected, excluded: notes[1].id, before, after: await list(), saved: null };
  let linked;
  try {
    const url = new URL(receipt.conversation_url);
    if (url.origin === command.base && /^\/cockpit\/chat\/[^/]+$/.test(url.pathname)) linked = url.pathname.split('/').at(-1);
  } catch {}
  if (linked) {
    const persisted = await request('/v1/conversations/' + encodeURIComponent(linked));
    actual.saved = persisted.draft?.session?.intake_item_ids ?? null;
  }
  return reviewVerdict(actual);
}
