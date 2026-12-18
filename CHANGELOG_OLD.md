# Older changes

The current changelog is in [README.md](README.md#changelog).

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
