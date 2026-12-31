// QA-14517: the pure verdicts of the two Cockpit chat journeys. journey.mjs collects the observations (Cockpit in
// Chromium sessions and HTTP with a second credential of the same member); these functions only judge them.
// Expected behaviour: the catalog criteria and apps/engine/src/http/reference/who-can-read-a-conversation.en.md:
// every conversation belongs to the person who started it, nobody else can read it (other members: "Not visible"),
// SubKit answers a conversation you cannot read "as if it did not exist", a link to a deleted conversation answers
// "not found", and a search in the list never finds text from conversations you cannot read.

export const ids = [
  'chat-member-delete-selected-conversation-preserving-sibling',
  'chat-member-find-own-thread-among-identical-peer-titles',
];

export const expected = [
  'After confirmation exactly the selected chat is removed from the list and can no longer be retrieved. The other chat stays available with its history unchanged.',
  'Each member’s fresh personal search returns exactly their own matching thread when a peer has the identical title.',
];

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = value => JSON.stringify(value ?? null);
const answered = reply => 'HTTP ' + reply?.http + (reply?.code ? ' ' + reply.code : '');
const success = reply => typeof reply?.http === 'number' && reply.http >= 200 && reply.http < 300;
/** A saved chat: at least one user turn and one assistant turn with text. */
const complete = messages => (messages ?? []).some(m => m.role === 'user' && m.text) && (messages ?? []).some(m => m.role === 'assistant' && m.text);

/** Journey 1. `target` / `sibling` the two chats as the reader key saw them before the deletion ({id, title,
 *  messages: [{id, role, text}]}); `cockpitBefore` the conversation list titles of the member's Cockpit session
 *  before the deletion; `dialog` the delete dialog's text; `deleted` the Cockpit's own DELETE after the
 *  confirmation ({http, id: the conversation id in its path} or null without one); `cockpitAfter` the same
 *  session's list titles afterwards; `direct` the reader key's GET of the deleted chat ({http, code});
 *  `listed` the conversation ids the reader key lists; `siblingAfter` the reader's read of the other chat
 *  ({http, title, messages}); `fresh` a fresh Cockpit session ({titles, target: {read: {http} or null, shown:
 *  the deleted chat's prompt is visible}, sibling: {shown: its prompt is visible}}). */
export function judgeDeleteSelected(o) {
  const faults = [];
  const target = o.target ?? {}, sibling = o.sibling ?? {};
  if (!target.id || !sibling.id || target.id === sibling.id) faults.push('the journey did not create two separate chats: ' + text([target.id, sibling.id]));
  for (const [label, chat] of [['selected', target], ['other', sibling]])
    if (!complete(chat.messages)) faults.push('the ' + label + ' chat ' + text(chat.title) + ' holds no saved turn with an answer');
  const before = o.cockpitBefore ?? [];
  if (!before.includes(target.title) || !before.includes(sibling.title))
    faults.push('before the deletion the Cockpit lists ' + text(before) + ' instead of both ' + text(target.title) + ' and ' + text(sibling.title));
  const dialog = String(o.dialog ?? '');
  if (!dialog.includes(target.title)) faults.push('the delete dialog does not name the selected chat ' + text(target.title) + ': ' + text(dialog));
  if (sibling.title && dialog.includes(sibling.title)) faults.push('the delete dialog names the other chat ' + text(sibling.title));
  if (!o.deleted) faults.push('the Cockpit sent no deletion after the confirmation');
  else {
    if (o.deleted.id !== target.id) faults.push('the Cockpit deleted the chat ' + text(o.deleted.id) + ' instead of the selected ' + text(target.id));
    if (!success(o.deleted)) faults.push("the Cockpit's deletion answered " + answered(o.deleted));
  }
  const after = o.cockpitAfter ?? [];
  if (after.includes(target.title)) faults.push('after the deletion the Cockpit still lists ' + text(target.title));
  if (!after.includes(sibling.title)) faults.push('after the deletion the Cockpit no longer lists the other chat ' + text(sibling.title) + ': ' + text(after));
  if (o.direct?.http !== 404) faults.push('the independent HTTP read of the deleted chat answered ' + answered(o.direct) + ' instead of HTTP 404');
  const listed = o.listed ?? [];
  if (listed.includes(target.id)) faults.push('the independent HTTP list still contains the deleted chat ' + text(target.id));
  if (!listed.includes(sibling.id)) faults.push('the independent HTTP list no longer contains the other chat ' + text(sibling.id));
  const kept = o.siblingAfter ?? {};
  if (kept.http !== 200) faults.push('the independent HTTP read of the other chat answered ' + answered(kept));
  else {
    if (!same(kept.messages, sibling.messages)) faults.push('the other chat\'s history changed from ' + text(sibling.messages) + ' to ' + text(kept.messages));
    if (kept.title !== sibling.title) faults.push('the other chat\'s title changed from ' + text(sibling.title) + ' to ' + text(kept.title));
  }
  const fresh = o.fresh ?? {};
  if ((fresh.titles ?? []).includes(target.title)) faults.push('a fresh Cockpit session still lists ' + text(target.title));
  if (!(fresh.titles ?? []).includes(sibling.title)) faults.push('a fresh Cockpit session does not list the other chat ' + text(sibling.title) + ': ' + text(fresh.titles));
  if (fresh.target?.shown) faults.push('a fresh Cockpit session still shows the deleted chat\'s history');
  if (success(fresh.target?.read)) faults.push('a fresh Cockpit session still retrieved the deleted chat (' + answered(fresh.target.read) + ')');
  if (!fresh.sibling?.shown) faults.push('a fresh Cockpit session does not show the other chat\'s history');
  return verdict(0, faults, 'The Cockpit\'s delete dialog named ' + text(target.title) + ' and its deletion answered HTTP ' + o.deleted?.http
    + '; the chat left the list, the reader key got HTTP ' + o.direct?.http + ' for it and listed only ' + text(sibling.title)
    + ' of the two, whose ' + (sibling.messages ?? []).length + ' messages kept their ids and text, and a fresh Cockpit session showed it but not the deleted chat.');
}

