# Older changes

The current changelog is in [README.md](README.md#changelog).
## 0.2.6 (2026-12-18)

- Fixed: the clean-up of obsolete smart names from 0.2.5 did not remove them. Now it does (once, at the first start).

## 0.2.5 (2026-12-18)

- Removes the smart names that versions up to 0.2.3 wrote into the adapter's states (ioBroker repository check E1002), once at the first start. Add Alexa names in the iot adapter yourself.
- Translated the names of the `info` objects into all languages (ioBroker repository check E6001).

## 0.2.4 (2026-12-18)

- Breaking: the adapter no longer sets Alexa smart names automatically (the ioBroker repository check does not allow unknown keys in `common`). Add the states you want in the iot adapter yourself, see "Alexa" in the README. Existing smart names are left untouched. The settings "Offer activities / device power / volume as scenes", "Scene name prefix" and "Exclude from Alexa" are removed.

## 0.2.3 (2026-12-18)

- Object names are now translated into all 11 admin languages (requested by the ioBroker repository review)

## 0.2.2 (2026-12-18)

- Release workflow: the npm deployment is no longer skipped when GitHub cancels the macOS test jobs (no runner available)

## 0.2.1 (2026-12-17)

- Fix: the Alexa scene "mute" pressed another button (e.g. yellow) because the mute state had the role `media.mute`, which the iot adapter cannot map; it now has the role `button`

## 0.2.0 (2026-12-12)

- Documentation: installation guide for Raspberry Pi, Proxmox (VM/LXC) and generic Linux with Docker, adapter installation and troubleshooting
- Faster installation from GitHub: npm no longer installs all development packages first
- Admin: help text below "Exclude from Alexa" is translated again
- New: remote buttons for the running activity (`remote.*`) and Alexa scenes for volume up/down and mute (trigger them with Alexa routines; works with iot 7.1.2 and newer)
- Device power is writable as long as the hub has not reported that the device has no power behaviour
- Smart names follow renames in the Sofabaton app while they are unchanged
- Repeated button presses (volume steps) are sent 400 ms apart, so the TV does not drop any
- A device named like an activity gets the Alexa name "<name> device" ("<name> Gerät" in German), so the iot adapter no longer merges both into one Alexa device

## 0.1.0 (2026-12-09)

- First version: activities with live sync, devices with power and all commands, macros, favorites, last Wifi Command press, automatic Alexa names
