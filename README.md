![Logo](admin/sofabaton.png)

# ioBroker.sofabaton

[![NPM version](https://img.shields.io/npm/v/iobroker.sofabaton.svg)](https://www.npmjs.com/package/iobroker.sofabaton)
[![Downloads](https://img.shields.io/npm/dm/iobroker.sofabaton.svg)](https://www.npmjs.com/package/iobroker.sofabaton)
![Number of Installations](https://iobroker.live/badges/sofabaton-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/sofabaton-stable.svg)

**Tests:** ![Test and Release](https://github.com/Apropo1710/ioBroker.sofabaton/workflows/Test%20and%20Release/badge.svg)

## Sofabaton adapter for ioBroker

Control Sofabaton X1, X1S and X2 universal remote hubs from ioBroker: start and stop activities, switch devices on and off, send every learned command, macro and favorite, and react to remote button presses. Changes made with the physical remote show up in ioBroker immediately, and activities and device power are offered to Alexa through the iot adapter automatically.

German guide: [docs/de/README.md](docs/de/README.md)

### Disclaimer

This adapter is free software provided without warranty (see the license below); use it at your own risk. Sofabaton is a trademark of its owner. This adapter is not affiliated with or endorsed by Sofabaton. It relies on the independent, MIT-licensed [Sofabaton X Server](https://github.com/m3tac0de/home-assistant-sofabaton-x1s/tree/main/sofabaton-x-server) by m3tac0de.

## How it works

The adapter does not talk to the hub directly. The **Sofabaton X Server** runs as a small Docker container on your network, keeps the connection to the hub and offers a REST and WebSocket API. The adapter uses only that API:

```
Sofabaton remote  <->  Hub  <->  Sofabaton X Server (Docker)  <->  ioBroker.sofabaton
```

Supported models are those the server supports (X1, X1S, X2). The model is shown in `info.model`. The adapter has been tested with an X1S.

## 1. Install the Sofabaton X Server

The server needs **host networking** (mDNS discovery and the hub's call-back on TCP 8200 do not work on a bridge network). Docker Desktop on Windows/macOS does not work; use a Linux host or a NAS.

Ports used on the host: 8480/tcp (API and web panel), 8200/tcp (hub call-back), 8102/udp (app discovery), 5353/udp (mDNS), 8060/tcp (Wifi Commands call-back, optional).

**Before you start, fully close the official Sofabaton app on all phones and tablets.** A hub that is connected to the app does not advertise itself and cannot be found.

### Recommended: Docker Compose

Works on Synology (Container Manager → Project), QNAP, Unraid, Portainer or any Linux host:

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

On a Synology DiskStation:

1. File Station: create the folder `/docker/sofabaton-x-server` and inside it the subfolder `data`. Synology does not create it automatically; without it the start fails with "Bind mount failed … does not exist".
2. Container Manager → Project → Create. Name `sofabaton-x-server`, path = that folder, source "Create docker-compose.yml", paste the file above, finish.
3. Open `http://<NAS-IP>:8480/` and add your hub in the control panel.

### Alternative: Synology Container Manager → Registry

1. Container Manager → Registry: search `m3tac0de/sofabaton-x-server`, download tag `latest`.
2. Image → select it → Run. Container name `sofabaton-x-server`, enable **auto-restart** (restart policy "unless stopped").
3. Advanced settings:
   - **Network:** select `host` (remove the bridge network).
   - **Volume:** add folder `/docker/sofabaton-x-server/data` mounted to `/data`.
   - **Environment:** `SOFABATON_PORT` = `8480`.
4. Finish, then open `http://<NAS-IP>:8480/` and add your hub.

Updates: Container Manager shows "Update available" for the image; update it and rebuild the project (or recreate the container). The data folder is kept.

## 2. Configure the adapter

| Setting | Meaning |
|---|---|
| Server URL | Base URL of the server, for example `http://192.168.1.10:8480`. Servers found via mDNS (`_sofabaton-x._tcp`) are offered in the drop-down. |
| API token | Only needed if you set up access in the server (Server settings → Access → Create token, `sbx_...`). Control commands work without it. |
| Test connection | Shows the server version and the registered hubs. |
| Reconnect delay | First wait after a lost connection; doubles up to 5 minutes. |
| Device power refresh | The hub does not report device power by itself. It is read after every activity change, after a power command and additionally at this interval (0 = only after changes, minimum 30 s). |
| Offer activities / device power | Sets smart names for the iot adapter (Alexa, Google). |
| Offer volume up/down/mute as Alexa scenes | Scenes for the iot adapter that press volume up, volume down or mute in the running activity (see Alexa below). |
| Scene name prefix | Start of the scene names, empty = "TV" ("Ton" in German): "TV volume up", "TV volume down", "TV mute". |
| Presses per volume step | How often `volumeUp`/`volumeDown` press the button (default 3), also per 10 % change of `remote.volume`. |
| Exclude from Alexa | Single activities or devices that should not get a smart name. |

## Objects

`<hub>` is the hub's ID in the server (its MAC address without separators, for example `e26a44861b45`). Activity, device and command IDs are made from their names; the hub's numeric IDs are kept in each object's `native` part.

| Object | Type | Description |
|---|---|---|
| `info.connection` | boolean | Event stream to the server is connected |
| `<hub>.info.connected` | boolean | Hub is connected to the server |
| `<hub>.info.mode` | string | `control` (ioBroker can control), `observe` (Sofabaton app connected, read only), `disconnected` |
| `<hub>.info.controllable`, `appConnected`, `catalogReady` | boolean | Hub status |
| `<hub>.info.model`, `firmware`, `name` | string | Hub information |
| `<hub>.currentActivity` | string | Name of the running activity, empty when everything is off |
| `<hub>.currentActivityId` | number | ID of the running activity (0 = off). Write an ID to start it, 0 to stop |
| `<hub>.allOff` | button | Stop the running activity |
| `<hub>.findRemote` | button | Let the remote beep |
| `<hub>.refresh` | button | Reload all hub data (after changes in the app) |
| `<hub>.activities.<activity>.active` | switch | Activity running; write `true` to start, `false` to stop |
| `<hub>.activities.<activity>.macros.<macro>` | button | Run the macro |
| `<hub>.activities.<activity>.favorites.<favorite>` | button | Send the favorite |
| `<hub>.devices.<device>.power` | switch | Device power, sent through the hub's power-on/off macros. Read only when the hub reports that no power behaviour is set up for the device |
| `<hub>.devices.<device>.commands.<command>` | button | Send the command |
| `<hub>.remote.*` | button | Remote buttons for the running activity: `volumeUp`, `volumeDown`, `channelUp`, `channelDown`, `up`, `down`, `left`, `right`, `ok`, `back`, `home`, `menu`, `playPause`, `rewind`, `forward`, `red`, `green`, `yellow`, `blue`. The hub sends each one to the device the activity assigns to that button. `volumeUp`/`volumeDown` press "Presses per volume step" times |
| `<hub>.remote.volume` | number | Relative volume: a higher value presses volume up, a lower one volume down, then it returns to 50. 0 mutes |
| `<hub>.remote.mute` | boolean | Presses the mute button (the hub knows no mute state) |
| `<hub>.lastPress.*` | | Last press of a button assigned to a **Wifi Command** (label, slot, pressType, deviceKey, deviceId, commandId, time, json) |

### Synchronisation with the remote

Activity changes made with the remote, the app or another client arrive as events and update `active`, `currentActivity` and `currentActivityId` right away. After a lost connection the adapter reconnects with increasing delays and reloads everything. Renamed or deleted activities, devices and commands are updated or removed automatically.

### Remote buttons → ioBroker

The hub does not report ordinary IR button presses. To trigger ioBroker from a remote button, create a **Wifi Command** in the server's control panel (tab "Wifi Commands"), assign it to a button and sync it to the hub. Every press then updates `<hub>.lastPress.*`.

### Limitation: one connection

The hub allows only one connection. While the Sofabaton app is connected through the server, `info.mode` is `observe`: ioBroker shows the current state but cannot send commands. Close the app and control works again.

### Alexa

With "Offer activities" and "Offer device power" enabled, `activities.*.active` and `devices.*.power` (only devices with a power behaviour) get a smart name, so the iot adapter offers them as switches, for example "Alexa, turn on Watch TV". Single commands get no smart names. A device named like an activity gets "<name> device" ("<name> Gerät" in German), because the iot adapter merges states with the same smart name into one Alexa device. Smart names you change or remove in the iot adapter are never overwritten; renames in the Sofabaton app are followed as long as the smart name is still the one the adapter set.

Alexa (iot adapter, Alexa V3) has no TV type for on/off devices, so activities and device power appear as sockets. This only changes the icon in the Alexa app.

Alexa keeps phrases like "volume up" for the Echo itself, even with a device name, so the volume is offered as three scenes: "TV volume up", "TV volume down" and "TV mute" (prefix configurable). Create an Alexa routine for each with your own phrase (for example "TV louder" → activate scene "TV volume up"). The scenes press the button in the running activity, so they work for every activity. Alexa does not pick up scenes with "Alexa, discover devices"; run the scene search in the Alexa app instead (add a device and choose the type "Scene").

## Changelog

<!--
	Placeholder for the next version (at the beginning of the line):
	### **WORK IN PROGRESS**
-->
### **WORK IN PROGRESS**

- Faster installation from GitHub: npm no longer installs all development packages first
- Admin: help text below "Exclude from Alexa" is translated again
- New: remote buttons for the running activity (`remote.*`) and Alexa scenes for volume up/down and mute (trigger them with Alexa routines; works with iot 7.1.2 and newer)
- Device power is writable as long as the hub has not reported that the device has no power behaviour
- Smart names follow renames in the Sofabaton app while they are unchanged
- Repeated button presses (volume steps) are sent 400 ms apart, so the TV does not drop any
- A device named like an activity gets the Alexa name "<name> device" ("<name> Gerät" in German), so the iot adapter no longer merges both into one Alexa device

### 0.1.0 (2026-12-09)

- First version: activities with live sync, devices with power and all commands, macros, favorites, last Wifi Command press, automatic Alexa names

## License

MIT License

Copyright (c) 2026 Apropo1710 <apropo@aproandy.de>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
