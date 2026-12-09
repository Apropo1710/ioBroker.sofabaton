/*
 * ioBroker adapter for Sofabaton X1 / X1S / X2 hubs.
 *
 * Talks only to the REST and WebSocket API of the Sofabaton X Server
 * (https://github.com/m3tac0de/home-assistant-sofabaton-x1s, sofabaton-x-server).
 */

import * as utils from "@iobroker/adapter-core";
import {
	ApiError,
	POWER_OFF_KEY,
	POWER_ON_KEY,
	SofabatonApi,
	eventsUrl,
	normalizeBaseUrl,
	type Activity,
	type Command,
	type Device,
	type Favorite,
	type HubStatusView,
	type HubView,
	type Macro,
} from "./lib/api";
import { discoverServers } from "./lib/discovery";
import { EventStream, type HubEventMessage, type PressMessage, type StreamMessage } from "./lib/events";
import { hubSegment } from "./lib/naming";
import type { Timers } from "./lib/timers";
import { decideSmartName, isAlexaWanted, smartNameFor, uniqueAlexaNames, type SmartNameMark } from "./lib/smartname";
import { KEY_REPEAT_MS, planVolume } from "./lib/volume";
import {
	buildHubBase,
	buildHubTree,
	KEY,
	obsoleteIds,
	VOLUME_REST,
	type Action,
	type ObjectSpec,
	type RemoteSceneNames,
} from "./lib/tree";

/** Runtime state of one registered hub. */
interface HubRuntime {
	hubId: string;
	key: string;
	name: string;
	enabled: boolean;
	mode: string;
	controllable: boolean;
	runningActivityId: number | null;
	activities: Activity[];
	devices: Device[];
	/** activity id -> relative id of its `active` state */
	activityStates: Map<number, string>;
	/** device id -> relative id of its `power` state */
	powerStates: Map<number, string>;
	lastSeq: number | null;
	loading: Promise<void> | null;
	reloadAgain: boolean;
	reloadTimer: ioBroker.Timeout | undefined | null;
	powerTimer: ioBroker.Timeout | undefined | null;
	/** Last value of `remote.volume` (virtual, returns to VOLUME_REST) */
	volume: number;
	/** Time of the last `remote.mute` write */
	muteAt: number;
}

const API_GENERATION = "1";

class Sofabaton extends utils.Adapter {
	private api: SofabatonApi | null = null;
	private stream: EventStream | null = null;
	private sysLanguage = "en";
	private readonly hubs = new Map<string, HubRuntime>();
	/** relative state id -> action */
	private readonly actions = new Map<string, Action>();
	private readonly adapterTimers: Timers = {
		schedule: (callback, ms) => this.setTimeout(callback, ms),
		cancel: handle => this.clearTimeout(handle as ioBroker.Timeout),
	};
	private pollTimer: ioBroker.Interval | undefined | null = null;
	private reconcileTimer: ioBroker.Timeout | undefined | null = null;
	private reconciling: Promise<void> | null = null;
	private reconcileAgain = false;
	private instanceId = "";
	private lastPressSeq = -1;
	private streamConnected = false;
	private warnedObserve = false;

	public constructor(options: Partial<utils.AdapterOptions> = {}) {
		super({ ...options, name: "sofabaton" });
		this.on("ready", this.onReady.bind(this));
		this.on("stateChange", this.onStateChange.bind(this));
		this.on("message", this.onMessage.bind(this));
		this.on("unload", this.onUnload.bind(this));
	}

	private async onReady(): Promise<void> {
		await this.setState("info.connection", false, true);

		const system = await this.getForeignObjectAsync("system.config");
		this.sysLanguage = (system?.common?.language as string | undefined) || "en";

		let baseUrl = "";
		try {
			baseUrl = normalizeBaseUrl(this.config.serverUrl || "");
		} catch {
			baseUrl = "";
		}
		if (!baseUrl) {
			this.log.warn("No valid Sofabaton X Server URL configured. Please open the instance settings.");
			return;
		}
		this.api = new SofabatonApi({ baseUrl, token: this.config.token });
		this.log.info(`Using Sofabaton X Server at ${baseUrl}`);

		await this.subscribeStatesAsync("*");

		const reconnect = Math.max(1, Number(this.config.reconnectInterval) || 5) * 1000;
		this.stream = new EventStream(
			eventsUrl(baseUrl),
			this.api.headers,
			{
				onOpen: () => this.onStreamOpen(),
				onClose: reason => this.onStreamClose(reason),
				onMessage: message => this.onStreamMessage(message),
				onError: message => this.log.debug(`Event stream: ${message}`),
			},
			this.adapterTimers,
			reconnect,
			300000,
		);
		this.stream.start();

		const poll = Number(this.config.powerPollInterval);
		if (Number.isFinite(poll) && poll > 0) {
			this.pollTimer = this.setInterval(() => this.pollAllPower(), Math.max(30, poll) * 1000);
		}
	}

