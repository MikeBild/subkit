// QA-14515 http journeys (a category-only search, statistics after a delete). `exercise` does I/O only through
// injected ports and records what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body}) Engine JSON HTTP as a named principal: {status, body}
// Principals: "writer" (the bootstrap owner's own key, writes every fixture) and "reader" (a separately invited
// member, the independent HTTP readback of every judged effect).
import {randomUUID} from 'node:crypto';

export const ids = [
  'files-search-by-category-only',
  'files-stats-exclude-deleted-file',
];
export const expected = [
  'A category term in neither filename selects only the independently classified file.',
  'Deleting one file removes it from the independent list and live file statistics, while retaining the sibling.',
];

const show = value => JSON.stringify(value);
const base64 = text => Buffer.from(text).toString('base64');
const hex = length => randomUUID().replaceAll('-', '').slice(0, length);
const reply = response => ({http: response.status, code: response.body?.code ?? null});
const sum = counts => Object.values(counts ?? {}).reduce((total, value) => total + Number(value), 0);

async function upload(ports, filename, content) {
  const created = await ports.call('/v1/files/inline', {as: 'writer', method: 'POST', body: {
    filename, content_type: 'text/plain', content_base64: base64(content),
  }});
  return {created: reply(created), id: created.status === 201 ? created.body?.id ?? null : null};
}

// The ids (and the reported total) of a reader's file list, or the refusal.
async function listed(ports, query = {}) {
  const response = await ports.call('/v1/files?' + new URLSearchParams({...query, limit: '100'}), {as: 'reader'});
  return response.status === 200
    ? {http: 200, ids: (response.body?.items ?? []).map(file => file.id).sort(), total: response.body?.total ?? null}
    : reply(response);
}

// The reader's view of one file.
async function opened(ports, id) {
  const response = await ports.call('/v1/files/' + id, {as: 'reader'});
  return response.status === 200
    ? {http: 200, id: response.body?.id ?? null, filename: response.body?.filename ?? null, status: response.body?.status ?? null,
      category: response.body?.category ?? null}
    : reply(response);
}

async function statistics(ports) {
  const response = await ports.call('/v1/files/stats', {as: 'reader'});
  return response.status === 200
    ? {http: 200, total: response.body?.total ?? null, by_status: response.body?.by_status ?? {}, by_size_bucket: response.body?.by_size_bucket ?? {}}
    : reply(response);
}

const uploadFailed = created => `uploading the file answered HTTP ${created.http} ${created.code ?? ''}`.trim();
const answered = (what, seen) => `${what} answered HTTP ${seen.http} ${seen.code ?? ''}`.trim();

// ---- 1. A category term in neither filename selects only the classified file ----

async function categoryOnly(ports) {
  // Lowercase words joined by dashes (the documented category format), at most 40 characters.
  const category = 'qa-cobalt-' + hex(12);
  const run = hex(8);
  const filenames = [`QA14515 field fixture one ${run}.txt`, `QA14515 field fixture two ${run}.txt`];
  const selected = await upload(ports, filenames[0], `Synthetic QA14515 category file ${randomUUID()}.\n`);
  if (!selected.id) return {category, filenames, created: [selected.created]};
  const sibling = await upload(ports, filenames[1], `Synthetic QA14515 control file ${randomUUID()}.\n`);
  if (!sibling.id) return {category, filenames, created: [selected.created, sibling.created]};
  const before = await listed(ports, {q: category});
  const assign = reply(await ports.call('/v1/files/' + selected.id, {as: 'writer', method: 'PATCH', body: {category}}));
  const after = await listed(ports, {q: category});
  const classified = await opened(ports, selected.id);
  const control = await opened(ports, sibling.id);
  return {category, filenames, created: [selected.created, sibling.created], selected: selected.id, sibling: sibling.id,
    before, assign, after, classified, control};
}

function verdictOfCategoryOnly(seen) {
  const refused = seen.created.find(created => created.http !== 201);
  if (refused) return [uploadFailed(refused)];
  const search = `the reader's search q=${seen.category}`;
  const problems = [];
  const named = seen.filenames.filter(filename => filename.toLowerCase().includes(seen.category));
  if (named.length) problems.push(`the category ${seen.category} appears in the filename ${show(named[0])}`);
  if (seen.before.http !== 200) return [...problems, answered(`${search} before the category`, seen.before)];
  if (seen.before.ids.length) problems.push(`before the category was assigned, ${search} already listed ${show(seen.before.ids)}`);
  if (seen.assign.http !== 200) return [...problems, answered('assigning the category', seen.assign)];
  if (seen.after.http !== 200) problems.push(answered(`with the category set, ${search}`, seen.after));
  else if (show(seen.after.ids) !== show([seen.selected])) problems.push(`with the category set, ${search} listed ${show(seen.after.ids)} instead of the file ${seen.selected}`);
  if (seen.classified.http !== 200) problems.push(answered(`the reader's GET /v1/files/${seen.selected}`, seen.classified));
  else if (seen.classified.category !== seen.category) problems.push(`the reader saw the category ${show(seen.classified.category)} instead of ${show(seen.category)}`);
  if (seen.control.http !== 200) problems.push(answered(`the reader's GET /v1/files/${seen.sibling} of the sibling`, seen.control));
  else if (seen.control.category === seen.category) problems.push(`the sibling ${seen.sibling} now has the category ${show(seen.category)}`);
  return problems;
}

