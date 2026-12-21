import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { dictionary, type Locale } from "../../shared/i18n.ts";
import { COMPUTER_SCRIPT } from "../../shared/local/live-view.fixture.ts";
import {
  INITIAL_LIVE,
  type LiveState,
  liveSnapshot,
  reduceLiveAll,
} from "../../shared/local/live-view-model.ts";
import { OverlayWindow } from "./overlay-window.tsx";

function html(live: LiveState, locale: Locale = "de"): string {
  return renderToStaticMarkup(
    <OverlayWindow
      state={{ locale, dark: false, messages: dictionary(locale), live: liveSnapshot(live) }}
      actions={{ stop: () => {} }}
    />,
  );
}

const asking = reduceLiveAll(INITIAL_LIVE, COMPUTER_SCRIPT);

describe("the overlay pill", () => {
  test("names the app and offers stop with its shortcut", () => {
    const pill = html(asking);
    expect(pill).toContain('data-testid="overlay-stop"');
    expect(pill).toContain("SubKit bedient \u201eNumbers\u201c");
    expect(pill).toContain("⌘⇧⎋");
    expect(html(asking, "en")).toContain("SubKit is using “Numbers”");
  });

  test("takes its tone from the session state", () => {
    expect(html(asking)).toContain('data-state="you"');
    const running = html({ ...asking, status: "running" });
    expect(running).toContain('data-state="running"');
    expect(running).toContain("bg-accent");
    const stopped = html({ ...asking, status: "stopped" });
    expect(stopped).toContain('data-state="stopped"');
    expect(stopped).not.toContain("animate-pulse");
    expect(stopped).toMatch(/data-testid="overlay-stop"[^>]*disabled/);
  });
});