	// ---------------------------------------------------------------- stream

	private onStreamOpen(): void {
		this.streamConnected = true;
		this.log.info("Connected to the Sofabaton X Server event stream");
		void this.setState("info.connection", true, true);
		this.scheduleReconcile(0);
	}

	private onStreamClose(reason: string): void {
		const wasConnected = this.streamConnected;
		this.streamConnected = false;
		if (wasConnected) {
			this.log.warn(`Lost connection to the Sofabaton X Server (${reason}); reconnecting`);
		} else {
			this.log.debug(`Sofabaton X Server not reachable (${reason}); retrying`);
		}
		void this.setState("info.connection", false, true);
		for (const hub of this.hubs.values()) {
			hub.lastSeq = null;
			void this.setStateChangedAsync(`${hub.key}.info.connected`, false, true);
		}
	}

	private onStreamMessage(message: StreamMessage): void {
		switch (message.type) {
			case "hello":
				if (message.api_version !== API_GENERATION) {
					this.log.warn(
						`Sofabaton X Server ${message.server_version} uses API ${message.api_version}; this adapter was written for API ${API_GENERATION}`,
					);
				}
				if (message.instance_id && message.instance_id !== this.instanceId) {
					this.instanceId = message.instance_id;
					this.lastPressSeq = -1;
				}
				return;
			case "hub_event":
				this.onHubEvent(message);
				return;
			case "server_event":
				this.onServerEvent(message.hub_id, message.kind);
				return;
			case "press":
				void this.onPress(message);
				return;
			case "dropped":
				this.log.debug(`Event stream dropped ${message.count} messages; resynchronising`);
				this.scheduleReconcile(500);
				return;
			default:
				return;
		}
	}

	private onHubEvent(message: HubEventMessage): void {
		const hub = this.hubs.get(message.hub_id);
		if (!hub) {
			this.scheduleReconcile(1000);
			return;
		}
		const { seq, kind } = message.event;
		const payload = message.event.payload ?? {};
		if (hub.lastSeq !== null && seq !== hub.lastSeq + 1) {
			this.log.debug(`Hub ${hub.hubId}: event sequence ${hub.lastSeq} -> ${seq}; resynchronising`);
			this.scheduleHubReload(hub, 500);
		}
		hub.lastSeq = seq;

		switch (kind) {
			case "activity_changed": {
				const raw = payload.activity_id;
				const id = typeof raw === "number" ? raw : raw == null ? null : Number(raw);
				const name = typeof payload.name === "string" ? payload.name : null;
				void this.applyRunning(hub, Number.isFinite(id) ? id : null, name);
				this.schedulePowerRefresh(hub, 10000);
				return;
			}
			case "activity_list_updated":
			case "snapshot_changed":
				this.scheduleHubReload(hub, 2000);
				return;
			case "catalog_ready":
				if (payload.ready) {
					this.scheduleHubReload(hub, 500);
				} else {
					void this.refreshStatus(hub);
				}
				return;
			case "hub_state":
			case "app_state":
			case "status_changed":
			case "ota":
				void this.refreshStatus(hub);
				return;
			default:
				return;
		}
	}

	private onServerEvent(hubId: string, kind: string): void {
		if (!kind.startsWith("hub_")) {
			return;
		}
		const hub = this.hubs.get(hubId);
		if ((kind === "hub_disabled" || kind === "hub_removed") && hub) {
			hub.enabled = false;
			void this.applyStatus(hub, { hub_id: hubId, enabled: false, status: null });
		}
		if (
			["hub_added", "hub_removed", "hub_enabled", "hub_disabled", "hub_rekeyed", "hub_host_changed"].includes(
				kind,
			)
		) {
			this.scheduleReconcile(1000);
		}
	}

	private async onPress(message: PressMessage): Promise<void> {
		if (message.seq <= this.lastPressSeq) {
			return;
		}
		this.lastPressSeq = message.seq;
		const hub = this.hubs.get(message.hub_id);
		if (!hub) {
			return;
		}
		if (message.resolution !== "deployed") {
			this.log.debug(`Ignored press with resolution ${message.resolution} on hub ${hub.hubId}`);
			return;
		}
		const p = `${hub.key}.lastPress`;
		const time = Date.parse(message.received_at);
		await this.setState(`${p}.label`, message.label ?? "", true);
		await this.setState(`${p}.slot`, message.slot ?? null, true);
		await this.setState(`${p}.pressType`, message.press_type, true);
		await this.setState(`${p}.deviceKey`, message.device_key ?? "", true);
		await this.setState(`${p}.deviceId`, message.device_id, true);
		await this.setState(`${p}.commandId`, message.command_id ?? null, true);
		await this.setState(`${p}.time`, Number.isFinite(time) ? time : Date.now(), true);
		await this.setState(`${p}.json`, JSON.stringify(message), true);
	}

