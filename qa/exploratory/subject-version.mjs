// The engine version a journey expects on /health. A main subject is tagged
// v<version>-main.<sha12> while its engine reports the plain version, so the runner passes
// the version next to the tag (qa/runner/adapters/subject.ts).
const MAIN_SUFFIX = /^-main\.[0-9a-f]{12}$/;

export function subjectEngineVersion(env, fallbackTag) {
  const release = JSON.parse(env.QA_RELEASE || '{}');
  const tag = env.QA_RELEASE_TAG || release.tag || fallbackTag;
  if (!tag) throw new Error('The subject names no tag');
  const version = env.QA_VERSION || release.version || publishedVersion(tag);
  const suffix = tag.startsWith('v' + version) ? tag.slice(version.length + 1) : null;
  if (suffix !== '' && !MAIN_SUFFIX.test(suffix ?? ''))
    throw new Error(`Subject tag ${tag} does not match engine version ${version}`);
  return version;
}

// A journey started by hand may name only a published release, whose tag is v<version>.
function publishedVersion(tag) {
  if (tag.includes('-main.')) throw new Error(`Main subject ${tag} names no engine version`);
  return tag.replace(/^v/, '');
}
