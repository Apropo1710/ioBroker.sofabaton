# ioBroker.sofabaton – Anleitung auf Deutsch

Steuert [Sofabaton](https://www.sofabaton.com/)-Hubs (X1, X1S, X2) aus ioBroker: Aktivitäten starten und beenden, Geräte ein- und ausschalten, alle Befehle, Makros und Favoriten senden. Was an der Fernbedienung passiert, erscheint sofort in ioBroker. Aktivitäten, Geräte-Ein/Aus und die Lautstärketasten lassen sich im iot-Adapter für Alexa freigeben (siehe „Alexa“).

Der Adapter spricht nicht direkt mit dem Hub, sondern mit dem **Sofabaton X Server** von m3tac0de (Docker-Container, MIT-Lizenz). Getestet mit einer X1S.

## Kurzfassung

1. Den **Sofabaton X Server** (ein kleiner Docker-Container) auf einem Rechner starten, der dauernd läuft und im selben Netzwerk wie der Hub ist: Raspberry Pi, MiniPC, Proxmox-VM oder -LXC, NAS oder der Rechner, auf dem ioBroker schon läuft.
2. Die Weboberfläche des Servers (`http://<Server-IP>:8480/`) öffnen und den Hub hinzufügen.
3. Den Adapter in ioBroker installieren und die Server-URL eintragen.

## 1. Sofabaton X Server installieren

**Vorher die Sofabaton-App auf allen Handys und Tablets komplett schließen.** Ein mit der App verbundener Hub wird nicht gefunden.

### Voraussetzungen

- Ein **Linux-Rechner mit Docker und Docker Compose**, der rund um die Uhr läuft. Docker Desktop unter Windows/macOS funktioniert nicht (kein echtes Host-Netzwerk).
- Der Rechner muss im **selben Netz (Subnetz/VLAN) wie der Hub** sein. Der Hub wird per mDNS gefunden, und das geht nicht über Router oder VLANs hinweg.
- Der Container braucht **Host-Netzwerk** (`network_mode: host`). Im Bridge-Netz funktionieren mDNS und der Rückruf des Hubs nicht.
- Belegte Ports (bei Firewall freigeben): 8480/tcp (API und Weboberfläche), 8200/tcp (Rückruf des Hubs), 8102/udp (App-Erkennung), 5353/udp (mDNS), 8060/tcp (Wifi Commands, optional).

Server und Adapter können auf demselben oder auf verschiedenen Rechnern laufen. Der Adapter muss nur `http://<Server-IP>:8480` erreichen.

### Wo soll der Server laufen?

| Umgebung | Vorgehen |
|---|---|
| Raspberry Pi (ohne VM) | [Linux mit Docker](#linux-oder-raspberry-pi-mit-docker). Raspberry Pi OS (64 Bit) oder Debian; ab Pi 3 reicht. |
| Beliebiger Linux-PC / MiniPC / Server | [Linux mit Docker](#linux-oder-raspberry-pi-mit-docker) |
| Proxmox, VM | Kleine Debian-/Ubuntu-VM anlegen, die an der LAN-Bridge (`vmbr0`) hängt und so eine eigene IP im Heimnetz bekommt, darin [Docker installieren](#linux-oder-raspberry-pi-mit-docker). |
| Proxmox, LXC-Container | Möglich: Debian-/Ubuntu-Container an der LAN-Bridge anlegen, unter Optionen → Features **Nesting** und **keyctl** aktivieren, darin [Docker installieren](#linux-oder-raspberry-pi-mit-docker). Eine VM ist die robustere Wahl. |
| Auf dem ioBroker-Rechner selbst | Dort Docker installieren und wie unter [Linux mit Docker](#linux-oder-raspberry-pi-mit-docker) vorgehen. Der Server muss nur auf Port 8480 erreichbar sein. |
| Synology DiskStation | [Synology](#synology-diskstation) |
| QNAP, Unraid, Portainer, TrueNAS | Die Compose-Datei unten in der Compose-/Stack-Funktion der Oberfläche verwenden. |

### Die Compose-Datei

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

### Linux oder Raspberry Pi mit Docker

1. Docker mit dem Compose-Plugin installieren (entfällt, wenn schon vorhanden). Die offizielle Anleitung für dein System: [Docker Engine installieren](https://docs.docker.com/engine/install/) (Englisch). Für Raspberry Pi OS (64 Bit) gilt die Anleitung für Debian. Damit die Befehle unten als normaler Benutzer laufen, siehe auch [Schritte nach der Installation](https://docs.docker.com/engine/install/linux-postinstall/).

2. Ordner anlegen und die Compose-Datei von oben darin als `docker-compose.yml` speichern:

   ```bash
   mkdir -p ~/sofabaton-x-server && cd ~/sofabaton-x-server
   nano docker-compose.yml
   ```

3. Starten:

   ```bash
   docker compose up -d
   docker compose logs -f    # mit Strg+C verlassen, der Server läuft weiter
   ```

4. `http://<Server-IP>:8480/` im Browser öffnen und den Hub hinzufügen (siehe [Hub hinzufügen](#hub-hinzufügen)).

Update später mit `docker compose pull && docker compose up -d`. Der Ordner `data` behält die Einstellungen.

### Synology DiskStation

1. File Station: Ordner `/docker/sofabaton-x-server` anlegen und darin den Unterordner `data`. Synology legt ihn nicht selbst an; fehlt er, scheitert der Start mit „Bind mount failed … does not exist“.
2. Container Manager → Projekt → Erstellen. Projektname `sofabaton-x-server`, Pfad = dieser Ordner, Quelle „docker-compose.yml erstellen“, die Compose-Datei von oben einfügen, fertigstellen.
3. `http://<NAS-IP>:8480/` öffnen und den Hub hinzufügen (siehe unten).

Ohne Projekt: Container Manager → Registrierung → `m3tac0de/sofabaton-x-server` suchen, `latest` laden, dann Image → Ausführen mit **automatischem Neustart**, Netzwerk **host**, Ordner `/docker/sofabaton-x-server/data` auf `/data` und der Umgebungsvariable `SOFABATON_PORT` = `8480`.

Updates: Der Container Manager zeigt beim Image „Update verfügbar“. Image aktualisieren und das Projekt neu erstellen. Der Datenordner bleibt erhalten.

### Hub hinzufügen

`http://<Server-IP>:8480/` öffnen. Der Hub sollte automatisch gefunden werden (deshalb muss die App geschlossen und der Rechner im selben Netz sein). Hinzufügen und warten, bis er als verbunden angezeigt wird. Wird kein Hub gefunden, helfen die Hinweise unter [Hilfe bei Problemen](#hilfe-bei-problemen).

## 2. Adapter installieren und einrichten

Den Adapter in der Adapterliste von ioBroker Admin installieren (Adapter → nach „Sofabaton“ suchen). Solange er nur im Beta-Repository („latest“) geführt wird, vorher in den Admin-Systemeinstellungen das Repository auf „latest“ umstellen. Voraussetzung: Node.js ≥ 22, js-controller ≥ 6.0.11, Admin ≥ 7.6.20. Instanz anlegen, Server-URL eintragen und „Verbindung testen“.

- **Server-URL:** z. B. `http://192.168.1.10:8480`. Ohne Port und Pfad gilt bei `http://` 8480, bei `https://` 443. Per mDNS gefundene Server stehen in der Auswahlliste.
- **API-Token:** nur nötig, wenn im Server unter Server settings → Access ein Zugang eingerichtet ist. Steuerbefehle brauchen keinen Token, `<hub>.refresh` schon.
- **Verbindung testen:** zeigt Serverversion und registrierte Hubs.
- **Wartezeit vor Neuverbindung:** erste Wartezeit nach einem Verbindungsabbruch, verdoppelt sich bis auf 5 Minuten (1 bis 300 s).
- **Gerätezustand abfragen:** Der Hub meldet Ein/Aus nicht von selbst. Der Zustand wird nach jedem Aktivitätswechsel, nach jedem Ein/Aus-Befehl und zusätzlich in diesem Abstand gelesen (0 = nur nach Änderungen, sonst 30 bis 3600 s).
- **Tastendrücke pro Lautstärkeschritt:** So oft wird Lauter bzw. Leiser je Auslösung gedrückt (1 bis 10, Standard 3), auch je 10 % Änderung von `remote.volume`. Eine Änderung von `remote.volume` löst höchstens 20 Tastendrücke aus.

## Datenpunkte (Auszug)

`<hub>` ist die ID des Hubs im Server (MAC-Adresse ohne Trennzeichen).

- `<hub>.activities.<Aktivität>.active` – Schalter: `true` startet, `false` beendet die Aktivität
- `<hub>.activities.<Aktivität>.start` – Knopf: startet die Aktivität (für Alexa-Szenen)
- `<hub>.activities.<Aktivität>.macros.*` / `.favorites.*` – Knöpfe
- `<hub>.devices.<Gerät>.power` – Ein/Aus über die Ein/Aus-Makros des Hubs (nur lesbar mit der Rolle `indicator`, wenn der Hub meldet, dass für das Gerät kein Ein/Aus-Verhalten eingerichtet ist)
- `<hub>.devices.<Gerät>.commands.*` – alle Befehle als Knöpfe
- `<hub>.currentActivity` / `currentActivityId` – laufende Aktivität; eine ID schreiben startet sie, 0 schaltet aus
- `<hub>.remote.*` – Fernbedienungstasten für die laufende Aktivität (Lauter, Leiser, Kanal, Steuerkreuz, OK, Zurück, Home, Menü, Wiedergabe, Farbtasten); der Hub schickt sie an das Gerät, das die Aktivität dafür vorsieht
- `<hub>.remote.volume` – relative Lautstärke: höher als 50 = lauter, niedriger = leiser; Werte innerhalb von 1 s (Schieberegler) zählen als eine Bewegung, danach wieder 50; 0 = stumm (eine 0 innerhalb von 3 s nach `remote.mute` wird ignoriert, weil der iot-Adapter beides schreibt)
- `<hub>.allOff`, `<hub>.findRemote`, `<hub>.refresh` – Knöpfe. Wurden innerhalb weniger Sekunden Aktivitäten über ioBroker und mit der Fernbedienung gestartet, kann nach `allOff` noch eine davon angehen; dann `allOff` noch einmal drücken.
- `<hub>.lastPress.*` – letzter Tastendruck einer **Wifi Command**-Taste (im Server unter „Wifi Commands“ einrichten und nach jeder Änderung neu mit dem Hub synchronisieren)
- `<hub>.info.mode` – `control` (Steuern möglich), `observe` (Sofabaton-App verbunden, nur Lesen), `disconnected`
- `<hub>.info.connected` / `<hub>.info.unreachable` – Hub erreichbar bzw. nicht erreichbar

Die vollständige Liste steht in der [englischen README](../../README.md#objects).

## Wichtig

- Die IDs von Aktivitäten, Geräten und Befehlen entstehen aus ihren Namen. Benennst du etwas in der Sofabaton-App um (mehr als Groß- und Kleinschreibung), bekommt es einen neuen Datenpunkt und der alte wird entfernt. Einstellungen am alten Datenpunkt (z. B. ein Alexa-Name) musst du dann neu vornehmen und Skripte anpassen. Haben zwei Aktivitäten, Geräte oder Befehle denselben Namen, bekommen beide ihre Nummer angehängt. Bleibt später nur einer davon übrig, fällt die Nummer wieder weg.
- Der Hub meldet eine Aktivität erst als laufend, wenn sie fertig gestartet ist. Fernbedienungstasten (`remote.*`), die vorher gedrückt werden, ignoriert der Adapter (höchstens 60 s lang, falls der Hub den Start nie meldet).
- Solange der Hub nicht erreichbar ist oder noch eingelesen wird, behalten die Aktivitäts-Datenpunkte ihren letzten Wert.
- Befehle werden nacheinander gesendet. Muss einer länger als 30 s warten oder bleibt der Befehl davor ohne Antwort, wird er mit einer Warnung im Log verworfen.
- Der Server merkt sich die Listen aus dem Hub und erfährt nicht von jeder Änderung in der Sofabaton-App. Nach Änderungen die App schließen und `<hub>.refresh` auf `true` setzen (oder „Refresh all“ in der Weboberfläche des Servers). Der Server liest dann den ganzen Hub neu, das kann einige Minuten dauern.
- In der Sofabaton-App gelöschte Geräte, Aktivitäten und Befehle entfernt der Adapter auch in ioBroker. Datenpunkte mit benutzerdefinierten Einstellungen (z. B. Aufzeichnung mit history oder sql) löscht er nie: Er schreibt eine Warnung ins Log, und du entscheidest selbst. Meldet der Server gar keinen Hub, wird nichts gelöscht.
- Namen, die du festen Datenpunkten gibst, bleiben erhalten. Nur Namen, die aus dem Hub kommen, folgen dem Hub.
- Der Hub erlaubt nur eine Verbindung. Solange die Sofabaton-App über den Server verbunden ist, kann ioBroker nur lesen. App schließen, dann geht Steuern wieder.
- Der Adapter setzt keine Alexa-Namen selbst. Du legst im iot-Adapter fest, was Alexa bekommt (siehe „Alexa“).

## Alexa

Smart-Namen legst du im iot-Adapter an, damit in Alexa nichts auftaucht, was du nicht wolltest:

1. In den Einstellungen deiner iot-Instanz den Reiter für Smart-Namen (Alexa) öffnen und den gewünschten Datenpunkt hinzufügen.
2. Den Namen eintragen, den Alexa verwenden soll, z. B. „Fernsehen“.
3. Schalter und Steckdosen findet „Alexa, suche Geräte“. Szenen nicht: Dafür die Szenenliste in der Alexa-App öffnen (siehe unten).

Sinnvolle Datenpunkte:

- `<hub>.activities.<Name>.start`: startet eine Aktivität. Als Szene hinzufügen (Typ „Szene (Knopf)“; der iot-Adapter bietet Szenen nur für Datenpunkte mit der Rolle „button“ an): Alexa bestätigt mit einem kurzen Ton, und „Alexa, Fernsehen an“ startet die Aktivität. Eine Sofabaton-Aktivität hat kein eigenes „Aus“: Man beendet sie durch Start einer anderen Aktivität oder mit `<hub>.allOff`.
- `<hub>.allOff`: beendet die laufende Aktivität. Ebenfalls als Szene hinzufügen (z. B. „Alles aus“).
- `<hub>.devices.<Name>.power`: schaltet ein Gerät ein oder aus (nur Geräte mit Ein/Aus-Verhalten). Heißt ein Gerät wie eine Aktivität, vergib verschiedene Smart-Namen, sonst fasst der iot-Adapter beide zu einem Alexa-Gerät zusammen.
- `<hub>.remote.volumeUp`, `<hub>.remote.volumeDown` und `<hub>.remote.mute`: als Szenen hinzufügen. Alexa behält Sätze wie „Fernseher lauter“ für das Echo selbst, auch mit Gerätenamen. Deshalb in der Alexa-App je eine Routine anlegen: „Wenn ich sage: Ton lauter“ → Szene aktivieren. Die Tasten wirken auf die laufende Aktivität. Lauter und Leiser drücken die Taste je Auslösung mehrmals (Adapter-Einstellung „Tastendrücke pro Lautstärkeschritt“, 1 bis 10, Standard 3: im Admin unter „Instanzen“ beim Schraubenschlüssel von `sofabaton.0` ändern; höher stellen, wenn eine Szene die Lautstärke zu wenig ändert). Alexa findet Szenen nicht über „Alexa, suche Geräte“. Öffne in der Alexa-App den Reiter „Geräte“, scrolle ganz nach unten, tippe auf „Alle Szenen anzeigen“ und starte dort die Suche (die Menüs ändern sich gelegentlich). Gibt es eine Szene doppelt, zuerst die alten löschen. Alexa startet eine Szene mit „Alexa, <Szenenname> an“; für einen eigenen Satz nimmst du eine Routine wie oben beschrieben.

Der iot-Adapter schreibt die Smart-Namen in den Datenpunkt, dieser Adapter ändert sie nie.

## Hilfe bei Problemen

- **Kein Hub gefunden:** Sofabaton-App auf allen Handys und Tablets schließen (auch im Hintergrund), den Hub notfalls vom Strom trennen, und prüfen, ob der Server-Rechner im selben Subnetz wie der Hub ist. Prüfen, ob der Container wirklich mit `network_mode: host` läuft (`docker inspect sofabaton-x-server | grep NetworkMode`).
- **Server läuft in einer VM oder einem LXC:** Die VM bzw. der Container muss an der LAN-Bridge hängen und eine eigene IP haben (kein NAT), damit mDNS und der Rückruf des Hubs ankommen.
- **Adapter verbindet nicht:** `http://<Server-IP>:8480/` vom ioBroker-Rechner aus im Browser öffnen; Firewall und Port 8480 prüfen.
- **`info.mode` ist `observe`:** Die Sofabaton-App ist verbunden; schließen.

## Haftung

Der Adapter ist kostenlos und quelloffen (MIT-Lizenz). Er wird ohne Gewähr bereitgestellt; die Nutzung erfolgt auf eigene Verantwortung. Er sendet nur Befehle, die auch die Fernbedienung bzw. der Hub selbst ausführen kann, trotzdem können Fehler nicht ausgeschlossen werden.

Sofabaton ist eine Marke ihres Inhabers. Dieser Adapter ist kein offizielles Sofabaton-Produkt und steht in keiner Verbindung zum Hersteller. Er nutzt den unabhängigen [Sofabaton X Server](https://github.com/m3tac0de/home-assistant-sofabaton-x1s/tree/main/sofabaton-x-server) von m3tac0de.