	// ------------------------------------------------------------- reconcile

	private scheduleReconcile(delayMs: number): void {
		if (this.reconcileTimer) {
			return;
		}
		this.reconcileTimer = this.setTimeout(() => {
			this.reconcileTimer = null;
			void this.reconcileAll();
		}, delayMs);
	}

	private async reconcileAll(): Promise<void> {
		if (this.reconciling) {
			this.reconcileAgain = true;
			return this.reconciling;
		}
		this.reconciling = (async () => {
			do {
				this.reconcileAgain = false;
				try {
					await this.reconcileOnce();
				} catch (error) {
					this.log.warn(`Synchronisation with the server failed: ${(error as Error).message}`);
				}
			} while (this.reconcileAgain && this.streamConnected);
		})().finally(() => {
			this.reconciling = null;
		});
		return this.reconciling;
	}

	private async reconcileOnce(): Promise<void> {
		const api = this.api;
		if (!api) {
			return;
		}
		const server = await api.getServer();
		if (server.api_version !== API_GENERATION) {
			this.log.warn(
				`Server API generation ${server.api_version} is not ${API_GENERATION}; some functions may fail`,
			);
		}
		if (server.instance_id && server.instance_id !== this.instanceId) {
			this.instanceId = server.instance_id;
			this.lastPressSeq = -1;
		}
		const views = await api.listHubs();
		if (!views.length) {
			this.log.warn(
				"No hub is registered in the Sofabaton X Server. Add your hub in the server's control panel.",
			);
		}
		const registered = new Set(views.map(v => v.hub_id));
		await this.removeUnregisteredHubs(registered);

		for (const view of views) {
			const hub = this.runtimeFor(view);
			await this.loadHub(hub);
		}
	}

	private runtimeFor(view: HubView): HubRuntime {
		const name = view.config?.name || view.hub_name || view.hub_id;
		let hub = this.hubs.get(view.hub_id);
		if (!hub) {
			hub = {
				hubId: view.hub_id,
				key: hubSegment(view.hub_id),
				name,
				enabled: view.enabled,
				mode: view.status?.mode ?? "disconnected",
				controllable: !!view.status?.controllable,
				runningActivityId: null,
				volume: VOLUME_REST,
				muteAt: 0,
				activities: [],
				devices: [],
				activityStates: new Map(),
				powerStates: new Map(),
				lastSeq: null,
				loading: null,
				reloadAgain: false,
				reloadTimer: null,
				powerTimer: null,
			};
			this.hubs.set(view.hub_id, hub);
		}
		hub.name = name;
		hub.enabled = view.enabled;
		return hub;
	}

	/**
	 * Remove the object trees of hubs that are no longer registered in the server.
	 *
	 * @param registered - hub ids registered in the server
	 */
	private async removeUnregisteredHubs(registered: Set<string>): Promise<void> {
		const devices = await this.getObjectViewAsync("system", "device", {
			startkey: `${this.namespace}.`,
			endkey: `${this.namespace}.香`,
		});
		for (const row of devices.rows) {
			const hubId = (row.value?.native as { hubId?: string } | undefined)?.hubId;
			if (!hubId || registered.has(hubId)) {
				continue;
			}
			const relative = row.id.substring(this.namespace.length + 1);
			this.log.info(`Hub ${hubId} is no longer registered in the server; removing ${relative}`);
			await this.delObjectAsync(relative, { recursive: true });
			const hub = this.hubs.get(hubId);
			if (hub) {
				this.dropHub(hub);
			}
		}
		for (const hub of [...this.hubs.values()]) {
			if (!registered.has(hub.hubId)) {
				this.dropHub(hub);
			}
		}
	}

	private dropHub(hub: HubRuntime): void {
		if (hub.reloadTimer) {
			this.clearTimeout(hub.reloadTimer);
		}
		if (hub.powerTimer) {
			this.clearTimeout(hub.powerTimer);
		}
		for (const [id, action] of this.actions) {
			if (action.hubId === hub.hubId) {
				this.actions.delete(id);
			}
		}
		this.hubs.delete(hub.hubId);
	}

	private scheduleHubReload(hub: HubRuntime, delayMs: number): void {
		if (hub.reloadTimer) {
			return;
		}
		hub.reloadTimer = this.setTimeout(() => {
			hub.reloadTimer = null;
			void this.loadHub(hub);
		}, delayMs);
	}

