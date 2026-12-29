// QA-14508 release distribution journeys over HTTP. `exercise` does I/O only through injected ports and records
// what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.get(path)              the independent reader: a direct anonymous GET on the serving Engine,
//                                {status, contentType, bytes: Uint8Array}
//   ports.install(label)         the release operator runs the Engine's skill installer (GET /install/skill through
//                                the recording proxy) with SUBKIT_SKILL_DIR set to a fresh scratch override
//                                directory and a fresh scratch HOME:
//                                {scriptStatus, exit, stderr, tree: {relative path: Uint8Array}, defaults: [paths]}
//                                where `defaults` names the default skill directories that exist under HOME afterwards
//   ports.download(name)         an independent download of a release asset from the GitHub release URL:
//                                {exit, stderr, bytes: Uint8Array | null}
//   ports.verify(manifest, sig)  openssl Ed25519 verification of the bytes with the release public key: {exit, stderr}
import { createHash } from 'node:crypto';

export const ids = [
  'engine-agent-skill-installer-includes-same-engine-reference-set',
  'engine-agent-skill-installer-writes-verbatim-skill-in-selected-directory',
  'engine-cli-bundle-serves-verifiable-release-manifest',
];
export const expected = [
  'The override directory contains the expected reference pages, each identical to a new direct read from the serving Engine.',
  'The isolated installer creates the skill in its override directory, with the same bytes as the read-only Markdown route.',
  'The served release checksum list and signature match the independently downloaded release and verify using the public key.',
];

export const SKILL = 'build-or-adopt';
const text = bytes => new TextDecoder().decode(bytes);
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sameBytes = (left, right) => left != null && right != null && sha256(left) === sha256(right) && left.length === right.length;
const sorted = values => [...values].sort();
const show = value => JSON.stringify(value);
const installRow = run => ({ scriptStatus: run.scriptStatus, exit: run.exit, stderr: String(run.stderr ?? '').slice(0, 400), defaults: run.defaults });

// The reference pages the served skill file documents (`references/<page>.md`), in order of appearance, once each.
export function documentedReferences(skill) {
  return [...new Set([...skill.matchAll(/references\/([A-Za-z0-9._-]+\.md)/g)].map(match => match[1]))];
}

function installProblems(install) {
  const problems = [];
  if (install.scriptStatus !== 200) problems.push(`GET /install/skill answered HTTP ${install.scriptStatus}`);
  if (install.exit !== 0) problems.push(`the skill installer exited ${install.exit}: ${install.stderr}`);
  if (install.defaults.length) problems.push(`the installer also wrote outside the override directory: ${install.defaults.join(', ')}`);
  return problems;
}

// ---- 1. The installed reference pages equal fresh direct reads ----

async function referenceSet(ports) {
  const install = await ports.install('reference-set');
  const skill = await ports.get('/install/skill/SKILL.md');
  const documented = skill.status === 200 ? documentedReferences(text(skill.bytes)) : [];
  const prefix = SKILL + '/references/';
  const installed = sorted(Object.keys(install.tree).filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length)));
  const pages = [];
  for (const name of documented) {
    const stored = install.tree[prefix + name];
    const served = await ports.get('/llms/' + name);
    pages.push({ name, status: served.status, stored: stored ? sha256(stored) : null, served: sha256(served.bytes),
      storedBytes: stored?.length ?? null, servedBytes: served.bytes.length, same: sameBytes(stored, served.bytes) });
  }
  return { install: installRow(install), skillStatus: skill.status, documented, installed, pages };
}

function verdictOfReferenceSet({ install, skillStatus, documented, installed, pages }) {
  const problems = installProblems(install);
  if (skillStatus !== 200) return [...problems, `GET /install/skill/SKILL.md answered HTTP ${skillStatus}`];
  if (!documented.length) return [...problems, 'the served skill file documents no reference pages'];
  if (show(installed) !== show(sorted(documented)))
    problems.push(`the override directory holds the reference pages ${show(installed)} instead of the documented ${show(sorted(documented))}`);
  for (const page of pages) {
    if (page.status !== 200) problems.push(`GET /llms/${page.name} answered HTTP ${page.status}`);
    else if (page.stored === null) continue;
    else if (!page.storedBytes) problems.push(`the installed reference page ${page.name} is empty`);
    else if (!page.same) problems.push(`the installed reference page ${page.name} (sha256 ${page.stored}, ${page.storedBytes} bytes) differs from a direct read (sha256 ${page.served}, ${page.servedBytes} bytes)`);
  }
  return problems;
}

