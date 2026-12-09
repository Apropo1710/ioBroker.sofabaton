# ioBroker.sofabaton – Anleitung auf Deutsch

Steuert Sofabaton-Hubs (X1, X1S, X2) aus ioBroker: Aktivitäten starten und beenden, Geräte ein- und ausschalten, alle Befehle, Makros und Favoriten senden. Was an der Fernbedienung passiert, erscheint sofort in ioBroker. Aktivitäten und Geräte-Ein/Aus werden automatisch für Alexa (iot-Adapter) angeboten.

Der Adapter spricht nicht direkt mit dem Hub, sondern mit dem **Sofabaton X Server** von m3tac0de (Docker-Container, MIT-Lizenz). Getestet mit einer X1S.

## 1. Sofabaton X Server installieren

Der Server braucht **Host-Netzwerk** (mDNS und der Rückruf des Hubs auf TCP 8200 funktionieren im Bridge-Netz nicht). Docker Desktop unter Windows/macOS funktioniert nicht.

Belegte Ports: 8480/tcp (API und Weboberfläche), 8200/tcp (Rückruf des Hubs), 8102/udp (App-Erkennung), 5353/udp (mDNS), 8060/tcp (Wifi Commands, optional).

**Vorher die Sofabaton-App auf allen Handys und Tablets komplett schließen.** Ein mit der App verbundener Hub wird nicht gefunden.

### Empfohlen: Compose-Datei (Synology Container Manager → Projekt)

1. File Station: Ordner `/docker/sofabaton-x-server` anlegen und darin den Unterordner `data`. Synology legt ihn nicht selbst an; fehlt er, scheitert der Start mit „Bind mount failed … does not exist“.
2. Container Manager → Projekt → Erstellen. Projektname `sofabaton-x-server`, Pfad = dieser Ordner, Quelle „docker-compose.yml erstellen“ und Folgendes einfügen:

```yaml
services:
  sofabaton-x-server:
    image: m3tac0de/sofabaton-x-server:latest
    container_name: sofabaton-x-server
    network_mode: host
    restart: unless-stopped
    volumes:
      - ./data:/data
    environment:
      SOFABATON_PORT: "8480"
      SOFABATON_LOG_LEVEL: "info"
      TZ: "Europe/Berlin"
```

3. Fertigstellen, dann `http://<NAS-IP>:8480/` öffnen und den Hub hinzufügen.

Dieselbe Datei funktioniert auch auf QNAP, Unraid, Portainer oder jedem Linux-Rechner (`docker compose up -d`).

### Alternative: Container Manager → Registrierung

1. Registrierung: `m3tac0de/sofabaton-x-server` suchen, Tag `latest` herunterladen.
2. Image → Ausführen. Containername `sofabaton-x-server`, **automatischen Neustart aktivieren**.
3. Erweiterte Einstellungen – auf diese drei Punkte kommt es an:
   - **Netzwerk:** `host` auswählen (Bridge entfernen).
   - **Volume:** Ordner `/docker/sofabaton-x-server/data` auf `/data` einbinden.
   - **Umgebung:** `SOFABATON_PORT` = `8480`.
4. Fertigstellen, `http://<NAS-IP>:8480/` öffnen und den Hub hinzufügen.

Updates: Der Container Manager zeigt beim Image „Update verfügbar“. Image aktualisieren und das Projekt neu erstellen. Der Datenordner bleibt erhalten.

## 2. Adapter einrichten