	private async loadHub(hub: HubRuntime): Promise<void> {
		if (hub.loading) {
			hub.reloadAgain = true;
			return hub.loading;
		}
		hub.loading = (async () => {
			do {
				hub.reloadAgain = false;
				try {
					await this.loadHubOnce(hub);
				} catch (error) {
					this.log.warn(`Hub ${hub.name}: loading failed: ${(error as Error).message}`);
				}
			} while (hub.reloadAgain && this.hubs.has(hub.hubId));
		})().finally(() => {
			hub.loading = null;
		});
		return hub.loading;
	}

	private async loadHubOnce(hub: HubRuntime): Promise<void> {
		const api = this.api;
		if (!api) {
			return;
		}
		const statusView = await api.getStatus(hub.hubId);
		const status = statusView.status;
		const readable = statusView.enabled && !!status && status.hub_connected;

		if (!readable || !status?.catalog_ready) {
			// Keep existing objects; only make sure the base exists.
			await this.applyObjects(hub, buildHubBase(hub.hubId, hub.name, this.sceneNames(hub)), null);
			await this.applyStatus(hub, statusView);
			if (statusView.enabled && status && !status.hub_connected) {
				this.log.info(`Hub ${hub.name} is not connected to the server`);
			}
			return;
		}

		const info = await this.tryRead(() => api.getInfo(hub.hubId), `hub info of ${hub.name}`);
		const activities = await this.tryRead(() => api.listActivities(hub.hubId), `activities of ${hub.name}`);
		const devices = await this.tryRead(() => api.listDevices(hub.hubId), `devices of ${hub.name}`);
		const commands = new Map<number, Command[] | null>();
		const macros = new Map<number, Macro[] | null>();
		const favorites = new Map<number, Favorite[] | null>();
		for (const device of devices ?? []) {
			commands.set(
				device.device_id,
				await this.tryRead(() => api.listCommands(hub.hubId, device.device_id), `commands of ${device.name}`),
			);
		}
		for (const activity of activities ?? []) {
			macros.set(
				activity.activity_id,
				await this.tryRead(() => api.listMacros(hub.hubId, activity.activity_id), `macros of ${activity.name}`),
			);
			favorites.set(
				activity.activity_id,
				await this.tryRead(
					() => api.listFavorites(hub.hubId, activity.activity_id),
					`favorites of ${activity.name}`,
				),
			);
		}

		const tree = buildHubTree({
			hubId: hub.hubId,
			hubName: hub.name,
			scenes: this.sceneNames(hub),
			activities,
			devices,
			commands,
			macros,
			favorites,
		});
		await this.applyObjects(hub, tree.objects, tree);

		if (activities) {
			hub.activities = activities;
		}
		if (devices) {
			hub.devices = devices;
		}
		if (info) {
			await this.setStateChangedAsync(`${hub.key}.info.model`, info.model ?? "", true);
			await this.setStateChangedAsync(`${hub.key}.info.name`, info.name ?? hub.name, true);
		}
		await this.updateCurrentActivityStates(hub);
		await this.applyStatus(hub, statusView);
		if (devices) {
			await this.applyPower(hub, devices);
		}
		this.log.debug(
			`Hub ${hub.name}: ${activities?.length ?? "?"} activities, ${devices?.length ?? "?"} devices loaded`,
		);
	}

	private async tryRead<T>(read: () => Promise<T>, what: string): Promise<T | null> {
		try {
			return await read();
		} catch (error) {
			this.log.debug(`Could not read ${what}: ${(error as Error).message}`);
			return null;
		}
	}

