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
import {
	EventStream,
	backoffDelay,
	type HubEventMessage,
	type JobMessage,
	type PressMessage,
	type StreamMessage,
} from "./lib/events";
import { hubSegment } from "./lib/naming";
import { boundedNumber, powerPollSeconds, writtenBoolean, writtenNumber } from "./lib/settings";
import type { Timers } from "./lib/timers";
import { KEY_REPEAT_MS, MUTE_FOLLOW_MS, planVolume, VOLUME_SETTLE_MS, type VolumeState } from "./lib/volume";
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

/** A command that was not sent, because the commands before it took too long. */
class CommandDropped extends Error {}

/** A start (`on`) or stop of an activity that was sent, but is not confirmed by the hub yet. */
interface PendingActivity {
	activityId: number;
	on: boolean;
	/** Activities that were running or being started before; the hub may still report them */
	earlier: number[];
	/** The hub reported the opposite state, so the next report of the wanted state is the confirmation */
	opposite: boolean;
	/** The start was not answered in time, so it is unknown whether the hub executes it */
	uncertain?: boolean;
	/** Started with `currentActivityId`, which shows the new activity already */
	byId?: boolean;
	/** Time at which it was sent */
	at: number;
	/** Everything is to be switched off: activities that are stopped too if the hub reports them as running */
	stopNext?: number[];
	timer: ioBroker.Timeout | undefined;
}

/** Runtime state of one registered hub. */
interface HubRuntime {
	hubId: string;
	key: string;
	name: string;
	/** `name` was entered in the server, otherwise it is the name from the hub */
	ownName: boolean;
	enabled: boolean;
	mode: string;
	/** The log says that the app is connected */
	reportedObserve: boolean;
	runningActivityId: number | null;
	/** The hub or an event has told which activity is running; before that, null means unknown */
	activityKnown: boolean;
	/** Name from the last event, null: look it up in `activities` */
	runningName: string | null;
	/** Start or stop of an activity that the hub has not confirmed yet */
	pending: PendingActivity | null;
	/** A start that was followed by another activity from the remote; the hub may still report it until then */
	replaced: { activityId: number; until: number } | null;
	/** Hub and server are connected, and the server has read the hub data */
	ready: boolean;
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
	activitiesLoaded: boolean;
	lastSeq: number | null;
	/** Running status request */
	refreshing: Promise<boolean> | null;
	/** The answer of the running status request may be outdated */
	refreshAgain: boolean;
	/** State writes, one after another */
	writes: Promise<void>;
	/** Control requests, one after another in the order they were written */
	commands: Promise<unknown>;
	/** Time at which the last control request ended without an answer */
	unansweredAt: number;
	/** Last pressed button and its time */
	lastKey: { code: number; at: number };
	loading: Promise<void> | null;
	reloadAgain: boolean;
	reloadTimer: ioBroker.Timeout | undefined | null;
	/** Time at which `reloadTimer` fires */
	reloadDue: number;
	/** Failed loads in a row */
	failedLoads: number;
	/** Increased whenever the power states become newer than a list that is still being read */
	powerVersion: number;
	/** A device was switched after the last read of the power states from the hub */
	powerSwitched: boolean;
	/** Failed attempts in a row to read the power states */
	failedPowerReads: number;
	powerTimer: ioBroker.Timeout | undefined | null;
	/** Time at which `powerTimer` fires */
	powerDue: number;
	/** Presses of the current movement of `remote.volume` and whether it muted */
	volume: VolumeState;
	/** Ends the movement */
	volumeTimer: ioBroker.Timeout | undefined | null;
	/** Newest value of `remote.volume` that has not been handled yet */
	volumeTarget: { value: number; followsMute: boolean } | null;
	volumeBusy: boolean;
	/** The device was operated in another way since the last press */
	volumeReset: boolean;
	/** Time of the last `remote.mute` write */
	muteAt: number;
}

const API_GENERATION = "1";

/** First and longest delay before a failed synchronisation is repeated. */
const RETRY_MIN_MS = 30000;
const RETRY_MAX_MS = 3600000;

/** Longest time a hub may take to confirm the start or stop of an activity. */
const ACTIVITY_TIMEOUT_MS = 60000;

/** Time after which the status is read again to see the effect of a command for an activity. */
const STATUS_CHECK_MS = 4000;

/** Interval for checking that the server still answers. */
const SERVER_CHECK_MS = 60000;

/** Delay and number of further attempts when the power states could not be read. */
const POWER_RETRY_MS = 10000;
const POWER_RETRIES = 3;

/** Actions of buttons: only `true` presses them, `false` is the release. */
const BUTTON_KINDS: Action["kind"][] = ["startActivity", "allOff", "send", "key", "mute", "findRemote", "refresh"];

/** Actions that start or stop an activity. */
const ACTIVITY_KINDS: Action["kind"][] = ["activity", "startActivity", "currentActivityId", "allOff"];

/** A command that had to wait longer than this for earlier commands is dropped. */
const COMMAND_MAX_WAIT_MS = 30000;