- **Server-URL:** z. B. `http://192.168.1.10:8480`. Per mDNS gefundene Server stehen in der Auswahlliste.
- **API-Token:** nur nötig, wenn im Server unter Server settings → Access ein Zugang eingerichtet ist. Steuerbefehle brauchen keinen Token.
- **Verbindung testen:** zeigt Serverversion und registrierte Hubs.
- **Gerätezustand abfragen:** Der Hub meldet Ein/Aus nicht von selbst. Der Zustand wird nach jedem Aktivitätswechsel, nach jedem Ein/Aus-Befehl und zusätzlich in diesem Abstand gelesen (0 = nur nach Änderungen).
- **Alexa:** Aktivitäten und Geräte-Ein/Aus anbieten, einzelne Einträge ausnehmen.
- **Lauter/Leiser/Stumm als Alexa-Szenen anbieten:** legt die Szenen „Ton lauter“, „Ton leiser“ und „Ton stumm“ an (Namensanfang einstellbar). Sie drücken die Taste in der laufenden Aktivität, Lauter und Leiser mehrmals (Anzahl einstellbar, Standard 3). Alexa behält Sätze wie „Fernseher lauter“ für das Echo selbst, auch mit Gerätenamen. Deshalb in der Alexa-App je eine Routine anlegen: „Wenn ich sage: Ton lauter“ → Szene „Ton lauter“ aktivieren. Die Szenen findet Alexa nicht über „Alexa, suche Geräte“, sondern über die Szenen-Suche der Alexa-App (beim Hinzufügen eines Geräts den Typ „Szene“ wählen).

## Datenpunkte (Auszug)

`<hub>` ist die ID des Hubs im Server (MAC-Adresse ohne Trennzeichen).

- `<hub>.activities.<Aktivität>.active` – Schalter: `true` startet, `false` beendet die Aktivität
- `<hub>.activities.<Aktivität>.macros.*` / `.favorites.*` – Knöpfe
- `<hub>.devices.<Gerät>.power` – Ein/Aus über die Ein/Aus-Makros des Hubs (nur lesbar, wenn der Hub meldet, dass für das Gerät kein Ein/Aus-Verhalten eingerichtet ist)
- `<hub>.devices.<Gerät>.commands.*` – alle Befehle als Knöpfe
- `<hub>.currentActivity` / `currentActivityId` – laufende Aktivität; eine ID schreiben startet sie, 0 schaltet aus
- `<hub>.remote.*` – Fernbedienungstasten für die laufende Aktivität (Lauter, Leiser, Kanal, Steuerkreuz, OK, Zurück, Home, Menü, Wiedergabe, Farbtasten); der Hub schickt sie an das Gerät, das die Aktivität dafür vorsieht
- `<hub>.remote.volume` – relative Lautstärke: höherer Wert = lauter, niedrigerer = leiser, danach wieder 50; 0 = stumm
- `<hub>.allOff`, `<hub>.findRemote`, `<hub>.refresh` – Knöpfe
- `<hub>.lastPress.*` – letzter Tastendruck einer **Wifi Command**-Taste (im Server unter „Wifi Commands“ einrichten)
- `<hub>.info.mode` – `control` (Steuern möglich), `observe` (Sofabaton-App verbunden, nur Lesen), `disconnected`

Die vollständige Liste steht in der [englischen README](../../README.md#objects).

## Wichtig

- Der Hub erlaubt nur eine Verbindung. Solange die Sofabaton-App über den Server verbunden ist, kann ioBroker nur lesen. App schließen, dann geht Steuern wieder.
- Im iot-Adapter geänderte Smart-Namen überschreibt der Adapter nie.
- Heißt ein Gerät wie eine Aktivität (z. B. „FireTV“), bekommt das Gerät für Alexa den Namen „FireTV Gerät“. Sonst würde der iot-Adapter beide zu einem Alexa-Gerät zusammenfassen.
- Alexa (iot-Adapter, V3) kennt für Ein/Aus keinen Typ „Fernseher“. Aktivitäten und Geräte erscheinen deshalb als Steckdose; das ändert nur das Symbol in der Alexa-App.

## Haftung

Der Adapter ist kostenlos und quelloffen (MIT-Lizenz). Er wird ohne Gewähr bereitgestellt; die Nutzung erfolgt auf eigene Verantwortung. Er sendet nur Befehle, die auch die Fernbedienung bzw. der Hub selbst ausführen kann, trotzdem können Fehler nicht ausgeschlossen werden.

Sofabaton ist eine Marke ihres Inhabers. Dieser Adapter ist kein offizielles Sofabaton-Produkt und steht in keiner Verbindung zum Hersteller. Er nutzt den unabhängigen [Sofabaton X Server](https://github.com/m3tac0de/home-assistant-sofabaton-x1s/tree/main/sofabaton-x-server) von m3tac0de.
