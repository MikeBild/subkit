export type HandoffCardLineKind = "confirm" | "choice" | "input" | "answer" | "review";

export const HANDOFF_CARD_LINES: Readonly<
  Record<"de" | "en", Readonly<Record<HandoffCardLineKind, string>>>
> = {
  de: {
    confirm:
      "Für diesen Schritt brauche ich deine Bestätigung; ausgeführt wurde noch nichts. Nächster Schritt: In der Karte bestätigen oder ablehnen.",
    choice:
      "Hier fehlt noch eine Entscheidung von dir. Nächster Schritt: Wähle in der Karte eine Option, dann mache ich weiter.",
    input:
      "Hier fehlen noch Angaben von dir. Nächster Schritt: Ergänze sie in der Karte, dann mache ich weiter.",
    answer:
      "Hier fehlt noch eine Antwort von dir. Nächster Schritt: Schreib sie ins Eingabefeld, dann mache ich weiter.",
    review:
      "Die Prüfung für den automatischen Betrieb ist vorbereitet; aktiviert wurde nichts. Nächster Schritt: Prüfe die Karte und entscheide dort.",
  },
  en: {
    confirm:
      "This step needs your confirmation; nothing has run yet. Next step: confirm or decline in the card.",
    choice:
      "A decision from you is still missing. Next step: pick an option in the card and I will continue.",
    input:
      "Some details from you are still missing. Next step: fill them in the card and I will continue.",
    answer:
      "An answer from you is still missing. Next step: type it in the message box and I will continue.",
    review:
      "The review for automatic operation is ready; nothing was activated. Next step: review the card and decide there.",
  },
};
