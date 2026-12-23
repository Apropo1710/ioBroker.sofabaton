# Projektstatus – ioBroker.sofabaton

Adapterversion **0.2.10** (auf npm veröffentlicht) · Branch **`main`**

Dies ist die einzige Statusdatei des Projekts. Sie beschreibt den aktuellen Stand, nicht den Weg dorthin.

## Kurzüberblick

- Steuert Sofabaton-Hubs über den „Sofabaton X Server“ (Docker `m3tac0de/sofabaton-x-server`, API 1, getestet gegen Server 0.3.0).
- Installationsanleitung (README, `docs/de/README.md`): Server auf Raspberry Pi, Linux, Proxmox (VM/LXC) und Synology; nur die Synology-Variante ist am Gerät erprobt.
- Installation in ioBroker: Adapterliste in Admin (Repository „latest“), sobald die Aufnahme angenommen ist; bis dahin nur Admin → „Aus eigener URL installieren“ → GitHub.
- Voraussetzungen: Node.js ≥ 22, js-controller ≥ 6.0.11, Admin ≥ 7.6.20.
- Testgerät: Sofabaton X1S. X1 und X2 laufen über dieselbe API, sind aber ungetestet.

## Funktionsstand

| Funktion | Stand |
|---|---|
| Verbindung zum Server und WebSocket-Events | an der X1S bestätigt |
| Neuverbindung mit wachsender Wartezeit (bis 5 min) und vollständigem Abgleich danach | an der X1S bestätigt (Server-Neustart: Verbindung nach etwa 30 s von selbst zurück, Abgleich danach funktioniert) |
| Abgerissene Verbindung ohne Abmeldung des Servers: fällt beim nächsten fehlgeschlagenen Aufruf auf, danach Neuverbindung | implementiert, im Controller-Test geprüft, nicht am Gerät bestätigt |
| `info.unreachable` (Hub oder Server nicht erreichbar) | an der X1S bestätigt für „erreichbar“; der Ausfall ist nur im Controller-Test geprüft |
| Hub-Infos (`info.*`: verbunden, Modus, steuerbar, App verbunden, Modell, Firmware) | an der X1S bestätigt |
| Objektbaum: Aktivitäten und Geräte werden aus dem Hub angelegt; `currentActivity` und `currentActivityId` zeigen die laufende Aktivität | an der X1S bestätigt |
| Aktivität über `activities.*.active` starten, `allOff` | an der X1S bestätigt |
| Abgleich über `activity_changed` (Aktivitätswechsel an der Fernbedienung) | an der X1S bestätigt |
| Aktivität über `currentActivityId` schalten | implementiert, nicht am Gerät bestätigt |
| Makros je Aktivität als Knöpfe | an der X1S bestätigt |
| Favoriten je Aktivität als Knöpfe | implementiert, nicht am Gerät bestätigt (am Testgerät sind keine Favoriten eingerichtet) |
| Geräte mit allen Befehlen als Knöpfe | an der X1S bestätigt |
| Geräte-Ein/Aus (`devices.*.power`) über die Power-Makros des Hubs (Tastencode 198/199); nur lesbar, wenn der Hub kein Ein/Aus-Verhalten meldet (der Server liefert es teils erst später, unbekannt gilt als schaltbar); Zustand nach Aktivitätswechsel, nach Befehl und zyklisch (Standard 300 s) gelesen | an der X1S bestätigt (Vu+ ein und aus, Zustand stimmt) |
| Knopf `activities.*.start` je Aktivität, im iot-Adapter als Alexa-Szene anlegbar | an der X1S bestätigt (Szene angelegt und gefunden) |
| Alexa-Szenen für Lauter, Leiser und Stumm (Datenpunkte `remote.*`, vom Nutzer im iot-Adapter als Szenen angelegt) über Alexa-Routinen; Lauter/Leiser drücken die Taste mehrmals mit 400 ms Abstand | an der X1S bestätigt (mit den früher automatisch gesetzten Namen) |
| Weitere Fernbedienungstasten für die laufende Aktivität (`remote.*`), relative Lautstärke `remote.volume` | implementiert, nicht am Gerät bestätigt |
| `lastPress.*` aus `press`-Events (Wifi Commands) | implementiert, nicht am Gerät bestätigt |
| Smart-Namen legt nur der Nutzer im iot-Adapter an; der Adapter schreibt und ändert keine | an der X1S bestätigt (Namen bleiben beim Update erhalten) |
| Admin: Server-URL mit mDNS-Suche, Token, Verbindungstest, Lautstärkeschritte | implementiert, nicht am Gerät bestätigt |
| Umbenannte/gelöschte Aktivitäten, Geräte und Befehle werden nachgezogen bzw. entfernt; Hubs, die im Server nicht mehr registriert sind, werden entfernt. Objekte mit benutzerdefinierten Einstellungen (`common.custom`) bleiben mit Warnung im Log erhalten; meldet der Server keinen Hub, wird nichts gelöscht | implementiert, im Controller-Test geprüft, nicht am Gerät bestätigt |
| Vom Nutzer geänderte Namen bleiben erhalten; nur Namen aus dem Hub werden nachgezogen | implementiert, im Controller-Test geprüft |

