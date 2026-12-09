# Projektstatus – ioBroker.sofabaton

Adapterversion **0.1.0** · Branch **`main`**

Dies ist die einzige Statusdatei des Projekts. Sie beschreibt den aktuellen Stand, nicht den Weg dorthin.

## Kurzüberblick

- Steuert Sofabaton-Hubs über den „Sofabaton X Server“ (Docker `m3tac0de/sofabaton-x-server`, API 1, getestet gegen Server 0.3.0).
- Installation in ioBroker: Admin → Adapter → „Aus eigener URL installieren“ → GitHub → `Apropo1710/ioBroker.sofabaton`.
- Voraussetzungen: Node.js ≥ 22, js-controller ≥ 6.0.11, Admin ≥ 7.6.20.
- Testgerät: Sofabaton X1S. X1 und X2 laufen über dieselbe API, sind aber ungetestet.

## Funktionsstand

| Funktion | Stand |
|---|---|
| Verbindung zum Server und WebSocket-Events | an der X1S bestätigt |
| Neuverbindung mit wachsender Wartezeit (bis 5 min) und vollständigem Abgleich danach | implementiert, nicht am Gerät bestätigt |
| Hub-Infos (`info.*`: verbunden, Modus, steuerbar, App verbunden, Modell, Firmware) | implementiert, nicht am Gerät bestätigt |
| Objektbaum: Aktivitäten und Geräte werden aus dem Hub angelegt; `currentActivity` und `currentActivityId` zeigen die laufende Aktivität | an der X1S bestätigt |
| Aktivitäten schalten (`activities.*.active`, `currentActivityId` schreiben, `allOff`); Abgleich über `activity_changed` | implementiert, nicht am Gerät bestätigt |
| Makros und Favoriten je Aktivität als Knöpfe | implementiert, nicht am Gerät bestätigt |
| Geräte mit allen Befehlen als Knöpfe | implementiert, nicht am Gerät bestätigt |
| Geräte-Ein/Aus (`devices.*.power`) über die Power-Makros des Hubs (Tastencode 198/199), nur bei Geräten mit Ein/Aus-Verhalten; Zustand nach Aktivitätswechsel, nach Befehl und zyklisch (Standard 300 s) gelesen | implementiert, nicht am Gerät bestätigt |
| `lastPress.*` aus `press`-Events (Wifi Commands) | implementiert, nicht am Gerät bestätigt |
| Smart-Namen für Aktivitäten und Geräte-Ein/Aus, abschaltbar je Gruppe und einzeln; vom Nutzer geänderte Smart-Namen bleiben unangetastet | implementiert, nicht am Gerät bestätigt |
| Admin: Server-URL mit mDNS-Suche, Token, Verbindungstest, Alexa-Ausnahmen | implementiert, nicht am Gerät bestätigt |
| Umbenannte/gelöschte Aktivitäten, Geräte und Befehle werden nachgezogen bzw. entfernt; Hubs, die im Server nicht mehr registriert sind, werden entfernt | implementiert, nicht am Gerät bestätigt |

## Bekannte Einschränkungen

- Der Hub erlaubt nur eine Verbindung: Solange die Sofabaton-App über den Server verbunden ist (`info.mode` = `observe`), kann ioBroker nur lesen.
- Normale IR-Tastendrücke meldet der Hub nicht; nur Tasten mit zugewiesenem Wifi Command erscheinen in `lastPress`.
- Der Ein/Aus-Zustand eines Geräts wird nicht als Event gemeldet, sondern gelesen.

## Offene Punkte

- Weiterer Test an der X1S: Aktivitäten schalten, Befehle, Makros, Favoriten, Ein/Aus, Alexa, Abgleich mit der Fernbedienung, Verhalten bei geöffneter App und bei Server-Neustart.
- Danach erstes Release (npm) und Antrag auf Aufnahme ins ioBroker-Repository (Latest).
- Später: Einbindung in HomePilot.
