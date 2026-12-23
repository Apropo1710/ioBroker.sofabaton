![Logo](admin/sofabaton.png)

# ioBroker.sofabaton

[![NPM version](https://img.shields.io/npm/v/iobroker.sofabaton.svg)](https://www.npmjs.com/package/iobroker.sofabaton)
[![Downloads](https://img.shields.io/npm/dm/iobroker.sofabaton.svg)](https://www.npmjs.com/package/iobroker.sofabaton)
![Number of Installations](https://iobroker.live/badges/sofabaton-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/sofabaton-stable.svg)

**Tests:** ![Test and Release](https://github.com/Apropo1710/ioBroker.sofabaton/workflows/Test%20and%20Release/badge.svg)

## Sofabaton adapter for ioBroker

Control [Sofabaton](https://www.sofabaton.com/) X1, X1S and X2 universal remote hubs from ioBroker: start and stop activities, switch devices on and off, send every learned command, macro and favorite, and react to remote button presses. Changes made with the physical remote show up in ioBroker immediately, and activities, device power and the volume buttons can be offered to Alexa through the iot adapter (see Alexa below).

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

1. Install Docker with the compose plugin (skip if it is already installed). Follow the official instructions for your system: [Install Docker Engine](https://docs.docker.com/engine/install/). For Raspberry Pi OS (64-bit) use the Debian instructions. To run the commands below as a normal user, also see [Post-installation steps](https://docs.docker.com/engine/install/linux-postinstall/).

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
| Server URL | Base URL of the server, for example `http://192.168.1.10:8480`. Without a port and path, 8480 is used for `http://`; `https://` uses 443 unless you enter a port. A user name and password in the URL are not supported. Servers found via mDNS (`_sofabaton-x._tcp`) are offered in the drop-down. |
| API token | Only needed if you set up access in the server (Server settings → Access → Create token, `sbx_...`). Control commands work without it, `<hub>.refresh` needs it. |
| Test connection | Shows the server version and the registered hubs. |
| Reconnect delay | First wait after a lost connection; doubles up to 5 minutes (1 to 300 s). |
| Device power refresh | The hub does not report device power by itself. It is read after every activity change, after a power command and additionally at this interval (0 = only after changes, otherwise 30 to 3600 s). |
| Presses per volume step | How often `volumeUp`/`volumeDown` press the button per trigger (1 to 10, default 3), also per 10 % change of `remote.volume`. One change of `remote.volume` presses the button at most 20 times. |

## Objects

`<hub>` is the hub's ID in the server (its MAC address without separators, for example `e26a44861b45`; if a hub was added by its IP address, the ID can change once when the server has learned the MAC address). Activity, device and command IDs are made from their names; the hub's numeric IDs are kept in each object's `native` part. Write `true` to press a button.

| Object | Type | Description |
|---|---|---|
| `info.connection` | boolean | Event stream to the server is connected |
| `<hub>.info.connected` | boolean | Hub is connected to the server |
| `<hub>.info.unreachable` | boolean | The opposite: hub or server cannot be reached |
| `<hub>.info.mode` | string | `control` (ioBroker can control), `observe` (Sofabaton app connected, read only), `disconnected` |
| `<hub>.info.controllable`, `appConnected`, `catalogReady` | boolean | Hub status |
| `<hub>.info.model`, `firmware`, `name` | string | Hub information |
| `<hub>.currentActivity` | string | Name of the running activity, empty when everything is off. While the hub cannot be reached or is still being read, the activity states keep their last value |
| `<hub>.currentActivityId` | number | ID of the running activity (0 = off). Write an ID to start it, 0 to stop |
| `<hub>.allOff` | button | Stop the running activity, also one that is still starting. If activities were started with ioBroker and with the remote within a few seconds, one of them can still come on afterwards; write `true` again then |
| `<hub>.findRemote` | button | Let the remote beep |
| `<hub>.refresh` | button | Let the server read all data from the hub again, then update the objects. Use it after changes in the Sofabaton app (close the app first); it can take some minutes. If access is set up in the server, this needs the API token |
| `<hub>.activities.<activity>.active` | switch | Activity running; write `true` to start, `false` to stop |
| `<hub>.activities.<activity>.start` | button | Start the activity (for Alexa scenes, see "Alexa") |
| `<hub>.activities.<activity>.macros.<macro>` | button | Run the macro |
| `<hub>.activities.<activity>.favorites.<favorite>` | button | Send the favorite |
| `<hub>.devices.<device>.power` | switch | Device power, sent through the hub's power-on/off macros. Read only (role `indicator`) when the hub reports that no power behaviour is set up for the device |
| `<hub>.devices.<device>.commands.<command>` | button | Send the command |
| `<hub>.remote.*` | button | Remote buttons for the running activity: `volumeUp`, `volumeDown`, `channelUp`, `channelDown`, `up`, `down`, `left`, `right`, `ok`, `back`, `home`, `menu`, `playPause`, `rewind`, `forward`, `red`, `green`, `yellow`, `blue`. The hub sends each one to the device the activity assigns to that button. `volumeUp`/`volumeDown` press "Presses per volume step" times |
| `<hub>.remote.volume` | number | Relative volume: a higher value than 50 presses volume up, a lower one volume down. Values that follow each other within 1 s (slider) count as one movement, then it returns to 50. 0 presses mute, the next value presses it again. A 0 within 3 s after `remote.mute` is ignored, because the iot adapter writes both |
| `<hub>.remote.mute` | boolean | Presses the mute button (the hub knows no mute state) |
| `<hub>.lastPress.*` | | Last press of a button assigned to a **Wifi Command** (label, slot, pressType, deviceKey, deviceId, commandId, time, json) |

### Synchronisation with the remote

Activity changes made with the remote, the app or another client arrive as events and update `active`, `currentActivity` and `currentActivityId` right away. After a lost connection the adapter reconnects with increasing delays and reloads everything. Renamed activities, devices and commands are updated, deleted ones are removed automatically.

The server keeps the lists it has read from the hub and is not told about every change made in the Sofabaton app. After such changes, close the app and write `true` to `<hub>.refresh` (or use "Refresh all" in the server's control panel).

Activity, device and command IDs are made from their names. If you rename something in the Sofabaton app (more than upper and lower case), it gets a new object, and the old one is removed. Settings you made on the old object (for example an Alexa smart name) have to be made again, and scripts have to use the new ID. If two activities, devices or commands have the same name, the numeric ID is appended to both; if only one of them is left later, it loses the number again.

The hub reports an activity as running only when it has finished starting. Remote buttons (`<hub>.remote.*`) that are pressed before that are ignored (for at most 60 s if the hub never reports it), so scripts should wait until `<hub>.currentActivity` shows its name.

Commands are sent one after another. A command that has to wait longer than 30 s, or that was waiting for a command the server did not answer, is dropped with a warning in the log.

Objects with custom settings of another adapter (for example logging with history or sql) are never deleted: the adapter writes a warning to the log and leaves the object to you. If the server reports no hub at all, nothing is deleted. Names you give to the fixed objects (for example "Power" or "Hub information") stay as they are; only names that come from the hub follow the hub.

### Remote buttons → ioBroker

The hub does not report ordinary IR button presses. To trigger ioBroker from a remote button, create a **Wifi Command** in the server's control panel (tab "Wifi Commands"), assign it to a button and sync it to the hub. Every press then updates `<hub>.lastPress.*`. If you change the Wifi Commands, sync them again: the adapter ignores presses that do not match the synced state.

### Limitation: one connection

The hub allows only one connection. While the Sofabaton app is connected through the server, `info.mode` is `observe`: ioBroker shows the current state but cannot send commands. Close the app and control works again.

### Alexa

The adapter does not set smart names itself. You choose in the iot adapter which states Alexa gets, so nothing appears in Alexa that you did not ask for:

1. Open the settings of your iot instance and the tab for smart names (Alexa) and add the state you want.
2. Enter the name Alexa should use, for example "Watch TV".
3. Switches and sockets are found by "Alexa, discover devices". Scenes are not: open the scene list in the Alexa app (see below).

Useful states:

- `<hub>.activities.<name>.start`: starts an activity. Add it as a scene (type "Scene (button)"; the iot adapter only offers a scene for states with the role "button"): Alexa confirms with a short tone and "Alexa, turn on Watch TV" starts the activity. A Sofabaton activity has no "off" of its own: you end it by starting another activity or with `<hub>.allOff`.
- `<hub>.allOff`: ends the running activity. Add it as a scene as well (for example "Everything off").
- `<hub>.devices.<name>.power`: switches a device on or off (only devices with a power behaviour). If a device has the same name as an activity, give them different smart names, because the iot adapter merges states with the same smart name into one Alexa device.
- `<hub>.remote.volumeUp`, `<hub>.remote.volumeDown` and `<hub>.remote.mute`: add them as scenes (type "scene"/button). Alexa keeps phrases like "volume up" for the Echo itself, even with a device name, so create an Alexa routine for each scene with your own phrase (for example "TV louder" → activate the scene). The buttons act on the running activity, so they work for every activity. `volumeUp` and `volumeDown` press the button several times per trigger (adapter setting "Presses per volume step", 1 to 10, default 3: in the Admin open Instances, click the wrench icon of `sofabaton.0` and change the value there; raise it if one scene changes the volume too little). Alexa does not pick up scenes with "Alexa, discover devices". In the Alexa app open the Devices tab, scroll to the bottom, tap "Show all scenes" and start the search there (the menus change now and then). If a scene exists twice, delete the old ones first. Alexa starts a scene with "Alexa, turn on <scene name>"; for a phrase of your own, use a routine as described above.

Smart names are written by the iot adapter into the state itself and are never changed by this adapter.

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

- Fixed: with Node.js 22 the adapter did not reconnect after a failed connection attempt, for example when the server started later than ioBroker.
- Fixed: activity changes that arrive while the hub data is loading are no longer overwritten with an older state.
- Fixed: an activity can be switched off while it is still starting, and switched activities keep their state until the hub confirms the change (at most 60 s).
- Fixed: the device power states are read from the hub after every load and when the Sofabaton app is closed, and no longer overwritten with an older state.
- Fixed: the device power states are also read again after a power command that timed out.
- Fixed: after a restart of the server the running activity is kept until the server has read the hub, instead of being shown as off.
- Fixed: moving a slider for `<hub>.remote.volume` presses the buttons as often as one change to the same value.
- Fixed: written activity and power states are not reset while their commands are waiting for earlier ones.
- Fixed: `<hub>.currentActivityId` follows the hub when everything is switched off while an activity is starting.
- Fixed: the server's older power states are not used when the Sofabaton app is opened after a power command.
- Fixed: the name of the hub object follows a new name in the hub with `<hub>.refresh`.
- The log says when a command was refused because the hub is not connected.
- The address of the control panel (`.../ui/#/...`) can be used as server URL.
- Fixed: favorites are no longer deleted when the server cannot read them from the hub.
- Fixed: `<hub>.currentActivityId` is not confirmed before the running activity is known.
- Fixed: `<hub>.allOff` also stops an activity that was starting or running before a start that the hub did not carry out.
- Fixed: remote buttons are ignored while the hub is starting another activity, as documented.
- Fixed: a server URL with a password is rejected and not written to the log.
- Fixed: the message about the connected Sofabaton app appears once for each hub.
- Fixed: new activity states are no longer shown as off before the running activity is known.
- Fixed: an activity whose start was not answered in time can be switched off.
- Fixed: the cyclic power refresh no longer resets a device that was just switched.
- Fixed: a volume change within 3 s after `<hub>.remote.mute` is no longer ignored.
- Fixed: an API token with characters that are not allowed is reported in the log, without showing it.
- Fixed: all connection states below `<hub>.info` are reset when the server cannot be reached.
- Fixed: objects of a hub that is removed while its data is loading are not created again.
- Fixed: a value for `<hub>.currentActivityId` that is not a number no longer stops the running activity.
- Fixed: quick changes of `<hub>.remote.volume` (slider) and repeated button presses are sent one after another.
- A lost connection is noticed within about a minute, also when no command is sent; a connection attempt that is not answered is given up after 15 s.
- "Test connection" reports when another web server answers.
- Fixed: commands written shortly after each other are sent in this order. If the server does not answer a command, the ones waiting for it are dropped.
- Fixed: `<hub>.refresh` lets the server read the hub again, so changes made in the Sofabaton app arrive.
- Fixed: `<hub>.remote.volume` no longer presses mute when the mute was ended in another way.
- Fixed: port 80 can be used in the server URL.
- Fixed: a name that only changes its upper and lower case keeps its object ID.
- Buttons are pressed by `true` only; writing `false` does nothing.
- After a start without a connection the log shows a warning that the server cannot be reached.
- Buttons in `<hub>.remote` and `<hub>.allOff` are only confirmed (ack) when something was sent.
- When the instance stops, `info.connection` and the hubs are shown as not connected.
- Fixed: the search for servers in the settings no longer stops the adapter when another program uses the mDNS port exclusively.
- Fixed: activities deleted in the Sofabaton app also disappear from the list of `<hub>.currentActivityId`.
- A failed synchronisation is repeated automatically, also when only some lists (commands, macros, favorites) could not be read.
- A command that cannot be executed because the hub has not been loaded or the object no longer exists is reported in the log.
- Documentation: one change of `<hub>.remote.volume` presses the button at most 20 times.
- Documentation: Docker is installed with the official instructions; renaming in the Sofabaton app is explained.

### 0.2.10 (2026-12-23)

- New: `<hub>.info.unreachable` shows that a hub or the server cannot be reached.
- Objects with custom settings (for example history or sql logging) are no longer deleted when the device, activity or hub disappears; nothing is deleted when the server reports no hub.
- Names changed by the user are kept; only names that come from the hub are updated.
- A server that disappears without closing the connection is noticed at the next failed request, and the adapter reconnects.
- The power state of devices without a power behaviour now has the role `indicator`.
- The limits of all numeric settings are also checked by the adapter.
- Removed the clean-up of smart names written by versions up to 0.2.3.

### 0.2.9 (2026-12-19)

- New: every activity has a `start` button state, so it can be added as an Alexa scene in the iot adapter.
- Background tasks no longer risk unhandled promise rejections.

### 0.2.8 (2026-12-18)

- Fixed: the translated names of the `info` objects are now also updated on existing instances (ioBroker repository check E6001).

### 0.2.7 (2026-12-18)

- Fixed: instances that had already run 0.2.5 skipped the smart name clean-up; it now runs once more.

### 0.2.6 (2026-12-18)

- Fixed: the clean-up of obsolete smart names from 0.2.5 did not remove them. Now it does (once, at the first start).

Older changes: [CHANGELOG_OLD.md](CHANGELOG_OLD.md)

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
