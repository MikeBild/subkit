import assert from 'node:assert/strict';

export async function knowledgeScopeAndDocuments({ run, request, sources, member, editor }) {
  async function ok(method, path, options, status = 200) {
    const response = await request(method, path, options);
    assert.equal(response.status, status, method + ' ' + path + ': ' + (response.data?.code ?? ''));
    return response.data;
  }
  const read = path => ok('GET', path, { key: member });
  const inline = body => ok('POST', sources + '/inline', { body }, 201);
  const bundle = body => ok('POST', sources + '/bundle', { body });
  const ids = async (q, tags, workflow_id) => {
    const query = new URLSearchParams({ q, tags, ...(workflow_id ? { workflow_id } : {}) });
    const { hits } = await read(sources + '/search?' + query);
    return [...new Set(hits.map(hit => hit.knowledge_source_id))].sort();
  };

  await run('knowledge-reader-isolates-search-to-selected-workflow', async () => {
    async function workflow(slug) {
      return ok('POST', '/v1/workflows', { body: {
        name: slug, slug, steps: [{ id: 'sample', kind: 'transform', language: 'javascript', expression: 'return 17;' }],
      } }, 201);
    }
    const east = await workflow('synthetic-east');
    const west = await workflow('synthetic-west');
    const tag = 'routing-handbooks';
    const token = 'terminalhandovermarker';
    const base = { tags: [tag] };
    const shared = await inline({ ...base, name: 'Shared terminal handbook', content: token });
    const first = await inline({ ...base, name: 'East terminal handbook', content: token,
      scope: 'workflow', workflow_id: east.id });
    const second = await inline({ ...base, name: 'West terminal handbook', content: token,
      scope: 'workflow', workflow_id: west.id });
    assert.equal((await read(sources + '/' + first.id)).workflow_id, east.id);
    assert.equal((await read(sources + '/' + second.id)).workflow_id, west.id);
    assert.deepEqual(await ids(token, tag, east.id), [shared.id, first.id].sort());
    assert.deepEqual(await ids(token, tag, west.id), [shared.id, second.id].sort());
  });

  await run('knowledge-reader-pages-chunks-within-a-selected-document', async () => {
    const selected = 'manuals/Triage.md';
    const sibling = 'manuals/Dispatch.md';
    const content = Array.from({ length: 15 }, (_, i) =>
      '## Checkpoint ' + i + '\n\n' + ('Triage checkpoint ' + i + ' uses a synthetic inventory marker. ').repeat(25)).join('\n\n');
    const fixture = await bundle({ name: 'Synthetic triage bundle',
      files: [{ path: selected, content }, { path: sibling, content: 'Synthetic dispatch document.' }] });
    const parent = sources + '/' + fixture.knowledge_source.id;
    const original = await read(parent + '/content');
    const selectedPath = original.documents.find(entry => entry.content.includes('Checkpoint 14')).path;
    const siblingPath = original.documents.find(entry => entry.content.includes('dispatch document')).path;
    const all = (await read(parent + '/chunks?limit=200')).items;
    const expected = all.filter(chunk => chunk.path === selectedPath);
    assert.ok(all.some(chunk => chunk.path === siblingPath));
    assert.ok(expected.length > 0);
    const unfiltered = [];
    for (let offset = 0; offset <= all.length; offset++) {
      const page = await ok('GET', parent + '/chunks?limit=1&offset=' + offset, { key: editor });
      assert.deepEqual(page.items, all.slice(offset, offset + 1));
      unfiltered.push(...page.items);
    }
    assert.deepEqual(unfiltered, all);
    assert.equal(expected.map(chunk => chunk.content).join(''), content);
    const actual = [];
    for (let offset = 0; offset <= expected.length; offset++) {
      const query = new URLSearchParams({ path: selectedPath, limit: '1', offset: String(offset) });
      const page = await ok('GET', parent + '/chunks?' + query, { key: editor });
      assert.equal(page.knowledge_source_id, fixture.knowledge_source.id);
      assert.deepEqual(page.items, expected.slice(offset, offset + 1));
      actual.push(...page.items);
    }
    assert.deepEqual(actual, expected);
    assert.equal(new Set(actual.map(chunk => chunk.ordinal)).size, actual.length);
  });

  await run('knowledge-curator-appends-a-new-document-without-replacing-the-original', async () => {
    const tag = 'dispatch-appendix';
    const original = 'copperdispatchmarker';
    const newText = 'quartzdispatchmarker';
    const fixture = await bundle({ name: 'Synthetic dispatch handbook', tags: [tag],
      files: [{ path: 'dispatch.md', content: original }] });
    const id = fixture.knowledge_source.id;
    const parent = sources + '/' + id;
    const before = await read(parent + '/content');
    const updated = await ok('POST', parent + '/documents', { body: {
      expected_version: before.version, path: 'appendix.md', content: newText,
    } }, 201);
    const after = await read(parent + '/content');
    assert.equal(updated.knowledge_source_id, id);
    assert.notEqual(after.version, before.version);
    assert.equal(after.version, updated.version);
    assert.deepEqual(after.documents.toSorted((a, b) => a.path.localeCompare(b.path)), [
      { path: updated.path, content: newText }, before.documents[0],
    ]);
    assert.deepEqual(await ids(original, tag), [id]);
    assert.deepEqual(await ids(newText, tag), [id]);
  });

  await run('knowledge-curator-recovers-from-duplicate-inline-source-slug', async () => {
    const tag = 'inventory-inline';
    const slug = 'inventory-runbook';
    const original = await inline({ name: 'Synthetic inventory guide', slug,
      content: 'firstinventorymarker', tags: [tag] });
    const addition = { name: 'Synthetic delivery guide', slug,
      content: 'secondinventorymarker', tags: [tag] };
    const before = await ids('firstinventorymarker', tag);
    const rejected = await request('POST', sources + '/inline', { body: addition });
    const after = await ids('firstinventorymarker', tag);
    assert.deepEqual(before, [original.id]);
    assert.deepEqual(after, before);
    const persisted = await read(sources + '/' + original.id + '/content');
    const siblings = await read(sources + '?q=' + encodeURIComponent('Synthetic delivery guide'));
    const retry = await inline({ ...addition, slug: 'delivery-runbook' });
    const current = await read(sources + '/' + retry.id + '/content');
    assert.equal(rejected.status, 409);
    assert.equal(rejected.data.code, 'conflict');
    assert.equal(persisted.documents[0].content, 'firstinventorymarker');
    assert.ok(!siblings.items.some(source => source.name === addition.name));
    assert.notEqual(retry.id, original.id);
    assert.equal(current.documents[0].content, 'secondinventorymarker');
    const query = new URLSearchParams({ q: 'secondinventorymarker', tags: tag });
    const search = await read(sources + '/search?' + query);
    assert.ok(search.hits.some(hit => hit.knowledge_source_id === retry.id && hit.snippet.includes('secondinventorymarker')));
    assert.ok(!search.hits.some(hit => hit.knowledge_source_id !== retry.id && hit.snippet.includes('secondinventorymarker')));
  });
}
