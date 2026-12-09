/**
 * Builds the desired ioBroker object tree of one hub from its catalog.
 *
 * Pure function: no adapter access, so the structure is unit tested.
 */

import type { Activity, Command, Device, Favorite, Macro } from "./api";
import { hasPowerControl } from "./api";
import { hubSegment, uniqueSegments } from "./naming";
import type { SmartType } from "./smartname";

/** What writing a state does. */
export type Action =
	| { kind: "activity"; hubId: string; activityId: number }
	| { kind: "send"; hubId: string; entityId: number; commandId: number }
	| { kind: "power"; hubId: string; deviceId: number; controllable: boolean }
	| { kind: "key"; hubId: string; code: number; volumeStep?: boolean }
	| { kind: "volume"; hubId: string }
	| { kind: "mute"; hubId: string }
	| { kind: "currentActivityId"; hubId: string }
	| { kind: "allOff"; hubId: string }
	| { kind: "findRemote"; hubId: string }
	| { kind: "refresh"; hubId: string };

/** Marks a state that may get an Alexa smart name. */
export interface AlexaCandidate {
	/** Stable key: `<hubId>:a<id>`, `<hubId>:d<id>` or `<hubId>:remote:<up|down|mute>`. */
	key: string;
	group: "activities" | "devices" | "remote";
	name: string;
	/** Default SWITCH */
	smartType?: SmartType;
}

/** Hub button codes (shared by X1, X1S and X2), sent to the running activity. */
export const KEY = {
	UP: 0xae,
	LEFT: 0xaf,
	OK: 0xb0,
	RIGHT: 0xb1,
	DOWN: 0xb2,
	BACK: 0xb3,
	HOME: 0xb4,
	MENU: 0xb5,
	VOL_UP: 0xb6,
	CH_UP: 0xb7,
	MUTE: 0xb8,
	VOL_DOWN: 0xb9,
	CH_DOWN: 0xba,
	REW: 0xbb,
	PAUSE: 0xbc,
	FWD: 0xbd,
	RED: 0xbe,
	GREEN: 0xbf,
	YELLOW: 0xc0,
	BLUE: 0xc1,
} as const;

/** Value the virtual volume level returns to after each change. */
export const VOLUME_REST = 50;

export interface ObjectSpec {
	/** ID relative to the adapter namespace. */
	id: string;
	obj: ioBroker.SettableObject;
	action?: Action;
	alexa?: AlexaCandidate;
}

export interface HubCatalog {
	hubId: string;
	hubName: string;
	/** Alexa scene names of the volume buttons */
	scenes: RemoteSceneNames;
	/** null: not read (keep what exists) */
	activities: Activity[] | null;
	devices: Device[] | null;
	commands: Map<number, Command[] | null>;
	macros: Map<number, Macro[] | null>;
	favorites: Map<number, Favorite[] | null>;
}

export interface HubTree {
	hubKey: string;
	objects: ObjectSpec[];
	/**
	 * Relative ID prefixes whose children are completely known. Existing
	 * objects below them that are not in `objects` are obsolete.
	 */
	completePrefixes: string[];
	/** Relative ID prefixes that were not read this time; their children are kept. */
	unknownPrefixes: string[];
}

type Name = ioBroker.StringOrTranslated;

