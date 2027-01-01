// The pinned release under test (qa/coverage/release-pin.json) for Node journeys.
import { readFileSync } from 'node:fs';

const pin = JSON.parse(readFileSync(new URL('./coverage/release-pin.json', import.meta.url), 'utf8'));
// A main subject is tagged v<version>-main.<sha12>, as in qa/coverage/release_pin.py.
const mainSuffix = pin.subject === 'main' ? `-main.${pin.commit.slice(0, 12)}` : '';
const version = pin.tag.replace(/^v/, '');
export const PIN = Object.freeze({
  tag: pin.tag,
  version: mainSuffix && version.endsWith(mainSuffix) ? version.slice(0, -mainSuffix.length) : version,
  commit: pin.commit,
  releaseId: pin.release_id,
  engineImage: pin.engine_image,
});