## Bekannte Einschränkungen

- Der Hub erlaubt nur eine Verbindung: Solange die Sofabaton-App über den Server verbunden ist (`info.mode` = `observe`), kann ioBroker nur lesen.
- Normale IR-Tastendrücke meldet der Hub nicht; nur Tasten mit zugewiesenem Wifi Command erscheinen in `lastPress`.
- Der Ein/Aus-Zustand eines Geräts wird nicht als Event gemeldet, sondern gelesen.
- Alexa V3 im iot-Adapter hat keinen TV-Typ. Aktivitäten (über `activities.*.start`) und „Alle aus“ legt der Nutzer im iot-Adapter als Szene (Knopf) an, Geräte-Ein/Aus erscheint als Steckdose.
- Der Hub kennt keine absolute Lautstärke und keinen Stumm-Zustand; `remote.volume` und `remote.mute` drücken nur Tasten.
- Alexa leitet „<Name> lauter“ auch bei einem Lautsprecher-Gerät nicht an iot weiter, sondern regelt das Echo (am Gerät geprüft). Deshalb Szenen plus Alexa-Routinen.

## Offene Punkte

- Bewusst nicht getestet (Eigentümer verzichtet): Favoriten, Aktivität über `currentActivityId` schalten, `remote.*` (außer Lauter, Leiser und Stumm), `lastPress`, Verhalten bei geöffneter App (laut README muss die App geschlossen sein).
- npm: Veröffentlichung per Trusted Publishing (Workflow `test-and-release.yml`), bestätigt durch den Release 0.2.2; kein Token mehr im Workflow. Bluefox ist npm-Maintainer (Voraussetzung für die Aufnahme).
- Antrag auf Aufnahme ins ioBroker-Repository (Latest) läuft (Pull Request bei ioBroker/ioBroker.repositories). Die Befunde aus dem Review von Version 0.2.9 sind in 0.2.10 behoben. Offen: neuer Objektexport, erneutes Review anfordern. Vor jeder Review-Anfrage den Review-Skill des ioBroker-Teams (`iobroker-bot-orga/myClaude`) und den Repochecker laufen lassen.
- Der Objektexport darf keine vom Nutzer gesetzten `smartName` enthalten (Objekt-Check E1002), deshalb aus einer frischen zweiten Instanz erstellen.
- Die Mac-Tests laufen im Job `adapter-tests` (Matrix mit macOS, `continue-on-error`), weil der ioBroker-Check das verlangt; bricht GitHub einen Mac-Job mangels Rechner ab, müssen die abgebrochenen Jobs neu gestartet werden, damit die Veröffentlichung läuft.
- Nach der Aufnahme: Erkennung des Servers im Discovery-Adapter von ioBroker beitragen.
- Später: Makros zusätzlich als Alexa-Szenen anbieten, damit Alexa-Routinen sie mit eigener Formulierung auslösen können (z. B. ein Netflix-Makro, das das Profil wählt).
- Später: Einbindung in HomePilot.