const T = {
	info: { en: "Hub information", de: "Hub-Informationen" },
	connected: { en: "Hub connected to the server", de: "Hub mit dem Server verbunden" },
	mode: {
		en: "Connection mode (control, observe, disconnected)",
		de: "Verbindungsmodus (control, observe, disconnected)",
	},
	controllable: { en: "Hub accepts commands", de: "Hub nimmt Befehle an" },
	appConnected: { en: "Sofabaton app connected through the server", de: "Sofabaton-App über den Server verbunden" },
	catalogReady: { en: "Hub data loaded", de: "Hub-Daten geladen" },
	model: { en: "Model", de: "Modell" },
	firmware: { en: "Firmware version", de: "Firmware-Version" },
	hubName: { en: "Hub name", de: "Hub-Name" },
	currentActivity: { en: "Current activity", de: "Aktuelle Aktivität" },
	currentActivityId: {
		en: "Current activity ID (0 = off), writable",
		de: "ID der aktuellen Aktivität (0 = aus), schreibbar",
	},
	allOff: { en: "Stop the current activity", de: "Aktuelle Aktivität beenden" },
	findRemote: { en: "Find the remote (beep)", de: "Fernbedienung suchen (Piepton)" },
	refresh: { en: "Reload hub data", de: "Hub-Daten neu laden" },
	lastPress: { en: "Last Wifi command press", de: "Letzter Tastendruck (Wifi Commands)" },
	pressLabel: { en: "Label", de: "Bezeichnung" },
	pressSlot: { en: "Slot", de: "Platz" },
	pressType: { en: "Press type (short, long)", de: "Art (short, long)" },
	pressDeviceKey: { en: "Wifi device key", de: "Schlüssel des Wifi-Geräts" },
	pressDeviceId: { en: "Hub device ID", de: "Geräte-ID im Hub" },
	pressCommandId: { en: "Command ID", de: "Befehls-ID" },
	pressTime: { en: "Time of the press", de: "Zeitpunkt" },
	pressJson: { en: "Press event (JSON)", de: "Tastendruck (JSON)" },
	activities: { en: "Activities", de: "Aktivitäten" },
	devices: { en: "Devices", de: "Geräte" },
	active: { en: "Activity running", de: "Aktivität läuft" },
	macros: { en: "Macros", de: "Makros" },
	favorites: { en: "Favorites", de: "Favoriten" },
	power: { en: "Power", de: "Ein/Aus" },
	commands: { en: "Commands", de: "Befehle" },
	remote: { en: "Remote buttons (running activity)", de: "Fernbedienungstasten (laufende Aktivität)" },
	volume: {
		en: "Volume (relative: higher = volume up, lower = volume down)",
		de: "Lautstärke (relativ: höher = lauter, niedriger = leiser)",
	},
	mute: { en: "Mute (sends the mute button)", de: "Stumm (drückt die Stummtaste)" },
} satisfies Record<string, Name>;

function channel(id: string, name: Name, native: Record<string, unknown> = {}): ObjectSpec {
	return { id, obj: { type: "channel", common: { name }, native } };
}

function folder(id: string, name: Name): ObjectSpec {
	return { id, obj: { type: "folder", common: { name }, native: {} } };
}

function state(
	id: string,
	common: Partial<ioBroker.StateCommon> & Pick<ioBroker.StateCommon, "name" | "type" | "role">,
	native: Record<string, unknown> = {},
	action?: Action,
): ObjectSpec {
	return {
		id,
		obj: {
			type: "state",
			common: { read: true, write: false, ...common },
			native,
		},
		action,
	};
}

function button(id: string, name: Name, native: Record<string, unknown>, action: Action): ObjectSpec {
	return state(id, { name, type: "boolean", role: "button", read: false, write: true }, native, action);
}

/** Buttons of `<hub>.remote`: id, name, role, code. */
const REMOTE_KEYS: [string, Name, string, number][] = [
	["volumeUp", { en: "Volume up", de: "Lauter" }, "button.volume.up", KEY.VOL_UP],
	["volumeDown", { en: "Volume down", de: "Leiser" }, "button.volume.down", KEY.VOL_DOWN],
	["channelUp", { en: "Channel up", de: "Kanal hoch" }, "button", KEY.CH_UP],
	["channelDown", { en: "Channel down", de: "Kanal runter" }, "button", KEY.CH_DOWN],
	["up", { en: "Up", de: "Hoch" }, "button", KEY.UP],
	["down", { en: "Down", de: "Runter" }, "button", KEY.DOWN],
	["left", { en: "Left", de: "Links" }, "button", KEY.LEFT],
	["right", { en: "Right", de: "Rechts" }, "button", KEY.RIGHT],
	["ok", { en: "OK", de: "OK" }, "button", KEY.OK],
	["back", { en: "Back", de: "Zurück" }, "button", KEY.BACK],
	["home", { en: "Home", de: "Home" }, "button", KEY.HOME],
	["menu", { en: "Menu", de: "Menü" }, "button", KEY.MENU],
	["playPause", { en: "Play/Pause", de: "Wiedergabe/Pause" }, "button.pause", KEY.PAUSE],
	["rewind", { en: "Rewind", de: "Zurückspulen" }, "button.fastreverse", KEY.REW],
	["forward", { en: "Fast forward", de: "Vorspulen" }, "button.fastforward", KEY.FWD],
	["red", { en: "Red", de: "Rot" }, "button", KEY.RED],
	["green", { en: "Green", de: "Grün" }, "button", KEY.GREEN],
	["yellow", { en: "Yellow", de: "Gelb" }, "button", KEY.YELLOW],
	["blue", { en: "Blue", de: "Blau" }, "button", KEY.BLUE],
];