// ---- 2. Deleting one file removes it from the list and the live statistics ----

async function statsAfterDelete(ports) {
  const run = hex(8);
  const doomed = await upload(ports, `QA14515 retire fixture ${run}.txt`, `Synthetic QA14515 file to delete ${randomUUID()}.\n`);
  if (!doomed.id) return {created: [doomed.created]};
  const kept = await upload(ports, `QA14515 keep fixture ${run}.txt`, `Synthetic QA14515 surviving file ${randomUUID()}.\n`);
  if (!kept.id) return {created: [doomed.created, kept.created]};
  const statsBefore = await statistics(ports);
  const listBefore = await listed(ports);
  const removedBefore = await opened(ports, doomed.id);
  const removal = reply(await ports.call('/v1/files/' + doomed.id, {as: 'writer', method: 'DELETE'}));
  const statsAfter = await statistics(ports);
  const listAfter = await listed(ports);
  const sibling = await opened(ports, kept.id);
  return {created: [doomed.created, kept.created], removed: doomed.id, kept: kept.id,
    statsBefore, listBefore, removedBefore, removal, statsAfter, listAfter, sibling};
}

// The statistics agree with themselves and with the reader's list at one instant.
function reconcile(when, stats, list) {
  const problems = [];
  if (list.ids.length !== stats.total) problems.push(`${when}, the statistics total is ${stats.total} while the reader's list holds ${list.ids.length} files`);
  if (list.total !== list.ids.length) problems.push(`${when}, the reader's list reports total ${list.total} for ${list.ids.length} listed files`);
  if (sum(stats.by_size_bucket) !== stats.total) problems.push(`${when}, the statistics size buckets add up to ${sum(stats.by_size_bucket)} instead of ${stats.total}`);
  if (sum(stats.by_status) !== stats.total) problems.push(`${when}, the statistics status counts add up to ${sum(stats.by_status)} instead of ${stats.total}`);
  return problems;
}

function verdictOfStatsAfterDelete(seen) {
  const refused = seen.created.find(created => created.http !== 201);
  if (refused) return [uploadFailed(refused)];
  if (seen.statsBefore.http !== 200) return [answered('the reader\'s GET /v1/files/stats before the delete', seen.statsBefore)];
  if (seen.listBefore.http !== 200) return [answered('the reader\'s GET /v1/files before the delete', seen.listBefore)];
  if (seen.removedBefore.http !== 200) return [answered(`the reader's GET /v1/files/${seen.removed} before the delete`, seen.removedBefore)];
  const problems = [];
  for (const id of [seen.removed, seen.kept])
    if (!seen.listBefore.ids.includes(id)) problems.push(`before the delete, the reader's list misses the uploaded file ${id}`);
  problems.push(...reconcile('before the delete', seen.statsBefore, seen.listBefore));
  if (seen.removal.http !== 204) return [...problems, answered('deleting the file', seen.removal)];
  if (seen.listAfter.http !== 200) problems.push(answered('after the delete, the reader\'s GET /v1/files', seen.listAfter));
  else {
    if (seen.listAfter.ids.includes(seen.removed)) problems.push(`after the delete, the reader's list still includes the deleted file ${seen.removed}`);
    if (!seen.listAfter.ids.includes(seen.kept)) problems.push(`the sibling ${seen.kept} is missing from the reader's list after the delete`);
  }
  if (seen.statsAfter.http !== 200) problems.push(answered('after the delete, the reader\'s GET /v1/files/stats', seen.statsAfter));
  else {
    const total = seen.statsBefore.total - 1;
    if (seen.statsAfter.total !== total) problems.push(`after the delete, the statistics total ${seen.statsAfter.total === seen.statsBefore.total ? 'stayed' : 'is'} ${seen.statsAfter.total} instead of ${total}`);
    const status = seen.removedBefore.status;
    const count = Number(seen.statsAfter.by_status[status] ?? 0), wanted = Number(seen.statsBefore.by_status[status] ?? 0) - 1;
    if (count !== wanted) problems.push(`after the delete, the statistics count ${count} ${show(status)} files instead of ${wanted}`);
    if (seen.listAfter.http === 200) problems.push(...reconcile('after the delete', seen.statsAfter, seen.listAfter));
  }
  if (seen.sibling.http !== 200) problems.push(answered(`after the delete, the reader's GET /v1/files/${seen.kept} of the sibling`, seen.sibling));
  else if (seen.sibling.id !== seen.kept) problems.push(`after the delete, the reader reopened the sibling as ${show(seen.sibling.id)} instead of ${seen.kept}`);
  return problems;
}

const steps = [categoryOnly, statsAfterDelete];
const verdicts = [verdictOfCategoryOnly, verdictOfStatsAfterDelete];

export async function exercise(index, ports) {
  return steps[index](ports);
}

export function judge(index, observation) {
  const problems = verdicts[index](observation);
  return problems.length
    ? {status: 'failed', expected: expected[index], actual: problems.join('; '), observation}
    : {status: 'passed', expected: expected[index], observation};
}
