// Journey berlin-booking-cutoff: 02:30 Berlin happens twice on 2024-10-27 (the clocks go back from
// 03:00 CEST to 02:00 CET). The earlier occurrence is 02:30 at UTC+02:00, which is 00:30 UTC.
import assert from "node:assert/strict";

export const berlinCutoff = Object.freeze({
  wall: "2024-10-27T02:30:00",
  zone: "Europe/Berlin",
  instant: "2024-10-27T00:30:00Z",
});

const wallClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: berlinCutoff.zone, hourCycle: "h23", timeZoneName: "longOffset",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

// The Berlin wall clock and UTC offset of an instant, from the runtime's time-zone data, not the product's sk.date.
export function berlinWallClock(instant) {
  const parts = Object.fromEntries(wallClock.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  const offset = parts.timeZoneName === "GMT" ? "+00:00" : parts.timeZoneName.replace("GMT", "");
  return { local: `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`, offset };
}

// The independent consumer: the persisted execution result and step output must both name the earlier occurrence.
export function consumeBerlinCutoff(proof) {
  const instant = proof?.result_markdown;
  assert.equal(proof?.step_output?.result_markdown, instant, "the step output differs from the execution result");
  assert.match(String(instant), /(?:Z|[+-]\d{2}:\d{2})$/, "the persisted result names no UTC instant");
  const parsed = Date.parse(instant);
  assert.ok(Number.isFinite(parsed), "the persisted result is not a timestamp");
  const shown = berlinWallClock(parsed);
  const anHourLater = berlinWallClock(parsed + 3600000);
  assert.equal(shown.local, berlinCutoff.wall, "the instant is not 02:30 in Berlin");
  // The same wall clock one hour later means the instant is the earlier of the two occurrences.
  assert.equal(anHourLater.local, berlinCutoff.wall, "the instant is the later occurrence of 02:30 in Berlin");
  assert.equal(new Date(parsed).toISOString(), new Date(berlinCutoff.instant).toISOString(), "the instant is not 00:30 UTC");
  return { instant, local: shown.local, offset: shown.offset, occurrence: "earlier",
    oracle: "Intl Europe/Berlin wall clock of the instant and one hour later", criterion: berlinCutoff };
}
