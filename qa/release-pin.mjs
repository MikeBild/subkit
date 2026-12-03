// The pinned release under test (qa/coverage/release-pin.json) for Node journeys.
import { readFileSync } from 'node:fs';

const pin = JSON.parse(readFileSync(new URL('./coverage/release-pin.json', import.meta.url), 'utf8'));
export const PIN = Object.freeze({
  tag: pin.tag,
  version: pin.tag.replace(/^v/, ''),
  commit: pin.commit,
  releaseId: pin.release_id,
  engineImage: pin.engine_image,
});
