import { expect, test } from "bun:test";
import { translate } from "@/lib/i18n";

test("the request sent by “Ursache im Chat prüfen” reads like the person's own short message (F034)", () => {
  for (const language of ["de", "en"] as const) {
    const message = translate(language, "authority.adjustPrompt");
    expect(message.length).toBeLessThanOrEqual(220);
    expect(message).not.toMatch(
      /Tool|Code|Antworte|Answer briefly|Aktiviere nichts|Do not activate/,
    );
    expect(message).not.toMatch(/Entwurf|draft/i);
  }
});
