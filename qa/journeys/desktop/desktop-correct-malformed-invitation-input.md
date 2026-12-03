# desktop-correct-malformed-invitation-input

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ungültige Einladungseingabe im Desktop korrigieren  
**Who:** Desktop-Benutzer  
**Given:** Gehostetes arm64 macOS, signiertes DMG, isoliertes Profil. Kein gültiger Server und keine Einladungseinlösung.  
**When:** Einladungsformular nativ öffnen, unvollständigen Wert absenden und ersetzen.  
**Read back through:** Signiertes macOS Desktop  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Desktop erklärt die ungültige Eingabe und akzeptiert Ersatztext.

Harness: [`qa/desktop/connect-journeys.swift`](../../../qa/desktop/connect-journeys.swift)