/** Alexa scene names of the volume buttons. */
export interface RemoteSceneNames {
	up: string;
	down: string;
	mute: string;
}

/**
 * Remote buttons that go to the running activity. Volume up/down and mute are
 * offered to Alexa as scenes: Alexa keeps "<name> volume up" for its own volume,
 * so a routine with the user's own phrase triggers the scene instead.
 *
 * @param hubId - registered hub id
 * @param scenes - Alexa scene names
 */
function buildRemote(hubId: string, scenes: RemoteSceneNames): ObjectSpec[] {
	const r = `${hubSegment(hubId)}.remote`;
	const objects: ObjectSpec[] = [channel(r, T.remote)];
	const sceneOf: Record<string, AlexaCandidate> = {
		volumeUp: { key: `${hubId}:remote:up`, group: "remote", name: scenes.up, smartType: "SCENE_TRIGGER" },
		volumeDown: { key: `${hubId}:remote:down`, group: "remote", name: scenes.down, smartType: "SCENE_TRIGGER" },
	};
	for (const [id, name, role, code] of REMOTE_KEYS) {
		const spec = state(
			`${r}.${id}`,
			{ name, type: "boolean", role, read: false, write: true },
			{ buttonCode: code },
			sceneOf[id] ? { kind: "key", hubId, code, volumeStep: true } : { kind: "key", hubId, code },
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
				def: VOLUME_REST,
			},
			{},
			{ kind: "volume", hubId },
		),
	);
	objects.push({
		...state(
			`${r}.mute`,
			{ name: T.mute, type: "boolean", role: "media.mute", write: true, def: false },
			{ buttonCode: KEY.MUTE },
			{ kind: "mute", hubId },
		),
		alexa: { key: `${hubId}:remote:mute`, group: "remote", name: scenes.mute, smartType: "SCENE_TRIGGER" },
	});
	return objects;
}

/**
 * Objects that exist for every hub, independent of its catalog.
 *
 * @param hubId - registered hub id
 * @param hubName - display name
 * @param scenes - Alexa scene names of the volume buttons
 */
