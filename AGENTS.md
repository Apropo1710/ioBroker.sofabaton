# Regeln für die Arbeit an diesem Repository

Diese Datei gilt für jeden, der hier Änderungen macht – Menschen und KI-Werkzeuge (Claude, ChatGPT/Codex, Copilot …). Sie wird bei jeder Sitzung zuerst gelesen und hat Vorrang vor eigenen Gewohnheiten.

## Projekt in einem Satz

ioBroker-Adapter für Sofabaton-Hubs (X1, X1S, X2), der ausschließlich die REST- und WebSocket-API des „Sofabaton X Server“ von m3tac0de nutzt (kein eigenes Hub-Protokoll). Aktueller Stand und offene Punkte stehen in [STATUS.md](STATUS.md) – vor jeder Änderung lesen.

## Dokumentation

- **`STATUS.md` ist die einzige Statusdatei.** Keine weiteren Status-, Plan-, Übergabe-, TODO- oder Notizdateien anlegen, auch nicht „vorübergehend“. Die CI schlägt fehl, wenn eine solche Datei auftaucht.
- `STATUS.md` beschreibt den aktuellen Stand, nicht den Weg dorthin. Bei jeder Änderung am Funktionsstand im **selben** Pull Request aktualisieren. Keine Commit-Hashes, Run-IDs oder Uhrzeiten eintragen.
- Weitere Dokumentation nur hier: `README.md` (Englisch, Pflicht für das offizielle ioBroker-Repository), `CHANGELOG_OLD.md` (ältere Changelog-Einträge, vom ioBroker-Check empfohlen) und `docs/de/README.md` (Anleitung auf Deutsch).
- Was nicht mehr stimmt, wird korrigiert oder gelöscht – nicht ergänzt oder „als veraltet markiert“.

## Arbeitsablauf

- Änderungen über einen Branch und einen Pull Request; der Branch wird nach dem Merge gelöscht.
- Commits laufen unter dem Namen des Eigentümers: Git-Autor `Apropo1710` mit der E-Mail aus `package.json` → `author`. KI-Werkzeuge ergänzen nur ihre `Co-Authored-By`-Zeile. Bestehende Historie wird dafür nicht umgeschrieben.
- Vor dem Pull Request lokal ausführen: `npm run lint`, `npm run check`, `npm test`, `npm run build:ts`. Neue Logik bekommt Tests (`src/**/*.test.ts`).
- `build/` wird mit eingecheckt, damit die Installation von GitHub ohne Build funktioniert. Die CI prüft, dass `build/` zum Quellcode passt.
- In `package.json` keine Scripts namens `build`, `prepare`, `prepack`, `preinstall`, `install` oder `postinstall`. ioBroker installiert von GitHub als Git-Abhängigkeit; npm installiert dann vorher alle devDependencies und die Installation dauert Minuten. Deshalb heißt das Build-Script `build:ts`.
- Versionen und Changelog nur über das Release-Script: `npm run release patch|minor|major` (pflegt `package.json`, `io-package.json` → `common.news` und den Changelog in der README). Neue Einträge stehen bis dahin unter `### **WORK IN PROGRESS**` in der README.
- Keine Reste hinterlassen: veraltete Branches, Releases, Dateien, Datenpunkte und Diagnosecode werden entfernt. Entfallene Datenpunkte löscht der Adapter selbst.
- Code, Code-Kommentare und Log-Meldungen auf Englisch; Dokumentation für Nutzer und Antworten an den Nutzer auf Deutsch (README auf Englisch).

## ioBroker-Konformität

- Struktur nach dem offiziellen Template (`@iobroker/create-adapter`, TypeScript); `@iobroker/eslint-config`, `@iobroker/testing`, Release-Script.
- Übersetzungen der Admin-Oberfläche in allen 11 Sprachen unter `admin/i18n/`.
- Nur offizielle State-Rollen verwenden.

## Umgang mit dem Hub

- Nur dokumentierte Endpunkte des Servers verwenden (`sofabaton-x-server/docs`, `openapi.json`).
- Keine zusätzlichen Abfragen ohne Notwendigkeit; der Hub erlaubt nur eine Verbindung.
- Eine grüne CI ist kein Hardware-Nachweis. „Bestätigt“ steht in `STATUS.md` erst nach einem Test am echten Gerät.

## Freigaben des Nutzers

Ich (Apropo1710, Eigentümer) gebe dauerhaft frei, ohne Rückfrage in jeder Sitzung: dieses Repository mit Schreibzugriff verbinden, committen, pushen, Pull Requests öffnen und eigene nach grünen Prüfungen mergen, veraltete Branches und Dateien entfernen. Releases (Tags, npm) nur nach ausdrücklichem OK, solange der Adapter nicht am Gerät bestätigt ist.

Nur wenn der Auftrag es ausdrücklich nennt: Force-Push, Historie umschreiben, Repository oder geschützte Branches löschen.

## Sicherheit

Tokens (`sbx_...`), Passwörter und persönliche Daten gehören nie in Git, Tests, Issues oder Logs.