	/**
	 * Create/update objects, manage smart names and delete obsolete ones.
	 *
	 * @param hub - hub runtime
	 * @param specs - desired objects
	 * @param tree - full tree (enables deletion) or null for the base only
	 * @param tree.completePrefixes - prefixes whose content is completely known
	 * @param tree.unknownPrefixes - prefixes that were not read
	 */
	private async applyObjects(
		hub: HubRuntime,
		specs: ObjectSpec[],
		tree: { completePrefixes: string[]; unknownPrefixes: string[] } | null,
	): Promise<void> {
		const prefix = `${this.namespace}.${hub.key}`;
		const all = await this.getAdapterObjectsAsync();
		const existing: Record<string, ioBroker.Object> = {};
		for (const [id, obj] of Object.entries(all)) {
			if (id === prefix || id.startsWith(`${prefix}.`)) {
				existing[id] = obj;
			}
		}

		const alexaNames = uniqueAlexaNames(
			specs.flatMap(spec =>
				spec.alexa
					? [{ ...spec.alexa, wanted: isAlexaWanted(spec.alexa.group, spec.alexa.key, this.config) }]
					: [],
			),
			this.sysLanguage,
		);
		for (const spec of specs) {
			const full = `${this.namespace}.${spec.id}`;
			const current = existing[full];
			const wanted = spec.alexa ? isAlexaWanted(spec.alexa.group, spec.alexa.key, this.config) : false;
			const alexaName = spec.alexa ? (alexaNames.get(spec.alexa.key) ?? spec.alexa.name) : "";
			if (!current) {
				const obj = JSON.parse(JSON.stringify(spec.obj)) as ioBroker.SettableObject;
				if (spec.alexa && wanted && obj.type === "state") {
					obj.common.smartName = smartNameFor(alexaName, this.sysLanguage, spec.alexa.smartType);
					obj.native = { ...obj.native, smartNameSet: "on", smartNameText: alexaName };
				}
				await this.setObjectAsync(spec.id, obj);
			} else {
				const update = this.objectUpdate(current, spec.obj);
				if (spec.alexa) {
					const change = decideSmartName(
						(current.common as ioBroker.StateCommon).smartName,
						(current.native?.smartNameSet as SmartNameMark) ?? undefined,
						wanted,
						alexaName,
						this.sysLanguage,
						spec.alexa.smartType,
						current.native?.smartNameText as string | undefined,
					);
					if (change) {
						update.common = { ...(update.common ?? {}), smartName: change.smartName };
						update.native = {
							...(update.native ?? {}),
							smartNameSet: change.mark,
							...(change.text === undefined ? {} : { smartNameText: change.text }),
						};
					}
				} else if (current.native?.smartNameSet === "on") {
					// No longer an Alexa candidate (e.g. the former volume speaker): remove our smart name.
					const change = decideSmartName(
						(current.common as ioBroker.StateCommon).smartName,
						"on",
						false,
						"",
						this.sysLanguage,
					);
					if (change) {
						update.common = { ...(update.common ?? {}), smartName: change.smartName };
						update.native = { ...(update.native ?? {}), smartNameSet: change.mark };
					}
				}
				if (update.common || update.native) {
					await this.extendObjectAsync(spec.id, update);
				}
			}
		}

		for (const [id, action] of this.actions) {
			if (action.hubId === hub.hubId) {
				this.actions.delete(id);
			}
		}
		hub.activityStates.clear();
		hub.powerStates.clear();
		for (const spec of specs) {
			if (spec.action) {
				this.actions.set(spec.id, spec.action);
				if (spec.action.kind === "activity") {
					hub.activityStates.set(spec.action.activityId, spec.id);
				} else if (spec.action.kind === "power") {
					hub.powerStates.set(spec.action.deviceId, spec.id);
				}
			}
		}

		// The volume level is virtual; start every run from the rest value.
		await this.setStateChangedAsync(`${hub.key}.remote.volume`, hub.volume, true);

		if (tree) {
			const relative = Object.keys(existing).map(id => id.substring(this.namespace.length + 1));
			const obsolete = obsoleteIds(relative, { hubKey: hub.key, objects: specs, ...tree });
			// Children first, so channels are empty when they are removed.
			obsolete.sort((a, b) => b.length - a.length);
			for (const id of obsolete) {
				this.log.debug(`Removing obsolete object ${id}`);
				await this.delObjectAsync(id);
			}
		}
	}

	/**
	 * Fields of `wanted` that differ from `current` (name, role, type, write, states, native).
	 *
	 * @param current - existing object
	 * @param wanted - desired object
	 */
	private objectUpdate(
		current: ioBroker.Object,
		wanted: ioBroker.SettableObject,
	): { common?: Record<string, unknown>; native?: Record<string, unknown> } {
		const update: { common?: Record<string, unknown>; native?: Record<string, unknown> } = {};
		const cur = current.common as unknown as Record<string, unknown>;
		const want = wanted.common as unknown as Record<string, unknown>;
		for (const key of ["name", "role", "type", "read", "write", "states", "def", "min", "max", "unit"]) {
			if (key in want && JSON.stringify(cur[key]) !== JSON.stringify(want[key])) {
				update.common = { ...(update.common ?? {}), [key]: want[key] };
			}
		}
		for (const [key, value] of Object.entries(wanted.native ?? {})) {
			if (JSON.stringify(current.native?.[key]) !== JSON.stringify(value)) {
				update.native = { ...(update.native ?? {}), [key]: value };
			}
		}
		return update;
	}

	// ----------------------------------------------------------------- state

	private async refreshStatus(hub: HubRuntime): Promise<void> {
		const api = this.api;
		if (!api) {
			return;
		}
		try {
			const view = await api.getStatus(hub.hubId);
			const wasReady = hub.mode === "control" || hub.mode === "observe";
			await this.applyStatus(hub, view);
			const ready = !!view.status?.hub_connected && !!view.status?.catalog_ready;
			if (ready && (!wasReady || !hub.activityStates.size)) {
				this.scheduleHubReload(hub, 500);
			}
		} catch (error) {
			this.log.debug(`Status of ${hub.name} not readable: ${(error as Error).message}`);
		}
	}