export function buildHubBase(hubId: string, hubName: string, scenes: RemoteSceneNames): ObjectSpec[] {
	const h = hubSegment(hubId);
	return [
		{ id: h, obj: { type: "device", common: { name: hubName || hubId }, native: { hubId } } },
		channel(`${h}.info`, T.info),
		state(`${h}.info.connected`, { name: T.connected, type: "boolean", role: "indicator.reachable" }),
		state(`${h}.info.mode`, {
			name: T.mode,
			type: "string",
			role: "text",
			states: { control: "control", observe: "observe", disconnected: "disconnected" },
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
			{ kind: "currentActivityId", hubId },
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
		...buildRemote(hubId, scenes),
	];
}

/**
 * The complete desired tree of a hub.
 *
 * @param catalog - what was read from the server
 */
export function buildHubTree(catalog: HubCatalog): HubTree {
	const { hubId } = catalog;
	const h = hubSegment(hubId);
	const objects = buildHubBase(hubId, catalog.hubName, catalog.scenes);
	const completePrefixes: string[] = [];
	const unknownPrefixes: string[] = [];

	if (catalog.activities) {
		completePrefixes.push(`${h}.activities`);
		const keys = uniqueSegments(
			catalog.activities,
			a => a.name,
			a => a.activity_id,
			"activity_",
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
					{ kind: "activity", hubId, activityId: id },
				),
				alexa: { key: `${hubId}:a${id}`, group: "activities", name: activity.name },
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
				const mk = uniqueSegments(
					macros,
					m => m.label,
					m => m.command_id,
					"macro_",
				);
				for (const macro of macros) {
					objects.push(
						button(
							`${a}.macros.${mk.get(macro)}`,
							macro.label || `Macro ${macro.command_id}`,
							{ entityId: id, commandId: macro.command_id },
							{ kind: "send", hubId, entityId: id, commandId: macro.command_id },
						),
					);
				}
			}
			if (favorites) {
				completePrefixes.push(`${a}.favorites`);
				objects.push(channel(`${a}.favorites`, T.favorites));
				const fk = uniqueSegments(
					favorites,
					f => f.label,
					f => `${f.device_id}_${f.command_id}`,
					"favorite_",
				);
				for (const favorite of favorites) {
					objects.push(
						button(
							`${a}.favorites.${fk.get(favorite)}`,
							favorite.label || `Favorite ${favorite.command_id}`,
							{ entityId: favorite.device_id, commandId: favorite.command_id },
							{ kind: "send", hubId, entityId: favorite.device_id, commandId: favorite.command_id },
						),
					);
				}
			}
		}
	}

	if (catalog.devices) {
		completePrefixes.push(`${h}.devices`);
		const keys = uniqueSegments(
			catalog.devices,
			d => d.name,
			d => d.device_id,
			"device_",
		);
		for (const device of catalog.devices) {
			const d = `${h}.devices.${keys.get(device)}`;
			const id = device.device_id;
			const controllable = hasPowerControl(device);
			objects.push(
				channel(d, device.name, {
					deviceId: id,
					brand: device.brand,
					deviceClass: device.device_class,
				}),
			);
			const power = state(
				`${d}.power`,
				{ name: T.power, type: "boolean", role: "switch.power", write: controllable },
				{ deviceId: id, powerControl: controllable },
				{ kind: "power", hubId, deviceId: id, controllable },
			);
			objects.push(
				controllable
					? { ...power, alexa: { key: `${hubId}:d${id}`, group: "devices", name: device.name } }
					: power,
			);

			const commands = catalog.commands.get(id);
			if (!commands) {
				unknownPrefixes.push(`${d}.commands`);
			}
			if (commands) {
				completePrefixes.push(`${d}.commands`);
				objects.push(channel(`${d}.commands`, T.commands));
				const ck = uniqueSegments(
					commands,
					c => c.label,
					c => c.command_id,
					"command_",
				);
				for (const command of commands) {
					objects.push(
						button(
							`${d}.commands.${ck.get(command)}`,
							command.label || `Command ${command.command_id}`,
							{ entityId: id, commandId: command.command_id },
							{ kind: "send", hubId, entityId: id, commandId: command.command_id },
						),
					);
				}
			}
		}
	}

	return { hubKey: h, objects, completePrefixes, unknownPrefixes };
}

/**
 * IDs below `completePrefixes` that exist but are no longer wanted.
 *
 * @param existing - relative IDs currently in the object DB for this hub
 * @param tree - desired tree
 */
export function obsoleteIds(existing: string[], tree: HubTree): string[] {
	const wanted = new Set(tree.objects.map(o => o.id));
	const under = (id: string, prefix: string): boolean => id === prefix || id.startsWith(`${prefix}.`);
	return existing.filter(
		id =>
			!wanted.has(id) &&
			tree.completePrefixes.some(prefix => id.startsWith(`${prefix}.`)) &&
			!tree.unknownPrefixes.some(prefix => under(id, prefix)),
	);
}
