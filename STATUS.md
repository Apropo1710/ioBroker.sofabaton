# Project status – ioBroker.sofabaton

Adapter version **0.2.10** (published on npm), changes for the next version on `main` · Branch **`main`**

This is the only status file of the project. It describes the current state, not the way there.

## Overview

- Controls Sofabaton hubs through the "Sofabaton X Server" (Docker `m3tac0de/sofabaton-x-server`, API 1, tested with server 0.3.0 on the device and server 0.4.0 with a simulated hub).
- Installation guide (README, `docs/de/README.md`): server on Raspberry Pi, Linux, Proxmox (VM/LXC) and Synology; only the Synology variant has been tried on real hardware.
- Installation in ioBroker: adapter list in Admin (repository "latest") once the adapter has been accepted; until then only Admin → "Install from custom URL" → GitHub.
- Requirements: Node.js ≥ 22, js-controller ≥ 6.0.11, Admin ≥ 7.6.20.
- Test device: Sofabaton X1S. X1 and X2 use the same API but are untested.

## Features

| Feature | State |
|---|---|
| Connection to the server and WebSocket events | confirmed on the X1S |
| Reconnect with increasing delay (up to 5 min), followed by a complete synchronisation | server restart confirmed on the X1S (connection is back after about 30 s, synchronisation works); failed connection attempts (Node.js 22 reports them only as an error) are covered by a unit test with a real WebSocket and by the controller test, not confirmed on the device |
| Lost connection without the server closing it: noticed with the next failed request, at the latest by the check every 60 s, then reconnect; a connection attempt without an answer is given up after 15 s | implemented, covered by the controller test, not confirmed on the device |
| Failed synchronisation while connected is repeated with increasing delay (30 s up to 1 h); also if only single lists could not be read; commands of objects that could not be read stay usable | implemented, covered by the controller test, not confirmed on the device |
| `info.unreachable` (hub or server not reachable) | "reachable" confirmed on the X1S; the failure is only covered by the controller test |
| Hub information (`info.*`: connected, mode, controllable, app connected, model, firmware) | confirmed on the X1S |
| Object tree: activities and devices are created from the hub; `currentActivity` and `currentActivityId` show the running activity | confirmed on the X1S |
| Starting an activity with `activities.*.active`, `allOff` | confirmed on the X1S |
| Synchronisation through `activity_changed` (activity changed on the remote) | confirmed on the X1S |
| Switching off an activity that is still starting; a switched activity keeps its state until the hub confirms the change (at most 60 s); an activity whose start timed out can be stopped; the last activity is kept until the server has read the hub | implemented, covered by the controller test, not confirmed on the device |
| Events and power changes that arrive while the hub data is loading win over the older values; a hub removed meanwhile gets no objects again | implemented, covered by the controller test, not confirmed on the device |
| Switching the activity with `currentActivityId` (values that are not numbers are rejected) | implemented, covered by the controller test, not confirmed on the device |
| Macros of each activity as buttons | confirmed on the X1S |
| Favorites of each activity as buttons | objects are created on the X1S; pressing them is not confirmed on the device |
| Devices with all commands as buttons | confirmed on the X1S |
| Commands of a hub are sent one after another in the order they were written | implemented, covered by the controller test, not confirmed on the device |
| `refresh`: the server reads the hub again (`/snapshot/refresh`), then the lists are loaded; without the needed token only the stored lists | implemented, covered by the controller test, not confirmed on the device |
| Buttons react to `true` only, `false` (release of a button in a visualization) is ignored | implemented, covered by the controller test, not confirmed on the device |
| Device on/off (`devices.*.power`) through the power macros of the hub (key codes 198/199); read-only if the hub reports no on/off behaviour (the server sometimes delivers it later, unknown counts as switchable); the state is read after an activity change, after a command (also one that timed out), after loading, after closing the app and cyclically (default 300 s) | confirmed on the X1S (Vu+ on and off, state is correct) |
| Button `activities.*.start` for each activity, can be added as an Alexa scene in the iot adapter | confirmed on the X1S (scene added and found) |
| Alexa scenes for volume up, volume down and mute (states `remote.*`, added as scenes in the iot adapter by the user) through Alexa routines; volume up/down press the key several times, 400 ms apart | confirmed on the X1S (with the names that used to be set automatically) |
| Other remote keys for the running activity (`remote.*`), relative volume `remote.volume`; volume values that follow each other within 1 s count as one movement | implemented, covered by the controller test, not confirmed on the device |
| `lastPress.*` from `press` events (Wifi Commands) | implemented, not confirmed on the device |
| Smart names are only set by the user in the iot adapter; the adapter does not write or change them | confirmed on the X1S (names survive the update) |
| Admin: server URL with mDNS search, token, connection test, volume steps | implemented, not confirmed on the device; the search with an occupied mDNS port is covered by a unit test |
| Renamed or deleted activities, devices and commands are updated or removed, also in the value list of `currentActivityId`; hubs that are no longer registered in the server are removed. Objects with custom settings (`common.custom`) are kept with a warning in the log; if the server reports no hub, nothing is deleted | implemented, covered by the controller test, not confirmed on the device |
| Names changed by the user are kept; only names from the hub are updated | implemented, covered by the controller test |

## Known limitations

- The hub allows only one connection: while the Sofabaton app is connected through the server (`info.mode` = `observe`), ioBroker can only read.
- The hub does not report normal IR key presses; only keys with an assigned Wifi Command appear in `lastPress`.
- If activities are started with ioBroker and with the remote within a few seconds, a late report of the hub cannot be told apart from a new choice on the remote. `allOff` then follows the last report, so an earlier start can still come on.
- The on/off state of a device is not reported as an event but has to be read.
- Object IDs are made from the names in the hub; renaming something in the app therefore creates a new object, unless only upper and lower case change.
- Alexa V3 in the iot adapter has no TV type. The user adds activities (through `activities.*.start`) and "all off" as scenes (button) in the iot adapter; device on/off appears as a socket.
- The hub knows neither an absolute volume nor a mute state; `remote.volume` and `remote.mute` only press keys.
- Alexa does not forward "<name> louder" to iot, not even for a speaker device, but changes the volume of the Echo (checked on the device). Hence scenes plus Alexa routines.

## Open points

- Deliberately not tested (decision of the owner): favorites, switching the activity with `currentActivityId`, `remote.*` (except volume up, volume down and mute), `lastPress`, behaviour while the app is open (according to the README the app has to be closed).
- npm: published with Trusted Publishing (workflow `test-and-release.yml`), no token in the workflow. Bluefox is an npm maintainer (required for the listing).
- The request to add the adapter to the ioBroker repository (latest) is pending (pull request at ioBroker/ioBroker.repositories). Next steps: release the fixes, then attach a new report and object export and ask for the re-review.
- Before every review request, run the repository checker and the review skill of the ioBroker team (`iobroker-bot-orga/myClaude`). The skill has to be run by a fresh session that did not write the code.
- The object export must not contain a `smartName` set by the user (object check E1002), so create it from a fresh second instance.
- The macOS tests run in the job `adapter-tests` (matrix with macOS, `continue-on-error`) because the ioBroker check requires it; if GitHub cancels a macOS job for lack of a runner, the cancelled jobs have to be restarted so that the release is published.
- After the listing: contribute the detection of the server to the ioBroker discovery adapter.
- Later: offer macros as Alexa scenes as well, so that Alexa routines can trigger them with their own phrase (e.g. a Netflix macro that selects the profile).
- Later: integration into HomePilot.
