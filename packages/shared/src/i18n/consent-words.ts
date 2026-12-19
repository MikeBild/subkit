export const CONSENT_FILLER_WORDS: ReadonlySet<string> = new Set(
  [
    "a all an and any are but by for i in my no non not of on only or our please thanks the these this to us use we with without yes you your",
    "advertising analytical analytics choice choices close continue functional marketing options optional partners performance personalization proceed required selected statistical statistics strictly technical tracking vendors",
    "alle allen aller alles auch bin bitte danke das den der die diese diesen dieser für ich ja kein keine mein meine mit nein nicht nur oder ohne unsere und von wir zu",
    "analyse ausgewählte ausgewählten dienste fortfahren funktionale marketing optionale optionalen partner schließen statistik statistiken technisch technische verwendung weiter zulassen",
  ].flatMap((line) => line.split(" ")),
);
