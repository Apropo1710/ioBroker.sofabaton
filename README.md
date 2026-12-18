![Logo](admin/sofabaton.png)

# ioBroker.sofabaton

[![NPM version](https://img.shields.io/npm/v/iobroker.sofabaton.svg)](https://www.npmjs.com/package/iobroker.sofabaton)
[![Downloads](https://img.shields.io/npm/dm/iobroker.sofabaton.svg)](https://www.npmjs.com/package/iobroker.sofabaton)
![Number of Installations](https://iobroker.live/badges/sofabaton-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/sofabaton-stable.svg)

**Tests:** ![Test and Release](https://github.com/Apropo1710/ioBroker.sofabaton/workflows/Test%20and%20Release/badge.svg)

## Sofabaton adapter for ioBroker

Control Sofabaton X1, X1S and X2 universal remote hubs from ioBroker: start and stop activities, switch devices on and off, send every learned command, macro and favorite, and react to remote button presses. Changes made with the physical remote show up in ioBroker immediately, and activities, device power and the volume buttons can be offered to Alexa through the iot adapter (see Alexa below).

German guide: [docs/de/README.md](docs/de/README.md)

### Disclaimer

This adapter is free software provided without warranty (see the license below); use it at your own risk. Sofabaton is a trademark of its owner. This adapter is not affiliated with or endorsed by Sofabaton. It relies on the independent, MIT-licensed [Sofabaton X Server](https://github.com/m3tac0de/home-assistant-sofabaton-x1s/tree/main/sofabaton-x-server) by m3tac0de.

## How it works

The adapter does not talk to the hub directly. The **Sofabaton X Server** runs as a small Docker container on your network, keeps the connection to the hub and offers a REST and WebSocket API. The adapter uses only that API:

```
Sofabaton remote  <->  Hub  <->  Sofabaton X Server (Docker)  <->  ioBroker.sofabaton
```

Supported models are those the server supports (X1, X1S, X2). The model is shown in `info.model`. The adapter has been tested with an X1S.

## Quick start

1. Run the **Sofabaton X Server** (a small Docker container) on any always-on Linux machine in the same network as your hub: a Raspberry Pi, a mini PC, a Proxmox VM or LXC, a NAS, or the machine that already runs ioBroker.
2. Open its web panel (`http://<server-ip>:8480/`) and add your hub.
3. Install this adapter in ioBroker and enter the server URL.

## 1. Install the Sofabaton X Server

**Before you start, fully close the official Sofabaton app on all phones and tablets.** A hub that is connected to the app does not advertise itself and cannot be found.

### Requirements

- A **Linux host with Docker and Docker Compose** that runs around the clock. Docker Desktop on Windows/macOS does not work, because it has no real host networking.
- The host must be in the **same network (same subnet / VLAN) as the hub**. The hub is found through mDNS, which does not cross routers or VLANs.
- The container must use **host networking** (`network_mode: host`). On a bridge network mDNS discovery and the hub's call-back do not work.
- Ports used on the host (open them if you run a firewall): 8480/tcp (API and web panel), 8200/tcp (hub call-back), 8102/udp (app discovery), 5353/udp (mDNS), 8060/tcp (Wifi Commands call-back, optional).

The server and the adapter may run on the same machine or on different ones. The adapter only needs to reach `http://<server-ip>:8480`.

### Choose your platform

| Where it runs | What to do |
|---|---|
| Raspberry Pi (without a VM) | [Linux with Docker](#linux-or-raspberry-pi-with-docker). Use Raspberry Pi OS (64 bit) or Debian; a Pi 3 or newer is enough. |
| Any Linux PC / mini PC / server | [Linux with Docker](#linux-or-raspberry-pi-with-docker) |
| Proxmox, VM | Create a small Debian/Ubuntu VM that is attached to your LAN bridge (`vmbr0`, so it gets its own IP in the home network), then [install Docker in it](#linux-or-raspberry-pi-with-docker). |
| Proxmox, LXC container | Possible: create a Debian/Ubuntu container on the LAN bridge and enable the options **Nesting** and **keyctl** (Options → Features), then [install Docker in it](#linux-or-raspberry-pi-with-docker). A VM is the more robust choice. |
| Same machine as ioBroker | Install Docker there and follow [Linux with Docker](#linux-or-raspberry-pi-with-docker). The server only has to be reachable on port 8480. |
| Synology DiskStation | [Synology](#synology-diskstation) |
| QNAP, Unraid, Portainer, TrueNAS | Use the compose file below in the app's compose/stack feature. |

### The compose file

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

### Linux or Raspberry Pi with Docker

1. Install Docker (skip if it is already installed). On Debian, Ubuntu and Raspberry Pi OS the official convenience script does it, including the compose plugin:

   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER   # log out and in again afterwards
   ```

2. Create a folder and save the compose file above in it as `docker-compose.yml`:

   ```bash
   mkdir -p ~/sofabaton-x-server && cd ~/sofabaton-x-server
   nano docker-compose.yml
   ```

3. Start it:

   ```bash
   docker compose up -d
   docker compose logs -f    # Ctrl+C leaves the log view, the server keeps running
   ```

4. Open `http://<server-ip>:8480/` in a browser and add your hub (see [Add the hub](#add-the-hub)).

Update later with `docker compose pull && docker compose up -d`. The `data` folder keeps your settings.

### Synology DiskStation

1. File Station: create the folder `/docker/sofabaton-x-server` and inside it the subfolder `data`. Synology does not create it automatically; without it the start fails with "Bind mount failed … does not exist".
2. Container Manager → Project → Create. Name `sofabaton-x-server`, path = that folder, source "Create docker-compose.yml", paste the compose file above, finish.
3. Open `http://<NAS-IP>:8480/` and add your hub (see below).

Without a project: Container Manager → Registry → search `m3tac0de/sofabaton-x-server`, download `latest`, then Image → Run with **auto-restart**, network **host**, folder `/docker/sofabaton-x-server/data` mounted to `/data`, and the environment variable `SOFABATON_PORT` = `8480`.

Updates: Container Manager shows "Update available" for the image; update it and rebuild the project. The data folder is kept.

### Add the hub

Open `http://<server-ip>:8480/`. The hub should be found automatically (this is why the app has to be closed and the host has to be in the same network); add it and wait until it is shown as connected. If no hub is found, check the points in [Troubleshooting](#troubleshooting).

## 2. Install and configure the adapter

Install the adapter from the adapter list in ioBroker Admin (Adapters → search for "Sofabaton"). While it is only listed in the beta ("latest") repository, switch the repository to "latest" in the Admin system settings first. This needs Node.js ≥ 22, js-controller ≥ 6.0.11 and Admin ≥ 7.6.20. Create an instance, enter the server URL and use "Test connection".

| Setting | Meaning |
|---|---|
| Server URL | Base URL of the server, for example `http://192.168.1.10:8480`. Servers found via mDNS (`_sofabaton-x._tcp`) are offered in the drop-down. |
| API token | Only needed if you set up access in the server (Server settings → Access → Create token, `sbx_...`). Control commands work without it. |
| Test connection | Shows the server version and the registered hubs. |
| Reconnect delay | First wait after a lost connection; doubles up to 5 minutes. |
| Device power refresh | The hub does not report device power by itself. It is read after every activity change, after a power command and additionally at this interval (0 = only after changes, minimum 30 s). |
| Presses per volume step | How often `volumeUp`/`volumeDown` press the button per trigger (default 3), also per 10 % change of `remote.volume`. |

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

The adapter does not set smart names itself. You choose in the iot adapter which states Alexa gets, so nothing appears in Alexa that you did not ask for:

1. Open the settings of your iot instance and the tab for smart names (Alexa) and add the state you want.
2. Enter the name Alexa should use, for example "Watch TV".
3. Run "Alexa, discover devices" in the Alexa app, or use the scene search for scenes (see below).

Useful states:

- `<hub>.activities.<name>.active`: starts or stops an activity ("Alexa, turn on Watch TV"). Alexa (iot adapter, Alexa V3) has no TV type for on/off devices, so it appears as a socket. This only changes the icon in the Alexa app.
- `<hub>.devices.<name>.power`: switches a device on or off (only devices with a power behaviour). If a device has the same name as an activity, give them different smart names, because the iot adapter merges states with the same smart name into one Alexa device.
- `<hub>.remote.volumeUp`, `<hub>.remote.volumeDown` and `<hub>.remote.mute`: add them as scenes (type "scene"/button). Alexa keeps phrases like "volume up" for the Echo itself, even with a device name, so create an Alexa routine for each scene with your own phrase (for example "TV louder" → activate the scene). The buttons act on the running activity, so they work for every activity. `volumeUp` and `volumeDown` press the button several times per trigger (setting "Presses per volume step"). Alexa does not pick up scenes with "Alexa, discover devices"; run the scene search in the Alexa app instead (add a device and choose the type "Scene").

Smart names are written by the iot adapter into the state itself and are never changed by this adapter. Names that older versions of this adapter (up to 0.2.3) set automatically are removed once when you update; add the ones you want again in the iot adapter.

## Troubleshooting

- **No hub found / hub does not appear:** close the Sofabaton app on every phone and tablet (also in the background), power-cycle the hub if needed, and make sure the server host is in the same subnet as the hub. Check that the container really runs with `network_mode: host` (`docker inspect sofabaton-x-server | grep NetworkMode`).
- **Server runs inside a VM or LXC:** the VM/container must be attached to the LAN bridge with its own IP, not behind NAT, so that mDNS and the hub's call-back reach it.
- **Adapter cannot connect:** open `http://<server-ip>:8480/` in a browser from the ioBroker host; check firewall and port 8480.
- **`info.mode` is `observe`:** the Sofabaton app is connected; close it.

## Changelog

<!--
	Placeholder for the next version (at the beginning of the line):
	### **WORK IN PROGRESS**
-->
### **WORK IN PROGRESS**

- Background tasks no longer risk unhandled promise rejections.

### 0.2.8 (2026-12-18)

- Fixed: the translated names of the `info` objects are now also updated on existing instances (ioBroker repository check E6001).

### 0.2.7 (2026-12-18)

- Fixed: instances that had already run 0.2.5 skipped the smart name clean-up; it now runs once more.

### 0.2.6 (2026-12-18)

- Fixed: the clean-up of obsolete smart names from 0.2.5 did not remove them. Now it does (once, at the first start).

### 0.2.5 (2026-12-18)

- Removes the smart names that versions up to 0.2.3 wrote into the adapter's states (ioBroker repository check E1002), once at the first start. Add Alexa names in the iot adapter yourself.
- Translated the names of the `info` objects into all languages (ioBroker repository check E6001).

### 0.2.4 (2026-12-18)

- Breaking: the adapter no longer sets Alexa smart names automatically (the ioBroker repository check does not allow unknown keys in `common`). Add the states you want in the iot adapter yourself, see "Alexa" in the README. Existing smart names are left untouched. The settings "Offer activities / device power / volume as scenes", "Scene name prefix" and "Exclude from Alexa" are removed.

### 0.2.3 (2026-12-18)

- Object names are now translated into all 11 admin languages (requested by the ioBroker repository review)

### 0.2.2 (2026-12-18)

- Release workflow: the npm deployment is no longer skipped when GitHub cancels the macOS test jobs (no runner available)

### 0.2.1 (2026-12-17)

- Fix: the Alexa scene "mute" pressed another button (e.g. yellow) because the mute state had the role `media.mute`, which the iot adapter cannot map; it now has the role `button`

### 0.2.0 (2026-12-12)

- Documentation: installation guide for Raspberry Pi, Proxmox (VM/LXC) and generic Linux with Docker, adapter installation and troubleshooting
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
