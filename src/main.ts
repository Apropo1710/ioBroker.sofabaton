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
import { EventStream, backoffDelay, type HubEventMessage, type PressMessage, type StreamMessage } from "./lib/events";
import { hubSegment } from "./lib/naming";
import { boundedNumber, powerPollSeconds } from "./lib/settings";
import type { Timers } from "./lib/timers";
import { KEY_REPEAT_MS, planVolume } from "./lib/volume";
import {
	buildHubBase,
	buildHubTree,
	KEY,
	objectUpdate,
	obsoleteIds,
	splitObsolete,
	VOLUME_REST,
	type Action,
	type ObjectSpec,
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
	/** The base objects exist, so states can be written */
	objectsReady: boolean;
	/** Activities and devices have been read from the hub */
	catalogLoaded: boolean;
	lastSeq: number | null;
	loading: Promise<void> | null;
	reloadAgain: boolean;
	reloadTimer: ioBroker.Timeout | undefined | null;
	/** Time at which `reloadTimer` fires */
	reloadDue: number;
	/** Failed loads in a row */
	failedLoads: number;
	powerTimer: ioBroker.Timeout | undefined | null;
	/** Last value of `remote.volume` (virtual, returns to VOLUME_REST) */
	volume: number;
	/** Time of the last `remote.mute` write */
	muteAt: number;
}

const API_GENERATION = "1";

/** First and longest delay before a failed synchronisation is repeated. */
const RETRY_MIN_MS = 30000;
const RETRY_MAX_MS = 3600000;

class Sofabaton extends utils.Adapter {
	private api: SofabatonApi | null = null;
	private stream: EventStream | null = null;
	private readonly hubs = new Map<string, HubRuntime>();
	/** relative state id -> action */
	private readonly actions = new Map<string, Action>();
	private readonly adapterTimers: Timers = {
		schedule: (callback, ms) => this.setTimeout(callback, ms),
		cancel: handle => this.clearTimeout(handle as ioBroker.Timeout),
	};
	private pollTimer: ioBroker.Interval | undefined | null = null;
	private reconcileTimer: ioBroker.Timeout | undefined | null = null;
	private reconcileDue = 0;
	private failedReconciles = 0;
	private reconciling: Promise<void> | null = null;
	private reconcileAgain = false;
	private instanceId = "";
	private lastPressSeq = -1;
	private streamConnected = false;
	private warnedObserve = false;
	private checkingServer = false;
	/** Obsolete objects already reported as kept because of custom settings */
	private readonly reportedKept = new Set<string>();

	public constructor(options: Partial<utils.AdapterOptions> = {}) {
		super({ ...options, name: "sofabaton" });
		this.on("ready", this.onReady.bind(this));
		this.on("stateChange", this.onStateChange.bind(this));
		this.on("message", this.onMessage.bind(this));
		this.on("unload", this.onUnload.bind(this));
	}

	private async onReady(): Promise<void> {
		await this.setState("info.connection", false, true);
		await this.markHubsUnreachable();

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

		const reconnect = boundedNumber(this.config.reconnectInterval, 5, 1, 300) * 1000;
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

		const poll = powerPollSeconds(this.config.powerPollInterval);
		if (poll > 0) {
			this.pollTimer = this.setInterval(() => this.pollAllPower(), poll * 1000);
		}
	}

	/**
	 * Run a promise in the background and log a failure instead of leaving it unhandled.
	 *
	 * @param task - the running promise
	 */
	private detach(task: Promise<unknown>): void {
		task.catch((error: unknown) => this.log.debug(`Background task failed: ${(error as Error).message}`));
	}

	// ---------------------------------------------------------------- stream

	private onStreamOpen(): void {
		this.streamConnected = true;
		this.log.info("Connected to the Sofabaton X Server event stream");
		this.detach(this.setState("info.connection", true, true));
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
		this.detach(this.setState("info.connection", false, true));
		for (const hub of this.hubs.values()) {
			hub.lastSeq = null;
			if (hub.objectsReady) {
				this.detach(this.setReachable(hub.key, false));
			}
		}
	}

	/**
	 * Write both reachability states of a hub.
	 *
	 * @param hubKey - relative id of the hub device
	 * @param reachable - hub is connected to the server
	 */
	private async setReachable(hubKey: string, reachable: boolean): Promise<void> {
		await this.setStateChangedAsync(`${hubKey}.info.connected`, reachable, true);
		await this.setStateChangedAsync(`${hubKey}.info.unreachable`, !reachable, true);
	}

	/** Nothing is known about the hubs before the server answers, so no state of the last run may claim a connection. */
	private async markHubsUnreachable(): Promise<void> {
		for (const id of Object.keys(await this.getAdapterObjectsAsync())) {
			const relative = id.substring(this.namespace.length + 1);
			if (/^[^.]+\.info\.connected$/.test(relative)) {
				await this.setStateChangedAsync(relative, false, true);
			} else if (/^[^.]+\.info\.unreachable$/.test(relative)) {
				await this.setStateChangedAsync(relative, true, true);
			}
		}
	}