	private async applyStatus(hub: HubRuntime, view: HubStatusView): Promise<void> {
		const status = view.status;
		const connected = view.enabled && !!status?.hub_connected && this.streamConnected;
		const mode = view.enabled ? (status?.mode ?? "disconnected") : "disconnected";
		hub.enabled = view.enabled;
		hub.mode = mode;
		hub.controllable = connected && !!status?.controllable;
		const k = hub.key;
		await this.setStateChangedAsync(`${k}.info.connected`, connected, true);
		await this.setStateChangedAsync(`${k}.info.mode`, mode, true);
		await this.setStateChangedAsync(`${k}.info.controllable`, hub.controllable, true);
		await this.setStateChangedAsync(`${k}.info.appConnected`, !!status?.app_connected, true);
		await this.setStateChangedAsync(`${k}.info.catalogReady`, !!status?.catalog_ready, true);
		if (status?.firmware_version != null || status?.hub_version) {
			const firmware = [status?.hub_version, status?.firmware_version]
				.filter(v => v != null && v !== "")
				.join(" ");
			await this.setStateChangedAsync(`${k}.info.firmware`, firmware, true);
		}
		if (mode === "observe" && !this.warnedObserve) {
			this.warnedObserve = true;
			this.log.info(
				`Hub ${hub.name}: the Sofabaton app is connected through the server, so ioBroker can only read. Close the app to control the hub again.`,
			);
		} else if (mode === "control") {
			this.warnedObserve = false;
		}
		if (connected && status) {
			const running = status.running_activity;
			await this.applyRunning(hub, running ? running.activity_id : null, running?.name ?? null);
		}
	}

	private async applyRunning(hub: HubRuntime, activityId: number | null, name: string | null): Promise<void> {
		hub.runningActivityId = activityId;
		await this.updateCurrentActivityStates(hub, name);
	}

	private async updateCurrentActivityStates(hub: HubRuntime, name?: string | null): Promise<void> {
		const id = hub.runningActivityId;
		const label = id == null ? "" : (name ?? hub.activities.find(a => a.activity_id === id)?.name ?? String(id));
		await this.setStateChangedAsync(`${hub.key}.currentActivity`, label, true);
		await this.setStateChangedAsync(`${hub.key}.currentActivityId`, id ?? 0, true);
		for (const [activityId, stateId] of hub.activityStates) {
			await this.setStateChangedAsync(stateId, activityId === id, true);
		}
		if (hub.activities.length) {
			const states: Record<string, string> = { 0: "Off" };
			for (const activity of hub.activities) {
				states[activity.activity_id] = activity.name;
			}
			const objId = `${hub.key}.currentActivityId`;
			const obj = await this.getObjectAsync(objId);
			if (obj && JSON.stringify(obj.common.states) !== JSON.stringify(states)) {
				await this.extendObjectAsync(objId, { common: { states } });
			}
		}
	}

	private async applyPower(hub: HubRuntime, devices: Device[]): Promise<void> {
		for (const device of devices) {
			const stateId = hub.powerStates.get(device.device_id);
			if (stateId && device.power_state != null) {
				await this.setStateChangedAsync(stateId, device.power_state === 1, true);
			}
		}
	}

	private schedulePowerRefresh(hub: HubRuntime, delayMs: number): void {
		if (hub.powerTimer) {
			this.clearTimeout(hub.powerTimer);
		}
		hub.powerTimer = this.setTimeout(() => {
			hub.powerTimer = null;
			void this.refreshPower(hub);
		}, delayMs);
	}

	private pollAllPower(): void {
		for (const hub of this.hubs.values()) {
			void this.refreshPower(hub);
		}
	}

	private async refreshPower(hub: HubRuntime): Promise<void> {
		const api = this.api;
		if (!api || !hub.enabled || hub.mode === "disconnected" || !hub.powerStates.size) {
			return;
		}
		try {
			// refresh=true is the only read of the hub's power bytes; it needs control mode.
			const devices = await api.listDevices(hub.hubId, hub.mode === "control");
			hub.devices = devices;
			await this.applyPower(hub, devices);
		} catch (error) {
			this.log.debug(`Power states of ${hub.name} not readable: ${(error as Error).message}`);
		}
	}

	// --------------------------------------------------------------- control

