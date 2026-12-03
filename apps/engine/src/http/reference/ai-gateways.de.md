---
slug: ai-gateways
title: KI-Gateways
summary: Verbinde deinen Arbeitsbereich mit einem kompatiblen Gateway und ordne Anfragen einer Kostenstelle zu.
section: reference
order: 12
audience: public
---

## Gateway verbinden

Öffne **Einstellungen → KI-Zugang** und füge das Gateway als Verbindung hinzu. Wähle das Protokoll aus, trage die vom Administrator bereitgestellte Adresse ein und ergänze bei Bedarf den Schlüssel. Lade die Modellliste, teste das gewünschte Modell und weise es einer Rolle zu. Mit `subkit ai connections list --json` findest du die ID der gespeicherten Verbindung.

Läuft dein Gateway mit LiteLLM Proxy oder Bifrost, wähle es in der Liste beim Namen aus. SubKit erkennt es dann unter jeder Adresse und zeigt für bekannte Modelle eine Preisschätzung. Unter **Other (OpenAI-compatible)** zeigt es keine Preise.

## Anfragen einem Arbeitsbereich zuordnen

Trage in den Arbeitsbereich-Einstellungen unter `llm.cost_center` die Kostenstelle ein, die dein Gateway erwartet. Verwende unter `llm.gateway_headers` die gespeicherte Verbindungs-ID als Schlüssel und hinterlege dort die gewünschten Header. Setze beispielsweise `x-team` auf `{workspace}` und `x-cost-center` auf `{cost_center}`. SubKit sendet die Header an diese Verbindung, wenn es Modelle abruft, Fähigkeiten testet oder einen Chat ausführt.

Verfügbare Platzhalter sind `{workspace}`, `{run_id}`, `{workflow}`, `{user}` und `{cost_center}`. Fehlt ein benötigter Wert, entfällt dieser Header für die Anfrage. Zugangsdaten gehören ins API-Schlüsselfeld der Verbindung. Header für Anmeldedaten und Transport sind reserviert.

## Nutzung nach Region exportieren

Wenn du eine Verbindung über die CLI anlegst, gib die vom Anbieter bestätigte Betriebsregion mit `--region` an, etwa `--region eu-central-1`. Öffne **Nutzung** und exportiere den gewünschten Zeitraum als CSV. Jede Gruppe von Aufrufen enthält die Verbindungs-ID und die erfasste Region. Bei älteren Aufrufen ohne Region bleibt das Feld leer.

## Gateway mit einem Client-Zertifikat verbinden

Beim Anlegen oder Ändern einer HTTPS-Verbindung über die API kannst du im Feld `transport.ca_pem` die Zertifizierungsstelle deines Gateways hinterlegen. Für gegenseitige TLS-Authentifizierung übergibst du zusätzlich `transport.client.certificate_pem` und `transport.client.key_pem`. Der private Schlüssel muss zum Zertifikat passen.

SubKit speichert die Werte verschlüsselt im Arbeitsbereich. Die API gibt nur Verbindungsmetadaten zurück. Beim Wechsel der Serveradresse musst du die TLS-Daten neu angeben oder ausdrücklich entfernen. Eine Aktualisierung mit `{"transport":{}}` entfernt alle TLS-Zugangsdaten dieser Verbindung. Ohne das Feld `transport` bleiben sie erhalten.