/** Journey 2. `title` the exact shared title; `members` one row per member: {alias, own: {id, title, messages}
 *  as the member's reader key saw them before the search, peer: the other member's thread id, cockpit: {search:
 *  the Cockpit's own GET of the list for the exact title ({http, ids, q}) or null, titles: the list titles shown
 *  for the search, opened: the thread id the Cockpit opened from the result, ownShown / peerShown: the member's
 *  own / the peer's prompt is visible after reopening}, http: {mine: ids of `owner=me&q=<title>`, all: ids of
 *  `q=<title>`, reopened: {http, title, messages} of the own thread, peer: {http, code} of the peer's thread}}. */
export function judgeOwnThreadSearch(o) {
  const faults = [];
  const title = o.title;
  const rows = o.members ?? [];
  if (rows.length !== 2) faults.push('the journey observed ' + rows.length + ' members instead of two');
  if (rows.length === 2 && (!rows[0].own?.id || rows[0].own.id === rows[1].own?.id)) faults.push('the two members do not own separate threads: ' + text(rows.map(row => row.own?.id)));
  for (const row of rows) {
    const who = row.alias, own = row.own ?? {}, cockpit = row.cockpit ?? {}, http = row.http ?? {};
    if (own.title !== title) faults.push(who + '\'s thread is titled ' + text(own.title) + ' instead of the shared ' + text(title));
    if (!complete(own.messages)) faults.push(who + '\'s thread holds no saved turn with an answer');
    if (!cockpit.search) faults.push(who + '\'s Cockpit sent no search for ' + text(title));
    else if (cockpit.search.http !== 200) faults.push(who + '\'s Cockpit search answered ' + answered(cockpit.search));
    else if (!same(cockpit.search.ids, [own.id])) faults.push(who + '\'s Cockpit search returned ' + text(cockpit.search.ids) + ' instead of exactly their own thread ' + text([own.id]));
    if (!same(cockpit.titles, [title])) faults.push(who + '\'s Cockpit list shows ' + text(cockpit.titles) + ' for the search instead of exactly one ' + text(title));
    if (cockpit.opened !== own.id) faults.push(who + '\'s Cockpit opened ' + text(cockpit.opened) + ' from the result instead of their own thread ' + text(own.id));
    if (!cockpit.ownShown) faults.push(who + '\'s reopened thread does not show their own message');
    if (cockpit.peerShown) faults.push(who + '\'s reopened thread shows the peer\'s message');
    if (!same(http.mine, [own.id])) faults.push(who + '\'s independent personal search (owner=me) returned ' + text(http.mine) + ' instead of exactly ' + text([own.id]));
    if (!same(http.all, [own.id])) faults.push(who + '\'s independent search without an owner filter returned ' + text(http.all) + ' instead of exactly ' + text([own.id]));
    if (http.reopened?.http !== 200) faults.push(who + '\'s independent read of their own thread answered ' + answered(http.reopened));
    else if (!same(http.reopened.messages, own.messages)) faults.push(who + '\'s thread history changed from ' + text(own.messages) + ' to ' + text(http.reopened.messages));
    if (http.peer?.http !== 404) faults.push(who + '\'s independent read of the peer\'s thread answered ' + answered(http.peer) + ' instead of HTTP 404');
  }
  return verdict(1, faults, 'Both members searched ' + text(title) + ' in a fresh Cockpit session and over HTTP with a second key; each got exactly their own thread id ('
    + rows.map(row => row.alias + ': ' + row.own?.id).join(', ') + '), reopened it with its original message ids and text, and the peer\'s thread answered HTTP 404.');
}