/** Values of the states below `<hub>.info` while the hub cannot be reached. */
const OFFLINE_STATES: [string, ioBroker.StateValue][] = [
	["connected", false],
	["unreachable", true],
	["mode", "disconnected"],
	["controllable", false],
	["appConnected", false],
	["catalogReady", false],
];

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
	private serverTimer: ioBroker.Interval | undefined | null = null;
	private pollTimer: ioBroker.Interval | undefined | null = null;
	private reconcileTimer: ioBroker.Timeout | undefined | null = null;
	private reconcileDue = 0;
	private failedReconciles = 0;
	private reconciling: Promise<void> | null = null;
	private reconcileAgain = false;
	/** relative state id -> number of the newest value written by a user or script */
	private readonly lastWrite = new Map<string, number>();
	private writeCount = 0;
	/** relative state id -> number of written values whose command has not been handled yet */
	private readonly waiting = new Map<string, number>();
	private instanceId = "";
	private lastPressSeq = -1;
	private streamConnected = false;
	private reportedUnreachable = false;
	private checkingServer = false;
	private readonly stopping = new AbortController();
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
		} catch (error) {
			this.log.warn(`Server URL: ${(error as Error).message}`);
		}
		if (!baseUrl) {
			this.log.warn("No valid Sofabaton X Server URL configured. Please open the instance settings.");
			return;
		}
		this.api = new SofabatonApi({ baseUrl, token: this.config.token });
		this.log.info(`Using Sofabaton X Server at ${baseUrl}`);

		await this.subscribeStatesAsync("*");
		if (this.stopping.signal.aborted) {
			return;
		}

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
		this.serverTimer = this.setInterval(() => this.detach(this.probeServer()), SERVER_CHECK_MS);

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
		this.reportedUnreachable = false;
		this.log.info("Connected to the Sofabaton X Server event stream");
		this.detach(this.setState("info.connection", true, true));
		this.scheduleReconcile(0);
	}

	private onStreamClose(reason: string): void {
		const wasConnected = this.streamConnected;
		this.streamConnected = false;
		if (wasConnected) {
			this.log.warn(`Lost connection to the Sofabaton X Server (${reason}); reconnecting`);
		} else if (!this.reportedUnreachable) {
			this.log.warn(`Sofabaton X Server not reachable (${reason}); trying again until it answers`);
		} else {
			this.log.debug(`Sofabaton X Server not reachable (${reason}); retrying`);
		}
		this.reportedUnreachable = true;
		this.detach(this.setState("info.connection", false, true));
		for (const hub of this.hubs.values()) {
			hub.lastSeq = null;
			this.detach(this.setOffline(hub));
		}
	}

	/**
	 * Whether the hub is still registered. A removed hub must not get objects or states again.
	 *
	 * @param hub - hub runtime
	 */
	private isRegistered(hub: HubRuntime): boolean {
		return this.hubs.get(hub.hubId) === hub;
	}

	/**
	 * Write states of a hub after all earlier writes, so the last event wins. Nothing is written
	 * before the objects exist or after the hub was removed.
	 *
	 * @param hub - hub runtime
	 * @param write - writes the states; reads the values from `hub` when it runs
	 */
	private writeStates(hub: HubRuntime, write: () => Promise<void>): Promise<void> {
		const task = hub.writes.then(async () => {
			if (hub.objectsReady && this.isRegistered(hub)) {
				await write();
			}
		});
		hub.writes = task.catch(() => undefined);
		return task;
	}

	/**
	 * The hub cannot be reached, so none of its states may claim a connection.
	 *
	 * @param hub - hub runtime
	 */
	private setOffline(hub: HubRuntime): Promise<void> {
		hub.mode = "disconnected";
		hub.ready = false;
		return this.writeStates(hub, async () => {
			for (const [id, value] of OFFLINE_STATES) {
				await this.setStateChangedAsync(`${hub.key}.info.${id}`, value, true);
			}
		});
	}

	/** Nothing is known about the hubs before the server answers, so no state of the last run may claim a connection. */
	private async markHubsUnreachable(): Promise<void> {
		for (const id of Object.keys(await this.getAdapterObjectsAsync())) {
			const relative = id.substring(this.namespace.length + 1);
			const name = /^[^.]+\.info\.([^.]+)$/.exec(relative)?.[1];
			const offline = OFFLINE_STATES.find(([key]) => key === name);
			if (offline) {
				await this.setStateChangedAsync(relative, offline[1], true);
			}
		}
	}

	/**
	 * A connection that broke without a close (server host switched off, network lost) leaves the
	 * event stream seemingly open. When a request got no answer, check the server.
	 *
	 * @param error - error of the failed request
	 */
	private async checkServer(error: unknown): Promise<void> {
		if (error instanceof ApiError && error.unanswered) {
			await this.probeServer();
		}
	}

	/** Ask the server for its version and reconnect the event stream if it does not answer. */
	private async probeServer(): Promise<void> {
		if (!this.api || !this.streamConnected || this.checkingServer) {
			return;
		}
		this.checkingServer = true;
		try {
			await this.api.getServer();
		} catch (probeError) {
			if (this.streamConnected && probeError instanceof ApiError && probeError.unanswered) {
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
			case "job_event":
				this.onJobEvent(message);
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
				// A status that is being read may be older than this event.
				hub.refreshAgain = true;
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

	private onJobEvent({ hub_id: hubId, job }: JobMessage): void {
		const hub = this.hubs.get(hubId);
		if (!hub || !job.kind.startsWith("refresh") || !["done", "failed", "cancelled"].includes(job.status)) {
			return;
		}
		if (job.status !== "done") {
			this.log.warn(
				`Hub ${hub.name}: the server could not read all data from the hub (${job.error?.title ?? job.status})`,
			);
		}
		this.scheduleHubReload(hub, 500);
	}

	private onServerEvent(hubId: string, kind: string): void {
		if (!kind.startsWith("hub_")) {
			return;
		}
		const hub = this.hubs.get(hubId);
		if ((kind === "hub_disabled" || kind === "hub_removed") && hub) {
			hub.refreshAgain = true;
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
		await this.writeStates(hub, async () => {
			await this.setState(`${p}.label`, message.label ?? "", true);
			await this.setState(`${p}.slot`, message.slot ?? null, true);
			await this.setState(`${p}.pressType`, message.press_type, true);
			await this.setState(`${p}.deviceKey`, message.device_key ?? "", true);
			await this.setState(`${p}.deviceId`, message.device_id, true);
			await this.setState(`${p}.commandId`, message.command_id ?? null, true);
			await this.setState(`${p}.time`, Number.isFinite(time) ? time : Date.now(), true);
			await this.setState(`${p}.json`, JSON.stringify(message), true);
		});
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
					if (this.stopping.signal.aborted) {
						return;
					}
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
		if (this.stopping.signal.aborted) {
			return;
		}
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
		if (this.stopping.signal.aborted) {
			return;
		}
		if (!views.length) {
			this.log.warn(
				"No hub is registered in the Sofabaton X Server. Add your hub in the server's control panel.",
			);
		}
		const registered = new Set(views.map(v => v.hub_id));
		await this.removeUnregisteredHubs(registered);

		// In parallel, so a slow hub does not delay the others.
		await Promise.all(views.map(view => this.loadHub(this.runtimeFor(view))));
	}

	private runtimeFor(view: HubView): HubRuntime {
		const name = view.config?.name || view.hub_name || view.hub_id;
		let hub = this.hubs.get(view.hub_id);
		if (!hub) {
			hub = {
				hubId: view.hub_id,
				key: hubSegment(view.hub_id),
				name,
				ownName: false,
				enabled: view.enabled,
				mode: view.status?.mode ?? "disconnected",
				reportedObserve: false,
				runningActivityId: null,
				activityKnown: false,
				runningName: null,
				pending: null,
				replaced: null,
				ready: false,
				volume: { muted: false, net: 0 },
				volumeTimer: null,
				volumeTarget: null,
				volumeBusy: false,
				volumeReset: false,
				muteAt: 0,
				activities: [],
				devices: [],
				activityStates: new Map(),
				powerStates: new Map(),
				objectsReady: false,
				catalogLoaded: false,
				activitiesLoaded: false,
				lastSeq: null,
				refreshing: null,
				refreshAgain: false,
				writes: Promise.resolve(),
				commands: Promise.resolve(),
				unansweredAt: 0,
				lastKey: { code: 0, at: 0 },
				loading: null,
				reloadAgain: false,
				reloadTimer: null,
				reloadDue: 0,
				failedLoads: 0,
				powerVersion: 0,
				powerSwitched: false,
				failedPowerReads: 0,
				powerTimer: null,
				powerDue: 0,
			};
			this.hubs.set(view.hub_id, hub);
		}
		hub.name = name;
		hub.ownName = !!view.config?.name;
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
				await this.dropHub(hub);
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
			for (const [name, value] of OFFLINE_STATES) {
				if (kept.includes(`${root}.info.${name}`)) {
					await this.setStateChangedAsync(`${root}.info.${name}`, value, true);
				}
			}
		}
	}

	/**
	 * Forget a hub and wait until nothing writes its objects any more, so they can be deleted.
	 *
	 * @param hub - hub runtime
	 */
	private async dropHub(hub: HubRuntime): Promise<void> {
		this.hubs.delete(hub.hubId);
		this.endPending(hub);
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
		await hub.loading;
		await hub.refreshing;
		await hub.writes;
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
		if (this.streamConnected && this.isRegistered(hub)) {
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
					if (!this.isRegistered(hub)) {
						return;
					}
					this.log.warn(`Hub ${hub.name}: loading failed: ${(error as Error).message}`);
					this.retryHubLoad(hub);
				}
			} while (hub.reloadAgain && this.isRegistered(hub));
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
		if (!hub.objectsReady) {
			await this.applyObjects(hub, buildHubBase(hub.hubId, hub.name), null);
		}
		// Write the status first, so the running activity is known while the lists are being read.
		if (!(await this.refreshStatus(hub))) {
			throw new Error("the status could not be read");
		}
		if (!this.isRegistered(hub)) {
			return;
		}
		if (!hub.ready) {
			// Keep existing objects. An event reports when the hub is ready.
			await this.applyObjects(hub, buildHubBase(hub.hubId, hub.name), null);
			if (hub.enabled && hub.mode === "disconnected" && this.streamConnected) {
				this.log.info(`Hub ${hub.name} is not connected to the server`);
			}
			if (hub.ready) {
				hub.reloadAgain = true;
			}
			return;
		}

		const objects = await this.getAdapterObjectsAsync();
		const info = await this.tryRead(hub, () => api.getInfo(hub.hubId), `hub info of ${hub.name}`);
		const activities = await this.tryRead(hub, () => api.listActivities(hub.hubId), `activities of ${hub.name}`);
		const devices = await this.tryRead(hub, () => api.listDevices(hub.hubId), `devices of ${hub.name}`);
		const commands = new Map<number, Command[] | null>();
		const macros = new Map<number, Macro[] | null>();
		const favorites = new Map<number, Favorite[] | null>();
		if (info?.name && !hub.ownName) {
			hub.name = info.name;
		}
		for (const device of devices ?? []) {
			commands.set(
				device.device_id,
				await this.tryRead(
					hub,
					() => api.listCommands(hub.hubId, device.device_id),
					`commands of ${device.name}`,
				),
			);
		}
		for (const activity of activities ?? []) {
			macros.set(
				activity.activity_id,
				await this.tryRead(
					hub,
					() => api.listMacros(hub.hubId, activity.activity_id),
					`macros of ${activity.name}`,
				),
			);
			const list = await this.tryRead(
				hub,
				() => api.listFavorites(hub.hubId, activity.activity_id),
				`favorites of ${activity.name}`,
			);
			// The server also answers with an empty list when it cannot read the buttons of the activity.
			const readable =
				!list ||
				list.length > 0 ||
				!this.hasFavorites(hub, activity.activity_id, objects) ||
				(await this.tryRead(
					hub,
					() => api.listButtons(hub.hubId, activity.activity_id),
					`buttons of ${activity.name}`,
				));
			favorites.set(activity.activity_id, readable ? list : null);
		}

		if (!this.isRegistered(hub)) {
			return;
		}

		const existing = Object.keys(objects).map(id => id.substring(this.namespace.length + 1));
		const tree = buildHubTree(
			{ hubId: hub.hubId, hubName: hub.name, activities, devices, commands, macros, favorites },
			existing,
		);
		await this.applyObjects(hub, tree.objects, tree);

		if (activities) {
			hub.activities = activities;
			hub.activitiesLoaded = true;
			await this.updateActivityList(hub);
		}
		hub.catalogLoaded = true;
		if (info) {
			await this.writeStates(hub, async () => {
				await this.setStateChangedAsync(`${hub.key}.info.model`, info.model ?? "", true);
				await this.setStateChangedAsync(`${hub.key}.info.name`, info.name ?? hub.name, true);
			});
		}
		await this.updateCurrentActivityStates(hub);
		if (devices && !hub.powerVersion) {
			hub.devices = devices;
			await this.applyPower(hub, devices);
		}
		// The list contains the power states of the server's last read, so only use them until the hub was asked.
		this.schedulePowerRefresh(hub, 1000);
		// Reading the lists takes a while, so the status from the beginning may be outdated.
		const statusRead = await this.refreshStatus(hub);
		const lists = [info, activities, devices, ...commands.values(), ...macros.values(), ...favorites.values()];
		const missing = lists.filter(list => !list).length;
		if (statusRead && !missing) {
			hub.failedLoads = 0;
		} else {
			if (missing && !hub.failedLoads) {
				this.log.warn(`Hub ${hub.name}: ${missing} list(s) could not be read; trying again later`);
			}
			this.retryHubLoad(hub);
		}
		this.log.debug(
			`Hub ${hub.name}: ${activities?.length ?? "?"} activities, ${devices?.length ?? "?"} devices loaded`,
		);
	}

	/**
	 * Whether there are objects for favorites of an activity.
	 *
	 * @param hub - hub runtime
	 * @param activityId - activity
	 * @param objects - existing objects by full id
	 */
	private hasFavorites(hub: HubRuntime, activityId: number, objects: Record<string, ioBroker.Object>): boolean {
		const parent = `${this.namespace}.${hub.key}.activities.`;
		// A renamed activity can have two channels, if the old one was kept because of custom settings.
		const channels = Object.keys(objects).filter(
			id =>
				id.startsWith(parent) &&
				!id.includes(".", parent.length) &&
				objects[id].native?.activityId === activityId,
		);
		return channels.some(channel => Object.keys(objects).some(id => id.startsWith(`${channel}.favorites.`)));
	}

	/**
	 * Read a list of a hub.
	 *
	 * @param hub - hub runtime
	 * @param read - sends the request
	 * @param what - description for the log
	 * @returns null if it could not be read, or if the hub was removed or the adapter stopped meanwhile
	 */
	private async tryRead<T>(hub: HubRuntime, read: () => Promise<T>, what: string): Promise<T | null> {
		if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
			return null;
		}
		try {
			return await read();
		} catch (error) {
			this.log.debug(`Could not read ${what}: ${(error as Error).message}`);
			this.detach(this.checkServer(error));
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
		if (!hub.volumeBusy && !hub.volumeTimer) {
			await this.setStateChangedAsync(`${hub.key}.remote.volume`, hub.volume.muted ? 0 : VOLUME_REST, true);
		}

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

	/**
	 * Read the status of a hub and write its states. Events that arrive meanwhile are newer than
	 * the answer, so it is read again then.
	 *
	 * @param hub - hub runtime
	 * @returns false if the status could not be read
	 */
	private refreshStatus(hub: HubRuntime): Promise<boolean> {
		if (hub.refreshing) {
			hub.refreshAgain = true;
			return hub.refreshing;
		}
		hub.refreshing = this.readStatus(hub).finally(() => {
			hub.refreshing = null;
		});
		return hub.refreshing;
	}

	private async readStatus(hub: HubRuntime): Promise<boolean> {
		try {
			while (this.api && this.isRegistered(hub)) {
				hub.refreshAgain = false;
				let view: HubStatusView;
				try {
					view = await this.api.getStatus(hub.hubId);
				} catch (error) {
					if (hub.refreshAgain) {
						// Requested again meanwhile, for example after a reconnect.
						continue;
					}
					throw error;
				}
				if (!hub.refreshAgain) {
					await this.applyStatus(hub, view);
				}
				if (!hub.refreshAgain) {
					break;
				}
			}
			// A running load reads the lists anyway.
			if (hub.ready && !hub.catalogLoaded && !hub.loading) {
				this.scheduleHubReload(hub, 500);
			}
			return true;
		} catch (error) {
			this.log.debug(`Status of ${hub.name} not readable: ${(error as Error).message}`);
			this.detach(this.checkServer(error));
			if (!hub.loading) {
				this.retryHubLoad(hub);
			}
			return false;
		}
	}

	private async applyStatus(hub: HubRuntime, view: HubStatusView): Promise<void> {
		if (!this.isRegistered(hub)) {
			return;
		}
		const status = view.status;
		const connected = view.enabled && !!status?.hub_connected && this.streamConnected;
		const mode = connected ? status.mode : "disconnected";
		if (hub.mode === "observe" && mode === "control") {
			// The app is closed, so everything that could not be read before is available now.
			this.schedulePowerRefresh(hub, 1000);
			if (hub.failedLoads) {
				this.scheduleHubReload(hub, 500);
			}
		}
		hub.enabled = view.enabled;
		hub.mode = mode;
		hub.ready = connected && !!status?.catalog_ready;
		if (!hub.ready) {
			// The lists are read again as soon as the hub is back.
			hub.catalogLoaded = false;
		}
		if (mode === "observe" && !hub.reportedObserve) {
			hub.reportedObserve = true;
			this.log.info(
				`Hub ${hub.name}: the Sofabaton app is connected through the server, so ioBroker can only read. Close the app to control the hub again.`,
			);
		} else if (mode === "control") {
			hub.reportedObserve = false;
		}
		const running = status?.running_activity;
		// Until the server has read the hub, no activity means unknown and not off.
		if (connected && (running || hub.ready)) {
			hub.activityKnown = true;
			this.setRunning(hub, running?.activity_id ?? null);
			hub.runningName = running?.name ?? null;
			if (!running && hub.pending && !hub.pending.on && Date.now() - hub.pending.at >= STATUS_CHECK_MS) {
				// Nothing is running, as wanted. An activity that is started from now on is a new one.
				this.endPending(hub);
			}
			this.checkPending(hub);
			this.stopNextActivity(hub);
		}
		const k = hub.key;
		await this.writeStates(hub, async () => {
			await this.setStateChangedAsync(`${k}.info.connected`, connected, true);
			await this.setStateChangedAsync(`${k}.info.unreachable`, !connected, true);
			await this.setStateChangedAsync(`${k}.info.mode`, mode, true);
			await this.setStateChangedAsync(`${k}.info.controllable`, connected && !!status?.controllable, true);
			await this.setStateChangedAsync(`${k}.info.appConnected`, connected && !!status?.app_connected, true);
			await this.setStateChangedAsync(`${k}.info.catalogReady`, hub.ready, true);
			const firmware = [status?.hub_version, status?.firmware_version].filter(v => v != null && v !== "");
			if (firmware.length) {
				await this.setStateChangedAsync(`${k}.info.firmware`, firmware.join(" "), true);
			}
		});
		await this.updateCurrentActivityStates(hub);
	}

	private setRunning(hub: HubRuntime, activityId: number | null): void {
		if (hub.runningActivityId !== activityId) {
			hub.runningActivityId = activityId;
			this.resetVolume(hub);
		}
	}

	/**
	 * Forget that `remote.volume` muted the device: it was operated in another way since.
	 *
	 * @param hub - hub runtime
	 */
	private resetVolume(hub: HubRuntime): void {
		if (hub.volumeBusy) {
			hub.volumeReset = true;
			return;
		}
		const changed = hub.volume.muted || !!hub.volumeTimer;
		if (hub.volumeTimer) {
			this.clearTimeout(hub.volumeTimer);
			hub.volumeTimer = null;
		}
		hub.volume = { muted: false, net: 0 };
		if (changed) {
			this.detach(
				this.writeStates(hub, async () => {
					await this.setStateChangedAsync(`${hub.key}.remote.volume`, VOLUME_REST, true);
				}),
			);
		}
	}

	private async applyRunning(hub: HubRuntime, activityId: number | null, name: string | null): Promise<void> {
		hub.activityKnown = true;
		this.setRunning(hub, activityId);
		hub.runningName = name;
		const pending = hub.pending;
		if (pending && activityId && ![pending.activityId, ...pending.earlier].includes(activityId)) {
			// Another activity was started, for example on the remote.
			if (pending.on) {
				hub.replaced = { activityId: pending.activityId, until: Date.now() + ACTIVITY_TIMEOUT_MS };
			}
			this.endPending(hub);
		}
		if (pending?.stopNext && activityId == null) {
			// Everything is off, as wanted.
			this.endPending(hub);
		}
		this.checkPending(hub);
		this.stopNextActivity(hub);
		await this.updateCurrentActivityStates(hub);
	}

	private updateCurrentActivityStates(hub: HubRuntime): Promise<void> {
		return this.writeStates(hub, async () => {
			if (!hub.activityKnown) {
				return;
			}
			const id = hub.runningActivityId;
			const name = hub.runningName ?? hub.activities.find(a => a.activity_id === id)?.name ?? String(id);
			await this.setStateChangedAsync(`${hub.key}.currentActivity`, id == null ? "" : name, true);
			// Do not reset what the user just switched; the hub confirms it only when it is finished.
			const pending = hub.pending;
			const idState = `${hub.key}.currentActivityId`;
			const keepId = pending && (pending.on ? pending.byId : pending.activityId === id);
			if (!keepId && !this.waiting.has(idState)) {
				await this.setStateChangedAsync(idState, id ?? 0, true);
			}
			for (const [activityId, stateId] of [...hub.activityStates]) {
				if (activityId === pending?.activityId || this.waiting.has(stateId)) {
					continue;
				}
				await this.setStateChangedAsync(stateId, activityId === id, true);
			}
		});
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

	private applyPower(hub: HubRuntime, devices: Device[]): Promise<void> {
		return this.writeStates(hub, async () => {
			for (const device of devices) {
				const stateId = hub.powerStates.get(device.device_id);
				if (stateId && device.power_state != null && !this.waiting.has(stateId)) {
					await this.setStateChangedAsync(stateId, device.power_state === 1, true);
				}
			}
		});
	}

	private schedulePowerRefresh(hub: HubRuntime, delayMs: number): void {
		if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
			return;
		}
		const due = Date.now() + delayMs;
		if (hub.powerTimer) {
			if (hub.powerDue >= due) {
				// Devices need the time to switch, so never read earlier than planned.
				return;
			}
			this.clearTimeout(hub.powerTimer);
		}
		hub.powerDue = due;
		hub.powerTimer = this.setTimeout(() => {
			hub.powerTimer = null;
			this.detach(this.refreshPower(hub));
		}, delayMs);
	}

	private pollAllPower(): void {
		for (const hub of this.hubs.values()) {
			// After a command a read is planned already; an earlier one would return the old state.
			if (!hub.powerTimer) {
				this.detach(this.refreshPower(hub));
			}
		}
	}

	private async refreshPower(hub: HubRuntime): Promise<void> {
		const api = this.api;
		if (!api || !hub.enabled || hub.mode === "disconnected" || !hub.powerStates.size) {
			return;
		}
		try {
			// refresh=true is the only read of the hub's power bytes; it needs control mode.
			const fromHub = hub.mode === "control";
			if (!fromHub && hub.powerSwitched) {
				// The server only has its older list. The hub is asked when the app is closed.
				return;
			}
			const version = hub.powerVersion;
			const devices = await api.listDevices(hub.hubId, fromHub);
			if (hub.powerVersion !== version) {
				// Switched meanwhile, so this list may be outdated.
				this.schedulePowerRefresh(hub, 5000);
				return;
			}
			hub.powerVersion++;
			hub.powerSwitched = false;
			hub.failedPowerReads = 0;
			hub.devices = devices;
			await this.applyPower(hub, devices);
		} catch (error) {
			this.log.debug(`Power states of ${hub.name} not readable: ${(error as Error).message}`);
			if (hub.failedPowerReads++ < POWER_RETRIES) {
				this.schedulePowerRefresh(hub, POWER_RETRY_MS);
			}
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
		const on = writtenBoolean(state.val);
		if (!on && BUTTON_KINDS.includes(action.kind)) {
			return;
		}
		const write = ++this.writeCount;
		this.lastWrite.set(relative, write);
		this.waiting.set(relative, (this.waiting.get(relative) ?? 0) + 1);
		try {
			switch (action.kind) {
				case "key": {
					// Volume up/down press `volumeSteps` times, so one trigger (for example an Alexa scene) is a noticeable step.
					const presses = action.volumeStep ? this.volumeSteps : 1;
					if (await this.press(hub, action.code, presses, relative)) {
						if (action.volumeStep) {
							this.resetVolume(hub);
						}
						await this.confirm(hub, relative, true, write);
					}
					return;
				}
				case "mute":
					hub.muteAt = Date.now();
					if (await this.press(hub, KEY.MUTE, 1, relative)) {
						this.resetVolume(hub);
						await this.confirm(hub, relative, true, write);
					}
					return;
				case "volume":
					await this.changeVolume(hub, writtenNumber(state.val), relative);
					return;
				case "refresh":
					await this.refreshHub(hub, relative);
					return;
				default:
					await this.enqueue(hub, () => this.execute(api, hub, action, relative, state.val, write));
			}
		} catch (error) {
			if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
				return;
			}
			if (error instanceof CommandDropped) {
				this.log.warn(`Hub ${hub.name}: ${relative} not sent, ${error.message}`);
			} else {
				this.reportControlError(hub, relative, error);
				this.detach(this.checkServer(error));
			}
			if (action.kind === "activity") {
				await this.confirm(hub, relative, hub.runningActivityId === action.activityId, write);
			} else if (action.kind === "currentActivityId") {
				await this.confirmRunning(hub, relative, write);
			} else if (action.kind === "power") {
				await this.restorePower(hub, relative, action.deviceId, write);
				if (this.mayBeExecuted(error)) {
					// The hub may have switched the device nevertheless.
					this.schedulePowerRefresh(hub, 10000);
				}
			}
			if (ACTIVITY_KINDS.includes(action.kind) && this.mayBeExecuted(error)) {
				this.scheduleStatusCheck(hub);
			}
		} finally {
			const left = (this.waiting.get(relative) ?? 1) - 1;
			if (left) {
				this.waiting.set(relative, left);
			} else {
				this.waiting.delete(relative);
			}
		}
	}

	/**
	 * Run a command of a hub after all commands that were written before it. The server works on parallel
	 * requests in any order, so each one waits for the answer to the previous one.
	 *
	 * @param hub - hub runtime
	 * @param run - sends the command
	 */
	private enqueue<T>(hub: HubRuntime, run: () => Promise<T>): Promise<T> {
		const written = Date.now();
		const task = hub.commands.then(() => {
			if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
				throw new CommandDropped("the hub was removed or the adapter stops");
			}
			// Do not surprise the user with commands that are sent long after they were written.
			if (hub.unansweredAt > written) {
				throw new CommandDropped("the server did not answer the command before");
			}
			if (Date.now() - written > COMMAND_MAX_WAIT_MS) {
				throw new CommandDropped("the commands before took too long");
			}
			return run();
		});
		hub.commands = task.catch((error: unknown) => {
			if (error instanceof ApiError && error.unanswered) {
				hub.unansweredAt = Date.now();
			}
		});
		return task;
	}

	/**
	 * Execute a command that consists of one request.
	 *
	 * @param api - REST client
	 * @param hub - hub runtime
	 * @param action - action of the written state
	 * @param relative - state id
	 * @param value - written value
	 * @param write - number of this value
	 */
	private async execute(
		api: SofabatonApi,
		hub: HubRuntime,
		action: Action,
		relative: string,
		value: ioBroker.StateValue,
		write: number,
	): Promise<void> {
		const on = writtenBoolean(value);
		switch (action.kind) {
			case "activity":
				if (on) {
					await this.switchActivity(hub, action.activityId, true);
				} else if (this.activeActivities(hub).includes(action.activityId)) {
					await this.switchActivity(hub, action.activityId, false);
				} else if (hub.runningActivityId === action.activityId) {
					this.log.info(
						`Hub ${hub.name}: ${relative} not sent, the hub is already starting another activity`,
					);
					await this.confirm(hub, relative, true, write);
					return;
				}
				await this.confirm(hub, relative, on, write);
				this.scheduleStatusCheck(hub);
				return;
			case "startActivity":
				await this.switchActivity(hub, action.activityId, true);
				await this.confirm(hub, relative, true, write);
				this.scheduleStatusCheck(hub);
				return;
			case "currentActivityId": {
				const target = writtenNumber(value);
				if (target === 0) {
					if (!(await this.stopRunning(hub)) && !hub.activityKnown) {
						return;
					}
				} else if (hub.activities.some(a => a.activity_id === target)) {
					await this.switchActivity(hub, target, true);
					if (hub.pending) {
						hub.pending.byId = true;
					}
				} else {
					this.log.warn(
						hub.activitiesLoaded
							? `Hub ${hub.name}: there is no activity with the ID ${String(value)}`
							: `Hub ${hub.name}: ${relative} not sent, the activities have not been loaded yet`,
					);
					await this.confirmRunning(hub, relative, write);
					return;
				}
				await this.confirm(hub, relative, target, write);
				this.scheduleStatusCheck(hub);
				return;
			}
			case "allOff":
				if (await this.stopRunning(hub)) {
					await this.confirm(hub, relative, true, write);
				}
				this.scheduleStatusCheck(hub);
				return;
			case "send":
				await api.send(hub.hubId, action.entityId, action.commandId);
				await this.confirm(hub, relative, true, write);
				return;
			case "power":
				if (!action.controllable) {
					this.log.warn(
						`Hub ${hub.name}: device ${action.deviceId} has no power behaviour configured in the Sofabaton app; use its power command instead`,
					);
					await this.restorePower(hub, relative, action.deviceId, write);
					return;
				}
				// Lists that are being read now may still contain the old state.
				hub.powerVersion++;
				hub.powerSwitched = true;
				await api.send(hub.hubId, action.deviceId, on ? POWER_ON_KEY : POWER_OFF_KEY);
				hub.powerVersion++;
				hub.devices
					.filter(device => device.device_id === action.deviceId)
					.forEach(device => (device.power_state = on ? 1 : 0));
				await this.confirm(hub, relative, on, write);
				this.schedulePowerRefresh(hub, 5000);
				return;
			case "findRemote":
				await api.findRemote(hub.hubId);
				await this.confirm(hub, relative, true, write);
				return;
			default:
				return;
		}
	}

	/**
	 * Let the server read the hub again, because it answers with stored lists that do not contain
	 * changes made in the app. The end of the job is reported as an event and loads the new lists.
	 *
	 * @param hub - hub runtime
	 * @param relative - state id
	 */
	private async refreshHub(hub: HubRuntime, relative: string): Promise<void> {
		try {
			await this.enqueue(hub, async () => this.api?.refreshSnapshot(hub.hubId));
			this.log.info(`Hub ${hub.name}: the server reads all data from the hub, this can take some minutes`);
			await this.confirm(hub, relative, true);
			return;
		} catch (error) {
			if (!(error instanceof ApiError)) {
				throw error;
			}
			if (error.status === 401 || error.status === 403) {
				const reason =
					error.type === "auth_required"
						? "the server needs an access token to read the hub again. Enter one in the instance settings"
						: `the server does not accept the access token for reading the hub again (${error.type}). Check it in the instance settings`;
				this.log.warn(
					`Hub ${hub.name}: ${reason} or use "Refresh all" in the control panel. Only the data stored in the server is loaded now.`,
				);
			} else if (error.type === "hub_job_running") {
				this.log.info(`Hub ${hub.name}: the server is busy with the hub; only its stored data is loaded now`);
			} else {
				throw error;
			}
		}
		await this.confirm(hub, relative, true);
		await this.loadHub(hub);
	}

	/**
	 * Press a hub button in the running activity; the hub sends it to the device the activity assigns
	 * to that button. There is a pause between presses of the same button, because TVs drop presses that
	 * follow too closely.
	 *
	 * @param hub - hub runtime
	 * @param code - hub button code
	 * @param presses - number of presses
	 * @param relative - state id, for the log
	 * @returns whether anything was sent
	 */
	private press(hub: HubRuntime, code: number, presses: number, relative: string): Promise<boolean> {
		return this.enqueue(hub, async () => {
			hub.volumeReset = false;
			for (let i = 0; i < presses; i++) {
				if (this.stopping.signal.aborted) {
					return false;
				}
				const pause = hub.lastKey.code === code ? hub.lastKey.at + KEY_REPEAT_MS - Date.now() : 0;
				if (pause > 0) {
					await this.delay(Math.min(pause, KEY_REPEAT_MS));
				}
				const activityId = hub.runningActivityId;
				const pending = hub.pending;
				const isStopping = pending?.activityId === activityId && !pending?.on;
				const isReplaced = !!pending?.on && !pending.uncertain && pending.activityId !== activityId;
				if (activityId == null || isStopping || isReplaced || !this.isRegistered(hub)) {
					let reason = hub.activityKnown ? "no activity running" : "the running activity is not known yet";
					if (isReplaced) {
						reason = "the hub is still starting an activity";
					}
					this.log.info(`Hub ${hub.name}: ${relative} ignored, ${reason}`);
					return i > 0;
				}
				await this.api?.send(hub.hubId, activityId, code);
				hub.lastKey = { code, at: Date.now() };
			}
			return true;
		});
	}

	/** Presses per volume step (setting, 1 to 10). */
	private get volumeSteps(): number {
		return Math.round(boundedNumber(this.config.volumeSteps, 3, 1, 10));
	}

	/**
	 * Press volume up/down/mute for a write to the virtual `remote.volume`. Values that arrive while
	 * the buttons are being pressed (slider) belong to the same movement; only the newest one counts.
	 *
	 * @param hub - hub runtime
	 * @param value - written value
	 * @param relative - state id
	 */
	private async changeVolume(hub: HubRuntime, value: number, relative: string): Promise<void> {
		hub.volumeTarget = { value, followsMute: Date.now() - hub.muteAt < MUTE_FOLLOW_MS };
		if (hub.volumeTimer) {
			this.clearTimeout(hub.volumeTimer);
			hub.volumeTimer = null;
		}
		if (hub.volumeBusy) {
			return;
		}
		hub.volumeBusy = true;
		let complete = false;
		try {
			while (hub.volumeTarget !== null) {
				const target: { value: number; followsMute: boolean } = hub.volumeTarget;
				const plan = planVolume(hub.volume, target.value, target.followsMute, this.volumeSteps);
				hub.volumeTarget = null;
				if (plan.code !== null) {
					if (!(await this.press(hub, plan.code, plan.presses, relative))) {
						return;
					}
					hub.volume = hub.volumeReset ? { muted: false, net: 0 } : plan.next;
				}
			}
			complete = true;
		} finally {
			hub.volumeTarget = null;
			hub.volumeBusy = false;
			if (complete && !this.stopping.signal.aborted) {
				hub.volumeTimer = this.setTimeout(
					() => this.detach(this.settleVolume(hub, relative)),
					VOLUME_SETTLE_MS,
				);
			} else {
				await this.settleVolume(hub, relative);
			}
		}
		if (hub.volume.muted) {
			await this.confirm(hub, relative, 0);
		}
	}

	/**
	 * End a volume movement: the value returns to its rest value.
	 *
	 * @param hub - hub runtime
	 * @param relative - state id of the volume
	 */
	private async settleVolume(hub: HubRuntime, relative: string): Promise<void> {
		hub.volumeTimer = null;
		hub.volume = { muted: hub.volume.muted, net: hub.volume.muted ? null : 0 };
		await this.confirm(hub, relative, hub.volume.muted ? 0 : VOLUME_REST);
	}

	/**
	 * Start or stop an activity. The server accepts this at once, but the hub reports the change
	 * only when it is finished. Until then `pending` remembers it.
	 *
	 * @param hub - hub runtime
	 * @param activityId - activity
	 * @param on - start or stop
	 */
	private async switchActivity(hub: HubRuntime, activityId: number, on: boolean): Promise<void> {
		const previous = hub.pending;
		const running = hub.runningActivityId === activityId;
		this.endPending(hub);
		if (!on || !running || previous) {
			const earlier = [...(previous?.earlier ?? []), previous?.activityId, hub.runningActivityId];
			if (hub.replaced && hub.replaced.until > Date.now()) {
				earlier.push(hub.replaced.activityId);
			}
			this.setPending(hub, {
				activityId,
				on,
				earlier: earlier.filter(id => id != null && id !== activityId) as number[],
				opposite: running !== on,
			});
		}
		const pending = hub.pending;
		try {
			await (on ? this.api?.startActivity(hub.hubId, activityId) : this.api?.stopActivity(hub.hubId, activityId));
		} catch (error) {
			if (hub.pending === pending) {
				this.endPending(hub);
				if (on && pending && this.mayBeExecuted(error)) {
					// Remember it, so that it can still be switched off.
					this.setPending(hub, { ...pending, uncertain: true, byId: false });
				} else if (previous) {
					this.setPending(hub, previous);
				}
			}
			throw error;
		}
	}

	private setPending(hub: HubRuntime, change: Omit<PendingActivity, "timer" | "at">): void {
		if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
			return;
		}
		const timer = this.setTimeout(() => {
			hub.pending = null;
			this.detach(this.refreshStatus(hub));
		}, ACTIVITY_TIMEOUT_MS);
		hub.pending = { ...change, timer, at: Date.now() };
	}

	private endPending(hub: HubRuntime): void {
		if (hub.pending) {
			this.clearTimeout(hub.pending.timer);
			hub.pending = null;
		}
	}

	/**
	 * End the pending change if the running activity confirms it.
	 *
	 * @param hub - hub runtime
	 */
	private checkPending(hub: HubRuntime): void {
		const pending = hub.pending;
		if (!pending) {
			return;
		}
		if ((hub.runningActivityId === pending.activityId) !== pending.on) {
			pending.opposite = true;
		} else if (pending.opposite && !pending.stopNext?.includes(hub.runningActivityId ?? 0)) {
			this.endPending(hub);
		}
	}

	/**
	 * The activities that "off" has to stop: the one being started or the running one. If it is
	 * unknown whether the hub executes the start, both.
	 *
	 * @param hub - hub runtime
	 */
	private activeActivities(hub: HubRuntime): number[] {
		const { pending, runningActivityId } = hub;
		const ids = pending?.on && !pending.uncertain ? [pending.activityId] : [pending?.activityId, runningActivityId];
		return [...new Set(ids.filter(id => id != null))];
	}

	/**
	 * Stop the activity that is running or being started.
	 *
	 * @param hub - hub runtime
	 * @returns whether anything was sent
	 */
	private async stopRunning(hub: HubRuntime): Promise<boolean> {
		const activityIds = this.activeActivities(hub);
		if (!activityIds.length) {
			const reason = hub.activityKnown ? "no activity running" : "the running activity is not known yet";
			this.log.info(`Hub ${hub.name}: ${reason}, nothing to stop`);
			return false;
		}
		for (const activityId of activityIds) {
			await this.switchActivity(hub, activityId, false);
		}
		if (hub.pending) {
			hub.pending.stopNext = hub.pending.earlier.filter(id => !activityIds.includes(id));
		}
		return true;
	}

	/**
	 * After "everything off", also stop an activity that was running or starting before the stopped one,
	 * if the hub reports it as running: then the hub has not carried out the switch in between.
	 *
	 * @param hub - hub runtime
	 */
	private stopNextActivity(hub: HubRuntime): void {
		const activityId = hub.runningActivityId;
		const next = hub.pending?.stopNext;
		if (activityId == null || !next?.includes(activityId)) {
			return;
		}
		const rest = next.filter(id => id !== activityId);
		hub.pending!.stopNext = rest;
		const stop = async (): Promise<void> => {
			// Something else may have been started while this was waiting.
			if (hub.pending?.stopNext !== rest || hub.runningActivityId !== activityId) {
				return;
			}
			await this.switchActivity(hub, activityId, false);
			if (hub.pending) {
				hub.pending.stopNext = rest;
			}
			this.scheduleStatusCheck(hub);
		};
		this.enqueue(hub, stop).catch((error: unknown) => {
			if (!this.stopping.signal.aborted && this.isRegistered(hub)) {
				this.log.warn(`Hub ${hub.name}: activity ${activityId} not stopped: ${(error as Error).message}`);
				this.detach(this.checkServer(error));
			}
		});
	}

	/**
	 * Write a state with ack, after all earlier writes and only while the hub exists.
	 *
	 * @param hub - hub runtime
	 * @param relative - state id
	 * @param value - confirmed value
	 * @param write - number of the written value; the state is left alone if a newer value was written since
	 */
	private confirm(hub: HubRuntime, relative: string, value: ioBroker.StateValue, write?: number): Promise<void> {
		return this.writeStates(hub, async () => {
			if (write === undefined || this.lastWrite.get(relative) === write) {
				await this.setState(relative, value, true);
			}
		});
	}

	/**
	 * Reset `currentActivityId` to the running activity, if that is known.
	 *
	 * @param hub - hub runtime
	 * @param relative - state id
	 * @param write - number of the written value
	 */
	private async confirmRunning(hub: HubRuntime, relative: string, write: number): Promise<void> {
		if (hub.activityKnown) {
			await this.confirm(hub, relative, hub.runningActivityId ?? 0, write);
		}
	}

	private async restorePower(hub: HubRuntime, relative: string, deviceId: number, write: number): Promise<void> {
		const device = hub.devices.find(d => d.device_id === deviceId);
		await this.confirm(hub, relative, device?.power_state == null ? null : device.power_state === 1, write);
	}

	/**
	 * Confirm the activity state shortly after a control call, in case no event arrives.
	 *
	 * @param hub - hub runtime
	 */
	private scheduleStatusCheck(hub: HubRuntime): void {
		if (this.stopping.signal.aborted) {
			return;
		}
		this.setTimeout(() => this.detach(this.refreshStatus(hub)), STATUS_CHECK_MS + 100);
	}

	/**
	 * Whether the hub may have executed a command although it failed: nobody answered in time.
	 *
	 * @param error - error of the request
	 */
	private mayBeExecuted(error: unknown): boolean {
		return (
			error instanceof ApiError &&
			(error.unanswered || (error.status >= 500 && error.type !== "hub_not_connected"))
		);
	}

	private reportControlError(hub: HubRuntime, relative: string, error: unknown): void {
		if (error instanceof ApiError) {
			if (error.problem?.mode === "disconnected") {
				this.log.warn(`Hub ${hub.name}: ${relative} not sent, the hub is not connected to the server`);
				return;
			}
			switch (error.type) {
				case "send_refused":
				case "hub_busy":
					this.log.warn(
						`Hub ${hub.name}: ${relative} refused (${error.type}). Is the Sofabaton app connected? While it is, ioBroker can only read.`,
					);
					return;
				case "hub_not_connected":
				case "hub_disabled":
				case "network_error":
					this.log.warn(`Hub ${hub.name}: ${relative} not sent, hub or server unavailable (${error.type})`);
					return;
				case "hub_timeout":
				case "timeout":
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
			if (obj.callback && !this.stopping.signal.aborted) {
				this.sendTo(obj.from, obj.command, response as ioBroker.MessagePayload, obj.callback);
			}
		};
		const message = (obj.message ?? {}) as { serverUrl?: string; token?: string };
		try {
			switch (obj.command) {
				case "discover": {
					const servers = await discoverServers(this.adapterTimers, this.stopping.signal, 3000);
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
			this.stopping.abort();
			this.streamConnected = false;
			this.stream?.stop();
			if (this.serverTimer) {
				this.clearInterval(this.serverTimer);
			}
			if (this.pollTimer) {
				this.clearInterval(this.pollTimer);
			}
			if (this.reconcileTimer) {
				this.clearTimeout(this.reconcileTimer);
			}
			const writes: Promise<unknown>[] = [this.setState("info.connection", false, true)];
			for (const hub of this.hubs.values()) {
				if (hub.reloadTimer) {
					this.clearTimeout(hub.reloadTimer);
				}
				if (hub.powerTimer) {
					this.clearTimeout(hub.powerTimer);
				}
				if (hub.volumeTimer) {
					this.clearTimeout(hub.volumeTimer);
				}
				this.endPending(hub);
				writes.push(this.setOffline(hub));
			}
			Promise.allSettled(writes)
				.then(() => {
					// Requests that are still running find no hub any more and write nothing.
					this.hubs.clear();
					callback();
				})
				.catch(() => callback());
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