// ---- 2. The installed skill equals the read-only Markdown route ----

async function verbatimSkill(ports) {
  const install = await ports.install('verbatim-skill');
  const readOnly = await ports.get('/install/skill/SKILL.md');
  const stored = install.tree[SKILL + '/SKILL.md'];
  return { install: installRow(install), entries: sorted(new Set(Object.keys(install.tree).map(path => path.split('/')[0]))),
    status: readOnly.status, contentType: readOnly.contentType, stored: stored ? sha256(stored) : null, served: sha256(readOnly.bytes),
    storedBytes: stored?.length ?? null, servedBytes: readOnly.bytes.length, same: sameBytes(stored, readOnly.bytes) };
}

function verdictOfVerbatimSkill(seen) {
  const problems = installProblems(seen.install);
  if (show(seen.entries) !== show([SKILL])) problems.push(`the override directory holds ${show(seen.entries)} instead of the skill folder ${show(SKILL)}`);
  if (seen.status !== 200) return [...problems, `GET /install/skill/SKILL.md answered HTTP ${seen.status}`];
  if (!/^text\/markdown/.test(seen.contentType ?? '')) problems.push(`GET /install/skill/SKILL.md answered content type ${show(seen.contentType)} instead of text/markdown`);
  if (seen.stored === null) problems.push(`the override directory has no ${SKILL}/SKILL.md`);
  else if (!seen.storedBytes) problems.push(`the installed ${SKILL}/SKILL.md is empty`);
  else if (!seen.same) problems.push(`the installed SKILL.md (sha256 ${seen.stored}, ${seen.storedBytes} bytes) differs from the read-only route (sha256 ${seen.served}, ${seen.servedBytes} bytes)`);
  return problems;
}

// ---- 3. The served manifest and signature equal the release and verify ----

async function releaseManifest(ports) {
  const manifest = await ports.get('/install/SHA256SUMS');
  const signature = await ports.get('/install/SHA256SUMS.sig');
  const release = { manifest: await ports.download('SHA256SUMS'), signature: await ports.download('SHA256SUMS.sig') };
  const verification = manifest.status === 200 && signature.status === 200 ? await ports.verify(manifest.bytes, signature.bytes) : null;
  const download = run => ({ exit: run.exit, stderr: String(run.stderr ?? '').slice(0, 400), sha256: run.bytes ? sha256(run.bytes) : null });
  return {
    served: { manifest: { status: manifest.status, sha256: sha256(manifest.bytes), bytes: manifest.bytes.length },
      signature: { status: signature.status, sha256: sha256(signature.bytes), bytes: signature.bytes.length } },
    release: { manifest: download(release.manifest), signature: download(release.signature) },
    sameManifest: sameBytes(manifest.bytes, release.manifest.bytes), sameSignature: sameBytes(signature.bytes, release.signature.bytes),
    verification: verification && { exit: verification.exit, stderr: String(verification.stderr ?? '').slice(0, 400) },
  };
}

function verdictOfReleaseManifest({ served, release, sameManifest, sameSignature, verification }) {
  const problems = [];
  for (const [label, file] of [['SHA256SUMS', 'manifest'], ['SHA256SUMS.sig', 'signature']]) {
    if (release[file].exit !== 0) throw new Error(`the independent download of the release ${label} exited ${release[file].exit}: ${release[file].stderr}`);
    if (served[file].status !== 200) problems.push(`GET /install/${label} answered HTTP ${served[file].status}`);
    else if (!served[file].bytes) problems.push(`GET /install/${label} answered an empty body`);
  }
  if (problems.length) return problems;
  if (!sameManifest) problems.push(`the served SHA256SUMS (sha256 ${served.manifest.sha256}) differs from the downloaded release (sha256 ${release.manifest.sha256})`);
  if (!sameSignature) problems.push(`the served SHA256SUMS.sig (sha256 ${served.signature.sha256}) differs from the downloaded release (sha256 ${release.signature.sha256})`);
  if (verification.exit !== 0) problems.push(`the served SHA256SUMS does not verify with the release public key: openssl exited ${verification.exit} ${verification.stderr}`);
  return problems;
}

export async function exercise(index, ports) {
  return [referenceSet, verbatimSkill, releaseManifest][index](ports);
}

// A failed independent download is not a product observation: the journey is blocked, not failed.
export function judge(index, observation) {
  let problems;
  try { problems = [verdictOfReferenceSet, verdictOfVerbatimSkill, verdictOfReleaseManifest][index](observation); }
  catch (error) { return { status: 'blocked', expected: expected[index], reason: String(error.message), observation }; }
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