	private async onStateChange(id: string, state: ioBroker.State | null | undefined): Promise<void> {
		if (!state || state.ack) {
			return;
		}
		const relative = id.substring(this.namespace.length + 1);
		const action = this.actions.get(relative);
		const api = this.api;
		if (!action || !api) {
			return;
		}
		const hub = this.hubs.get(action.hubId);
		if (!hub) {
			return;
		}
		try {
			switch (action.kind) {
				case "activity":
					if (state.val) {
						await api.startActivity(hub.hubId, action.activityId);
					} else if (hub.runningActivityId === action.activityId) {
						await api.stopActivity(hub.hubId, action.activityId);
					} else {
						await this.setState(relative, false, true);
					}
					this.scheduleStatusCheck(hub);
					return;
				case "currentActivityId": {
					const target = Number(state.val);
					if (!target) {
						await this.stopRunning(hub);
					} else if (hub.activities.some(a => a.activity_id === target)) {
						await api.startActivity(hub.hubId, target);
					} else {
						this.log.warn(`Hub ${hub.name}: activity ${String(state.val)} does not exist`);
						await this.setState(relative, hub.runningActivityId ?? 0, true);
						return;
					}
					this.scheduleStatusCheck(hub);
					return;
				}
				case "allOff":
					await this.stopRunning(hub);
					await this.setState(relative, true, true);
					this.scheduleStatusCheck(hub);
					return;
				case "send":
					await api.send(hub.hubId, action.entityId, action.commandId);
					await this.setState(relative, true, true);
					return;
				case "power":
					if (!action.controllable) {
						this.log.warn(
							`Hub ${hub.name}: device ${action.deviceId} has no power behaviour configured in the Sofabaton app; use its power command instead`,
						);
						await this.restorePower(hub, relative, action.deviceId);
						return;
					}
					await api.send(hub.hubId, action.deviceId, state.val ? POWER_ON_KEY : POWER_OFF_KEY);
					await this.setState(relative, !!state.val, true);
					this.schedulePowerRefresh(hub, 5000);
					return;
				case "key": {
					// Volume up/down press `volumeSteps` times, so one Alexa scene is a noticeable step.
					const presses = action.volumeStep
						? Math.max(1, Math.round(Number(this.config.volumeSteps) || 3))
						: 1;
					await this.pressRepeated(hub, action.code, presses, relative);
					await this.setState(relative, true, true);
					return;
				}
				case "mute":
					hub.muteAt = Date.now();
					await this.pressKey(hub, KEY.MUTE, relative);
					await this.setState(relative, !!state.val, true);
					return;
				case "volume":
					await this.changeVolume(hub, Number(state.val), relative);
					return;
				case "findRemote":
					await api.findRemote(hub.hubId);
					await this.setState(relative, true, true);
					return;
				case "refresh":
					await this.setState(relative, true, true);
					await this.loadHub(hub);
					return;
				default:
					return;
			}
		} catch (error) {
			this.reportControlError(hub, relative, error);
			if (action.kind === "activity") {
				await this.setState(relative, hub.runningActivityId === action.activityId, true);
			} else if (action.kind === "currentActivityId") {
				await this.setState(relative, hub.runningActivityId ?? 0, true);
			} else if (action.kind === "power") {
				await this.restorePower(hub, relative, action.deviceId);
			} else if (action.kind === "volume") {
				await this.setState(relative, hub.volume, true);
			}
		}
	}

	/**
	 * Press a hub button in the running activity; the hub sends it to the device
	 * the activity assigns to that button.
	 *
	 * @param hub - hub runtime
	 * @param code - hub button code
	 * @param relative - state id, for the log
	 */
	private async pressKey(hub: HubRuntime, code: number, relative: string): Promise<boolean> {
		if (hub.runningActivityId == null) {
			this.log.info(`Hub ${hub.name}: ${relative} ignored, no activity running`);
			return false;
		}
		await this.api?.send(hub.hubId, hub.runningActivityId, code);
		return true;
	}

	/**
	 * Press volume up/down/mute for a write to the virtual `remote.volume`.
	 *
	 * @param hub - hub runtime
	 * @param value - written value
	 * @param relative - state id
	 */
	private async changeVolume(hub: HubRuntime, value: number, relative: string): Promise<void> {
		const plan = planVolume(hub.volume, value, Date.now() - hub.muteAt, Number(this.config.volumeSteps));
		if (plan.code !== null) {
			await this.pressRepeated(hub, plan.code, plan.presses, relative);
		}
		hub.volume = plan.rest;
		await this.setState(relative, plan.rest, true);
	}

	/**
	 * Press a button several times with a pause in between; TVs drop presses that follow too closely.
	 *
	 * @param hub - hub runtime
	 * @param code - button code
	 * @param presses - number of presses
	 * @param relative - state id
	 */
	private async pressRepeated(hub: HubRuntime, code: number, presses: number, relative: string): Promise<void> {
		for (let i = 0; i < presses; i++) {
			if (i > 0) {
				await this.delay(KEY_REPEAT_MS);
			}
			if (!(await this.pressKey(hub, code, relative))) {
				return;
			}
		}
	}

	/**
	 * Alexa scene names of the volume buttons of a hub, e.g. "Ton lauter".
	 *
	 * @param hub - hub runtime
	 */
	private sceneNames(hub: HubRuntime): RemoteSceneNames {
		const de = this.sysLanguage === "de";
		const configured = (this.config.alexaRemoteName || "").trim() || (de ? "Ton" : "TV");
		const base = this.hubs.size > 1 ? `${configured} ${hub.name}` : configured;
		return de
			? { up: `${base} lauter`, down: `${base} leiser`, mute: `${base} stumm` }
			: { up: `${base} volume up`, down: `${base} volume down`, mute: `${base} mute` };
	}

