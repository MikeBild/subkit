---
slug: self-host-hostinger
summary: Richte SubKit mit Docker Manager und HTTPS auf einem Hostinger-VPS ein.
section: start
order: 6
audience: operator
---
## SubKit auf Hostinger betreiben

Für die Installation brauchst du einen VPS ab KVM 2 mit Docker Manager und freien Ports 80 und 443. Das SubKit-Projekt startet seinen HTTPS-Proxy selbst und speichert die Zertifikate im Volume `subkit_certificates`.

1. Öffne **Docker Manager → Projekte → Compose → Compose from URL**. Gib die URL der Datei `hostinger-compose.yml` aus dem SubKit-Release an und nenne das Projekt `subkit`. [SubKit-Releases](https://github.com/MikeBild/subkit/releases)
2. Trage unter den Projektvariablen die öffentliche IPv4-Adresse deines VPS als `SUBKIT_PUBLIC_IP` ein. Dein HTTPS-Hostname besteht aus dieser IPv4-Adresse und der Endung `.sslip.io`. Für eine eigene Domain trägst du stattdessen den vollständigen Hostnamen als `SUBKIT_DOMAIN` ein und lässt den DNS-Eintrag auf deinen VPS zeigen.
3. Starte das Projekt. Öffne beim Dienst `engine` die Logs und folge dem HTTPS-Link hinter `Open`.
4. Lege im Cockpit den Arbeitsbereich und das Admin-Konto an. Sichere den Tresorschlüssel an einem geschützten Ort und starte mit dem Beispiel im Arbeitsbereich.

Die Datenbank und der Objektspeicher sind nur im internen Docker-Netz erreichbar. Sichere die Volumes wie unter „Die Engine betreiben“ beschrieben.
