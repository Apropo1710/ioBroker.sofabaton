/**
 * Builds the desired ioBroker object tree of one hub from its catalog.
 *
 * Pure function: no adapter access, so the structure is unit tested.
 */

import type { Activity, Command, Device, Favorite, Macro } from "./api";
import { hasPowerControl } from "./api";
import { hubSegment, uniqueSegments } from "./naming";

/** What writing a state does. */
export type Action =
	| { kind: "activity"; hubId: string; activityId: number }
	| { kind: "send"; hubId: string; entityId: number; commandId: number }
	| { kind: "power"; hubId: string; deviceId: number; controllable: boolean }
	| { kind: "currentActivityId"; hubId: string }
	| { kind: "allOff"; hubId: string }
	| { kind: "findRemote"; hubId: string }
	| { kind: "refresh"; hubId: string };

/** Marks a state that may get an Alexa smart name. */
export interface AlexaCandidate {
	/** Stable key used in the exclusion list: `<hubId>:a<id>` or `<hubId>:d<id>`. */
	key: string;
	group: "activities" | "devices";
	name: string;
}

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

/**
 * Objects that exist for every hub, independent of its catalog.
 *
 * @param hubId - registered hub id
 * @param hubName - display name
 */
export function buildHubBase(hubId: string, hubName: string): ObjectSpec[] {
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
	const objects = buildHubBase(hubId, catalog.hubName);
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