	/**
	 * A connection that broke without a close (server host switched off, network lost) leaves the
	 * event stream seemingly open. When a request got no answer, ask the server once more and
	 * reconnect the stream if it does not answer either.
	 *
	 * @param error - error of the failed request
	 */
	private async checkServer(error: unknown): Promise<void> {
		if (!(error instanceof ApiError) || error.type !== "network_error") {
			return;
		}
		if (!this.api || !this.streamConnected || this.checkingServer) {
			return;
		}
		this.checkingServer = true;
		try {
			await this.api.getServer();
		} catch (probeError) {
			if (this.streamConnected && probeError instanceof ApiError && probeError.type === "network_error") {
				this.stream?.restart("server does not answer");
			}
		} finally {
			this.checkingServer = false;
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
				this.detach(this.onPress(message));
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
				this.detach(this.applyRunning(hub, Number.isFinite(id) ? id : null, name));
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
					this.detach(this.refreshStatus(hub));
				}
				return;
			case "hub_state":
			case "app_state":
			case "status_changed":
			case "ota":
				this.detach(this.refreshStatus(hub));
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
			this.detach(this.applyStatus(hub, { hub_id: hubId, enabled: false, status: null }));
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
		const due = Date.now() + delayMs;
		if (this.reconcileTimer) {
			if (this.reconcileDue <= due) {
				return;
			}
			// Do not let a pending retry delay an earlier run.
			this.clearTimeout(this.reconcileTimer);
		}
		this.reconcileDue = due;
		this.reconcileTimer = this.setTimeout(() => {
			this.reconcileTimer = null;
			this.detach(this.reconcileAll());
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
					this.failedReconciles = 0;
				} catch (error) {
					this.log.warn(`Synchronisation with the server failed: ${(error as Error).message}`);
					// Without a connection the reconnect synchronises again.
					if (this.streamConnected) {
						this.scheduleReconcile(backoffDelay(this.failedReconciles++, RETRY_MIN_MS, RETRY_MAX_MS));
					}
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
				objectsReady: false,
				catalogLoaded: false,
				lastSeq: null,
				loading: null,
				reloadAgain: false,
				reloadTimer: null,
				reloadDue: 0,
				failedLoads: 0,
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
		for (const hub of [...this.hubs.values()]) {
			if (!registered.has(hub.hubId)) {
				this.dropHub(hub);
			}
		}

		const objects = await this.getAdapterObjectsAsync();
		const ids = Object.keys(objects).map(id => id.substring(this.namespace.length + 1));
		for (const root of ids) {
			const obj = objects[`${this.namespace}.${root}`];
			const hubId = obj.type === "device" ? (obj.native as { hubId?: string } | undefined)?.hubId : undefined;
			if (!hubId || registered.has(hubId)) {
				continue;
			}
			let kept = ids.filter(id => id === root || id.startsWith(`${root}.`));
			// An empty list can also mean that the server lost its data, so keep everything then.
			if (registered.size) {
				const count = kept.length;
				kept = await this.removeObsolete(kept, objects);
				if (kept.length < count) {
					this.log.info(`Hub ${hubId} is no longer registered in the server; removed its objects`);
				}
			}
			for (const [id, value] of [
				[`${root}.info.connected`, false],
				[`${root}.info.unreachable`, true],
			] as const) {
				if (kept.includes(id)) {
					await this.setStateChangedAsync(id, value, true);
				}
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
		const due = Date.now() + delayMs;
		if (hub.reloadTimer) {
			if (hub.reloadDue <= due) {
				return;
			}
			// Do not let a pending retry delay an earlier run.
			this.clearTimeout(hub.reloadTimer);
		}
		hub.reloadDue = due;
		hub.reloadTimer = this.setTimeout(() => {
			hub.reloadTimer = null;
			this.detach(this.loadHub(hub));
		}, delayMs);
	}

	/**
	 * Load a hub again after a failure, with increasing delays.
	 *
	 * @param hub - hub runtime
	 */
	private retryHubLoad(hub: HubRuntime): void {
		// Without a connection the reconnect loads everything again.
		if (this.streamConnected && this.hubs.has(hub.hubId)) {
			this.scheduleHubReload(hub, backoffDelay(hub.failedLoads++, RETRY_MIN_MS, RETRY_MAX_MS));
		}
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
					this.retryHubLoad(hub);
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
			// Keep existing objects; only make sure the base exists. An event reports when the hub is ready.
			await this.applyObjects(hub, buildHubBase(hub.hubId, hub.name), null);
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
			activities,
			devices,
			commands,
			macros,
			favorites,
		});
		await this.applyObjects(hub, tree.objects, tree);

		if (activities) {
			hub.activities = activities;
			await this.updateActivityList(hub);
		}
		if (devices) {
			hub.devices = devices;
		}
		hub.catalogLoaded = true;
		if (activities && devices) {
			hub.failedLoads = 0;
		} else {
			this.retryHubLoad(hub);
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
	 * Create/update objects and delete obsolete ones.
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

		for (const spec of specs) {
			const current = existing[`${this.namespace}.${spec.id}`];
			if (!current) {
				await this.setObjectAsync(spec.id, JSON.parse(JSON.stringify(spec.obj)) as ioBroker.SettableObject);
			} else {
				const update = objectUpdate(current, spec.obj);
				if (update.common || update.native) {
					await this.extendObjectAsync(spec.id, update);
				}
			}
		}

		hub.objectsReady = true;

		// Actions of objects that were not read this time stay valid, like the objects themselves.
		const known = [...this.actions].filter(([, action]) => action.hubId === hub.hubId).map(([id]) => id);
		const gone = tree ? obsoleteIds(known, { hubKey: hub.key, objects: specs, ...tree }) : [];
		gone.forEach(id => this.actions.delete(id));
		for (const spec of specs) {
			if (spec.action) {
				this.actions.set(spec.id, spec.action);
			}
		}
		hub.activityStates.clear();
		hub.powerStates.clear();
		for (const [id, action] of this.actions) {
			if (action.hubId !== hub.hubId) {
				continue;
			}
			if (action.kind === "activity") {
				hub.activityStates.set(action.activityId, id);
			} else if (action.kind === "power") {
				hub.powerStates.set(action.deviceId, id);
			}
		}

		// The volume level is virtual; start every run from the rest value.
		await this.setStateChangedAsync(`${hub.key}.remote.volume`, hub.volume, true);

		if (tree) {
			const relative = Object.keys(existing).map(id => id.substring(this.namespace.length + 1));
			const obsolete = obsoleteIds(relative, { hubKey: hub.key, objects: specs, ...tree });
			await this.removeObsolete(obsolete, existing);
		}
	}

	/**
	 * Delete obsolete objects, except those with custom settings (history, sql, ...) and their parents.
	 *
	 * @param obsolete - relative ids that are no longer wanted
	 * @param objects - existing objects by full id
	 * @returns relative ids that were kept
	 */
	private async removeObsolete(obsolete: string[], objects: Record<string, ioBroker.Object>): Promise<string[]> {
		const { remove, keep, custom } = splitObsolete(obsolete, id => objects[`${this.namespace}.${id}`]);
		for (const id of remove) {
			this.log.debug(`Removing obsolete object ${id}`);
			await this.delObjectAsync(id);
		}
		for (const id of custom) {
			if (!this.reportedKept.has(id)) {
				this.reportedKept.add(id);
				this.log.warn(
					`${id} no longer exists in the hub, but is kept because it has custom settings (for example logging). Delete the object yourself if you no longer need it.`,
				);
			}
		}
		return keep;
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
			if (ready && (!wasReady || !hub.catalogLoaded)) {
				this.scheduleHubReload(hub, 500);
			}
		} catch (error) {
			this.log.debug(`Status of ${hub.name} not readable: ${(error as Error).message}`);
			this.detach(this.checkServer(error));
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
		await this.setReachable(k, connected);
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
	}

	/**
	 * Offer the activities of the hub as values of `currentActivityId`.
	 *
	 * @param hub - hub runtime
	 */
	private async updateActivityList(hub: HubRuntime): Promise<void> {
		const states: Record<string, string> = { 0: "Off" };
		for (const activity of hub.activities) {
			states[activity.activity_id] = activity.name;
		}
		const id = `${hub.key}.currentActivityId`;
		const obj = await this.getObjectAsync(id);
		if (obj?.type === "state" && JSON.stringify(obj.common.states) !== JSON.stringify(states)) {
			// extendObject merges the lists and would keep deleted activities.
			obj.common.states = states;
			await this.setObjectAsync(id, obj);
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
			this.detach(this.refreshPower(hub));
		}, delayMs);
	}

	private pollAllPower(): void {
		for (const hub of this.hubs.values()) {
			this.detach(this.refreshPower(hub));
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
			this.detach(this.checkServer(error));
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
		const hub = action && this.hubs.get(action.hubId);
		if (!api || !hub) {
			this.log.warn(
				`${relative} ignored: the state is read-only, no longer exists in the hub, or the hub has not been loaded yet`,
			);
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
				case "startActivity":
					await api.startActivity(hub.hubId, action.activityId);
					await this.setState(relative, true, true);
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
					// Volume up/down press `volumeSteps` times, so one trigger (for example an Alexa scene) is a noticeable step.
					const presses = action.volumeStep ? this.volumeSteps : 1;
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
			this.detach(this.checkServer(error));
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

	/** Presses per volume step (setting, 1 to 10). */
	private get volumeSteps(): number {
		return Math.round(boundedNumber(this.config.volumeSteps, 3, 1, 10));
	}

	/**
	 * Press volume up/down/mute for a write to the virtual `remote.volume`.
	 *
	 * @param hub - hub runtime
	 * @param value - written value
	 * @param relative - state id
	 */
	private async changeVolume(hub: HubRuntime, value: number, relative: string): Promise<void> {
		const plan = planVolume(hub.volume, value, Date.now() - hub.muteAt, this.volumeSteps);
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
		this.setTimeout(() => this.detach(this.refreshStatus(hub)), 4000);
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
