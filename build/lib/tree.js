"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var tree_exports = {};
__export(tree_exports, {
  KEY: () => KEY,
  VOLUME_REST: () => VOLUME_REST,
  buildHubBase: () => buildHubBase,
  buildHubTree: () => buildHubTree,
  obsoleteIds: () => obsoleteIds
});
module.exports = __toCommonJS(tree_exports);
var import_api = require("./api");
var import_naming = require("./naming");
const KEY = {
  UP: 174,
  LEFT: 175,
  OK: 176,
  RIGHT: 177,
  DOWN: 178,
  BACK: 179,
  HOME: 180,
  MENU: 181,
  VOL_UP: 182,
  CH_UP: 183,
  MUTE: 184,
  VOL_DOWN: 185,
  CH_DOWN: 186,
  REW: 187,
  PAUSE: 188,
  FWD: 189,
  RED: 190,
  GREEN: 191,
  YELLOW: 192,
  BLUE: 193
};
const VOLUME_REST = 50;
const T = {
  info: { en: "Hub information", de: "Hub-Informationen" },
  connected: { en: "Hub connected to the server", de: "Hub mit dem Server verbunden" },
  mode: {
    en: "Connection mode (control, observe, disconnected)",
    de: "Verbindungsmodus (control, observe, disconnected)"
  },
  controllable: { en: "Hub accepts commands", de: "Hub nimmt Befehle an" },
  appConnected: { en: "Sofabaton app connected through the server", de: "Sofabaton-App \xFCber den Server verbunden" },
  catalogReady: { en: "Hub data loaded", de: "Hub-Daten geladen" },
  model: { en: "Model", de: "Modell" },
  firmware: { en: "Firmware version", de: "Firmware-Version" },
  hubName: { en: "Hub name", de: "Hub-Name" },
  currentActivity: { en: "Current activity", de: "Aktuelle Aktivit\xE4t" },
  currentActivityId: {
    en: "Current activity ID (0 = off), writable",
    de: "ID der aktuellen Aktivit\xE4t (0 = aus), schreibbar"
  },
  allOff: { en: "Stop the current activity", de: "Aktuelle Aktivit\xE4t beenden" },
  findRemote: { en: "Find the remote (beep)", de: "Fernbedienung suchen (Piepton)" },
  refresh: { en: "Reload hub data", de: "Hub-Daten neu laden" },
  lastPress: { en: "Last Wifi command press", de: "Letzter Tastendruck (Wifi Commands)" },
  pressLabel: { en: "Label", de: "Bezeichnung" },
  pressSlot: { en: "Slot", de: "Platz" },
  pressType: { en: "Press type (short, long)", de: "Art (short, long)" },
  pressDeviceKey: { en: "Wifi device key", de: "Schl\xFCssel des Wifi-Ger\xE4ts" },
  pressDeviceId: { en: "Hub device ID", de: "Ger\xE4te-ID im Hub" },
  pressCommandId: { en: "Command ID", de: "Befehls-ID" },
  pressTime: { en: "Time of the press", de: "Zeitpunkt" },
  pressJson: { en: "Press event (JSON)", de: "Tastendruck (JSON)" },
  activities: { en: "Activities", de: "Aktivit\xE4ten" },
  devices: { en: "Devices", de: "Ger\xE4te" },
  active: { en: "Activity running", de: "Aktivit\xE4t l\xE4uft" },
  macros: { en: "Macros", de: "Makros" },
  favorites: { en: "Favorites", de: "Favoriten" },
  power: { en: "Power", de: "Ein/Aus" },
  commands: { en: "Commands", de: "Befehle" },
  remote: { en: "Remote buttons (running activity)", de: "Fernbedienungstasten (laufende Aktivit\xE4t)" },
  volume: {
    en: "Volume (relative: higher = volume up, lower = volume down)",
    de: "Lautst\xE4rke (relativ: h\xF6her = lauter, niedriger = leiser)"
  },
  mute: { en: "Mute (sends the mute button)", de: "Stumm (dr\xFCckt die Stummtaste)" }
};
function channel(id, name, native = {}) {
  return { id, obj: { type: "channel", common: { name }, native } };
}
function folder(id, name) {
  return { id, obj: { type: "folder", common: { name }, native: {} } };
}
function state(id, common, native = {}, action) {
  return {
    id,
    obj: {
      type: "state",
      common: { read: true, write: false, ...common },
      native
    },
    action
  };
}
function button(id, name, native, action) {
  return state(id, { name, type: "boolean", role: "button", read: false, write: true }, native, action);
}
const REMOTE_KEYS = [
  ["volumeUp", { en: "Volume up", de: "Lauter" }, "button.volume.up", KEY.VOL_UP],
  ["volumeDown", { en: "Volume down", de: "Leiser" }, "button.volume.down", KEY.VOL_DOWN],
  ["channelUp", { en: "Channel up", de: "Kanal hoch" }, "button", KEY.CH_UP],
  ["channelDown", { en: "Channel down", de: "Kanal runter" }, "button", KEY.CH_DOWN],
  ["up", { en: "Up", de: "Hoch" }, "button", KEY.UP],
  ["down", { en: "Down", de: "Runter" }, "button", KEY.DOWN],
  ["left", { en: "Left", de: "Links" }, "button", KEY.LEFT],
  ["right", { en: "Right", de: "Rechts" }, "button", KEY.RIGHT],
  ["ok", { en: "OK", de: "OK" }, "button", KEY.OK],
  ["back", { en: "Back", de: "Zur\xFCck" }, "button", KEY.BACK],
  ["home", { en: "Home", de: "Home" }, "button", KEY.HOME],
  ["menu", { en: "Menu", de: "Men\xFC" }, "button", KEY.MENU],
  ["playPause", { en: "Play/Pause", de: "Wiedergabe/Pause" }, "button.pause", KEY.PAUSE],
  ["rewind", { en: "Rewind", de: "Zur\xFCckspulen" }, "button.fastreverse", KEY.REW],
  ["forward", { en: "Fast forward", de: "Vorspulen" }, "button.fastforward", KEY.FWD],
  ["red", { en: "Red", de: "Rot" }, "button", KEY.RED],
  ["green", { en: "Green", de: "Gr\xFCn" }, "button", KEY.GREEN],
  ["yellow", { en: "Yellow", de: "Gelb" }, "button", KEY.YELLOW],
  ["blue", { en: "Blue", de: "Blau" }, "button", KEY.BLUE]
];
function buildRemote(hubId, scenes) {
  const r = `${(0, import_naming.hubSegment)(hubId)}.remote`;
  const objects = [channel(r, T.remote)];
  const sceneOf = {
    volumeUp: { key: `${hubId}:remote:up`, group: "remote", name: scenes.up, smartType: "SCENE_TRIGGER" },
    volumeDown: { key: `${hubId}:remote:down`, group: "remote", name: scenes.down, smartType: "SCENE_TRIGGER" }
  };
  for (const [id, name, role, code] of REMOTE_KEYS) {
    const spec = state(
      `${r}.${id}`,
      { name, type: "boolean", role, read: false, write: true },
      { buttonCode: code },
      sceneOf[id] ? { kind: "key", hubId, code, volumeStep: true } : { kind: "key", hubId, code }
    );
    objects.push(sceneOf[id] ? { ...spec, alexa: sceneOf[id] } : spec);
  }
  objects.push(
    state(
      `${r}.volume`,
      {
        name: T.volume,
        type: "number",
        role: "level.volume",
        write: true,
        min: 0,
        max: 100,
        unit: "%",
        def: VOLUME_REST
      },
      {},
      { kind: "volume", hubId }
    )
  );
  objects.push({
    ...state(
      `${r}.mute`,
      { name: T.mute, type: "boolean", role: "media.mute", write: true, def: false },
      { buttonCode: KEY.MUTE },
      { kind: "mute", hubId }
    ),
    alexa: { key: `${hubId}:remote:mute`, group: "remote", name: scenes.mute, smartType: "SCENE_TRIGGER" }
  });
  return objects;
}
function buildHubBase(hubId, hubName, scenes) {
  const h = (0, import_naming.hubSegment)(hubId);
  return [
    { id: h, obj: { type: "device", common: { name: hubName || hubId }, native: { hubId } } },
    channel(`${h}.info`, T.info),
    state(`${h}.info.connected`, { name: T.connected, type: "boolean", role: "indicator.reachable" }),
    state(`${h}.info.mode`, {
      name: T.mode,
      type: "string",
      role: "text",
      states: { control: "control", observe: "observe", disconnected: "disconnected" }
    }),
    state(`${h}.info.controllable`, { name: T.controllable, type: "boolean", role: "indicator" }),
    state(`${h}.info.appConnected`, { name: T.appConnected, type: "boolean", role: "indicator" }),
    state(`${h}.info.catalogReady`, { name: T.catalogReady, type: "boolean", role: "indicator" }),
    state(`${h}.info.model`, { name: T.model, type: "string", role: "info.model" }),
    state(`${h}.info.firmware`, { name: T.firmware, type: "string", role: "info.firmware" }),
    state(`${h}.info.name`, { name: T.hubName, type: "string", role: "info.name" }),
    state(`${h}.currentActivity`, { name: T.currentActivity, type: "string", role: "text" }),
    state(
      `${h}.currentActivityId`,
      { name: T.currentActivityId, type: "number", role: "level", write: true, def: 0 },
      {},
      { kind: "currentActivityId", hubId }
    ),
    button(`${h}.allOff`, T.allOff, {}, { kind: "allOff", hubId }),
    button(`${h}.findRemote`, T.findRemote, {}, { kind: "findRemote", hubId }),
    button(`${h}.refresh`, T.refresh, {}, { kind: "refresh", hubId }),
    channel(`${h}.lastPress`, T.lastPress),
    state(`${h}.lastPress.label`, { name: T.pressLabel, type: "string", role: "text" }),
    state(`${h}.lastPress.slot`, { name: T.pressSlot, type: "number", role: "value" }),
    state(`${h}.lastPress.pressType`, { name: T.pressType, type: "string", role: "text" }),
    state(`${h}.lastPress.deviceKey`, { name: T.pressDeviceKey, type: "string", role: "text" }),
    state(`${h}.lastPress.deviceId`, { name: T.pressDeviceId, type: "number", role: "value" }),
    state(`${h}.lastPress.commandId`, { name: T.pressCommandId, type: "number", role: "value" }),
    state(`${h}.lastPress.time`, { name: T.pressTime, type: "number", role: "date" }),
    state(`${h}.lastPress.json`, { name: T.pressJson, type: "string", role: "json" }),
    folder(`${h}.activities`, T.activities),
    folder(`${h}.devices`, T.devices),
    ...buildRemote(hubId, scenes)
  ];
}
function buildHubTree(catalog) {
  const { hubId } = catalog;
  const h = (0, import_naming.hubSegment)(hubId);
  const objects = buildHubBase(hubId, catalog.hubName, catalog.scenes);
  const completePrefixes = [];
  const unknownPrefixes = [];
  if (catalog.activities) {
    completePrefixes.push(`${h}.activities`);
    const keys = (0, import_naming.uniqueSegments)(
      catalog.activities,
      (a) => a.name,
      (a) => a.activity_id,
      "activity_"
    );
    for (const activity of catalog.activities) {
      const a = `${h}.activities.${keys.get(activity)}`;
      const id = activity.activity_id;
      objects.push(channel(a, activity.name, { activityId: id }));
      objects.push({
        ...state(
          `${a}.active`,
          { name: T.active, type: "boolean", role: "switch", write: true, def: false },
          { activityId: id },
          { kind: "activity", hubId, activityId: id }
        ),
        alexa: { key: `${hubId}:a${id}`, group: "activities", name: activity.name }
      });
      const macros = catalog.macros.get(id);
      const favorites = catalog.favorites.get(id);
      if (!macros) {
        unknownPrefixes.push(`${a}.macros`);
      }
      if (!favorites) {
        unknownPrefixes.push(`${a}.favorites`);
      }
      if (macros) {
        completePrefixes.push(`${a}.macros`);
        objects.push(channel(`${a}.macros`, T.macros));
        const mk = (0, import_naming.uniqueSegments)(
          macros,
          (m) => m.label,
          (m) => m.command_id,
          "macro_"
        );
        for (const macro of macros) {
          objects.push(
            button(
              `${a}.macros.${mk.get(macro)}`,
              macro.label || `Macro ${macro.command_id}`,
              { entityId: id, commandId: macro.command_id },
              { kind: "send", hubId, entityId: id, commandId: macro.command_id }
            )
          );
        }
      }
      if (favorites) {
        completePrefixes.push(`${a}.favorites`);
        objects.push(channel(`${a}.favorites`, T.favorites));
        const fk = (0, import_naming.uniqueSegments)(
          favorites,
          (f) => f.label,
          (f) => `${f.device_id}_${f.command_id}`,
          "favorite_"
        );
        for (const favorite of favorites) {
          objects.push(
            button(
              `${a}.favorites.${fk.get(favorite)}`,
              favorite.label || `Favorite ${favorite.command_id}`,
              { entityId: favorite.device_id, commandId: favorite.command_id },
              { kind: "send", hubId, entityId: favorite.device_id, commandId: favorite.command_id }
            )
          );
        }
      }
    }
  }
  if (catalog.devices) {
    completePrefixes.push(`${h}.devices`);
    const keys = (0, import_naming.uniqueSegments)(
      catalog.devices,
      (d) => d.name,
      (d) => d.device_id,
      "device_"
    );
    for (const device of catalog.devices) {
      const d = `${h}.devices.${keys.get(device)}`;
      const id = device.device_id;
      const controllable = (0, import_api.hasPowerControl)(device);
      objects.push(
        channel(d, device.name, {
          deviceId: id,
          brand: device.brand,
          deviceClass: device.device_class
        })
      );
      const power = state(
        `${d}.power`,
        { name: T.power, type: "boolean", role: "switch.power", write: controllable },
        { deviceId: id, powerControl: controllable },
        { kind: "power", hubId, deviceId: id, controllable }
      );
      objects.push(
        controllable ? { ...power, alexa: { key: `${hubId}:d${id}`, group: "devices", name: device.name } } : power
      );
      const commands = catalog.commands.get(id);
      if (!commands) {
        unknownPrefixes.push(`${d}.commands`);
      }
      if (commands) {
        completePrefixes.push(`${d}.commands`);
        objects.push(channel(`${d}.commands`, T.commands));
        const ck = (0, import_naming.uniqueSegments)(
          commands,
          (c) => c.label,
          (c) => c.command_id,
          "command_"
        );
        for (const command of commands) {
          objects.push(
            button(
              `${d}.commands.${ck.get(command)}`,
              command.label || `Command ${command.command_id}`,
              { entityId: id, commandId: command.command_id },
              { kind: "send", hubId, entityId: id, commandId: command.command_id }
            )
          );
        }
      }
    }
  }
  return { hubKey: h, objects, completePrefixes, unknownPrefixes };
}
function obsoleteIds(existing, tree) {
  const wanted = new Set(tree.objects.map((o) => o.id));
  const under = (id, prefix) => id === prefix || id.startsWith(`${prefix}.`);
  return existing.filter(
    (id) => !wanted.has(id) && tree.completePrefixes.some((prefix) => id.startsWith(`${prefix}.`)) && !tree.unknownPrefixes.some((prefix) => under(id, prefix))
  );
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  KEY,
  VOLUME_REST,
  buildHubBase,
  buildHubTree,
  obsoleteIds
});
//# sourceMappingURL=tree.js.map