	private async stopRunning(hub: HubRuntime): Promise<void> {
		if (hub.runningActivityId == null) {
			this.log.debug(`Hub ${hub.name}: no activity running`);
			return;
		}
		await this.api?.stopActivity(hub.hubId, hub.runningActivityId);
	}

	private async restorePower(hub: HubRuntime, relative: string, deviceId: number): Promise<void> {
		const device = hub.devices.find(d => d.device_id === deviceId);
		await this.setState(relative, device?.power_state == null ? null : device.power_state === 1, true);
	}

	/**
	 * Confirm the activity state shortly after a control call, in case no event arrives.
	 *
	 * @param hub - hub runtime
	 */
	private scheduleStatusCheck(hub: HubRuntime): void {
		this.setTimeout(() => void this.refreshStatus(hub), 4000);
	}

	private reportControlError(hub: HubRuntime, relative: string, error: unknown): void {
		if (error instanceof ApiError) {
			switch (error.type) {
				case "send_refused":
				case "hub_busy":
					this.log.warn(
						`Hub ${hub.name}: command refused (${error.type}). Is the Sofabaton app connected? While it is, ioBroker can only read.`,
					);
					return;
				case "hub_not_connected":
				case "hub_disabled":
				case "network_error":
					this.log.warn(`Hub ${hub.name}: ${relative} not sent, hub or server unavailable (${error.type})`);
					return;
				case "hub_timeout":
					this.log.warn(`Hub ${hub.name}: ${relative} timed out; the command may still have been executed`);
					return;
				default:
					break;
			}
		}
		this.log.error(`Hub ${hub.name}: ${relative} failed: ${(error as Error).message}`);
	}

	// -------------------------------------------------------------- messages

	private async onMessage(obj: ioBroker.Message): Promise<void> {
		if (!obj || typeof obj !== "object" || !obj.command) {
			return;
		}
		const reply = (response: unknown): void => {
			if (obj.callback) {
				this.sendTo(obj.from, obj.command, response as ioBroker.MessagePayload, obj.callback);
			}
		};
		const message = (obj.message ?? {}) as { serverUrl?: string; token?: string };
		try {
			switch (obj.command) {
				case "discover": {
					const servers = await discoverServers(this.adapterTimers, 3000);
					reply(
						servers.map(server => ({
							label: `${server.url}  (${server.name}${server.version ? `, v${server.version}` : ""})`,
							value: server.url,
						})),
					);
					return;
				}
				case "testConnection": {
					const url = normalizeBaseUrl(message.serverUrl ?? "");
					if (!url) {
						reply({ error: "No server URL" });
						return;
					}
					const api = new SofabatonApi({ baseUrl: url, token: message.token ?? "", timeoutMs: 8000 });
					const server = await api.getServer();
					const hubs = await api.listHubs();
					const names = hubs.map(h => h.config?.name || h.hub_name || h.hub_id).join(", ") || "-";
					reply({
						result: `Sofabaton X Server ${server.version} (API ${server.api_version}), ${hubs.length} hub(s): ${names}`,
					});
					return;
				}
				case "listEntities": {
					const entries: { label: string; value: string }[] = [];
					for (const hub of this.hubs.values()) {
						for (const activity of hub.activities) {
							entries.push({
								label: `${hub.name}: ${activity.name} (activity)`,
								value: `${hub.hubId}:a${activity.activity_id}`,
							});
						}
						for (const device of hub.devices) {
							entries.push({
								label: `${hub.name}: ${device.name} (device power)`,
								value: `${hub.hubId}:d${device.device_id}`,
							});
						}
					}
					reply(entries);
					return;
				}
				default:
					reply({ error: `Unknown command ${obj.command}` });
			}
		} catch (error) {
			reply({ error: (error as Error).message });
		}
	}

	private onUnload(callback: () => void): void {
		try {
			this.stream?.stop();
			if (this.pollTimer) {
				this.clearInterval(this.pollTimer);
			}
			if (this.reconcileTimer) {
				this.clearTimeout(this.reconcileTimer);
			}
			for (const hub of this.hubs.values()) {
				if (hub.reloadTimer) {
					this.clearTimeout(hub.reloadTimer);
				}
				if (hub.powerTimer) {
					this.clearTimeout(hub.powerTimer);
				}
			}
			callback();
		} catch {
			callback();
		}
	}
}

if (require.main !== module) {
	// Export the constructor in compact mode
	module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new Sofabaton(options);
} else {
	// otherwise start the instance directly
	(() => new Sofabaton())();
}
