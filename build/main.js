"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var utils = __toESM(require("@iobroker/adapter-core"));
var import_api = require("./lib/api");
var import_discovery = require("./lib/discovery");
var import_events = require("./lib/events");
var import_naming = require("./lib/naming");
var import_settings = require("./lib/settings");
var import_volume = require("./lib/volume");
var import_tree = require("./lib/tree");
class CommandDropped extends Error {
}
const API_GENERATION = "1";
const RETRY_MIN_MS = 3e4;
const RETRY_MAX_MS = 36e5;
const ACTIVITY_TIMEOUT_MS = 6e4;
const STATUS_CHECK_MS = 4e3;
const SERVER_CHECK_MS = 6e4;
const POWER_RETRY_MS = 1e4;
const POWER_RETRIES = 3;
const BUTTON_KINDS = ["startActivity", "allOff", "send", "key", "mute", "findRemote", "refresh"];
const ACTIVITY_KINDS = ["activity", "startActivity", "currentActivityId", "allOff"];
const COMMAND_MAX_WAIT_MS = 3e4;
const OFFLINE_STATES = [
  ["connected", false],
  ["unreachable", true],
  ["mode", "disconnected"],
  ["controllable", false],
  ["appConnected", false],
  ["catalogReady", false]
];
class Sofabaton extends utils.Adapter {
  api = null;
  stream = null;
  hubs = /* @__PURE__ */ new Map();
  /** relative state id -> action */
  actions = /* @__PURE__ */ new Map();
  adapterTimers = {
    schedule: (callback, ms) => this.setTimeout(callback, ms),
    cancel: (handle) => this.clearTimeout(handle)
  };
  serverTimer = null;
  pollTimer = null;
  reconcileTimer = null;
  reconcileDue = 0;
  failedReconciles = 0;
  reconciling = null;
  reconcileAgain = false;
  /** relative state id -> number of the newest value written by a user or script */
  lastWrite = /* @__PURE__ */ new Map();
  writeCount = 0;
  /** relative state id -> number of written values whose command has not been handled yet */
  waiting = /* @__PURE__ */ new Map();
  instanceId = "";
  lastPressSeq = -1;
  streamConnected = false;
  reportedUnreachable = false;
  checkingServer = false;
  stopping = new AbortController();
  /** Obsolete objects already reported as kept because of custom settings */
  reportedKept = /* @__PURE__ */ new Set();
  constructor(options = {}) {
    super({ ...options, name: "sofabaton" });
    this.on("ready", this.onReady.bind(this));
    this.on("stateChange", this.onStateChange.bind(this));
    this.on("message", this.onMessage.bind(this));
    this.on("unload", this.onUnload.bind(this));
  }
  async onReady() {
    await this.setState("info.connection", false, true);
    await this.markHubsUnreachable();
    let baseUrl = "";
    try {
      baseUrl = (0, import_api.normalizeBaseUrl)(this.config.serverUrl || "");
    } catch (error) {
      this.log.warn(`Server URL: ${error.message}`);
    }
    if (!baseUrl) {
      this.log.warn("No valid Sofabaton X Server URL configured. Please open the instance settings.");
      return;
    }
    this.api = new import_api.SofabatonApi({ baseUrl, token: this.config.token });
    this.log.info(`Using Sofabaton X Server at ${baseUrl}`);
    await this.subscribeStatesAsync("*");
    if (this.stopping.signal.aborted) {
      return;
    }
    const reconnect = (0, import_settings.boundedNumber)(this.config.reconnectInterval, 5, 1, 300) * 1e3;
    this.stream = new import_events.EventStream(
      (0, import_api.eventsUrl)(baseUrl),
      this.api.headers,
      {
        onOpen: () => this.onStreamOpen(),
        onClose: (reason) => this.onStreamClose(reason),
        onMessage: (message) => this.onStreamMessage(message),
        onError: (message) => this.log.debug(`Event stream: ${message}`)
      },
      this.adapterTimers,
      reconnect,
      3e5
    );
    this.stream.start();
    this.serverTimer = this.setInterval(() => this.detach(this.probeServer()), SERVER_CHECK_MS);
    const poll = (0, import_settings.powerPollSeconds)(this.config.powerPollInterval);
    if (poll > 0) {
      this.pollTimer = this.setInterval(() => this.pollAllPower(), poll * 1e3);
    }
  }
  /**
   * Run a promise in the background and log a failure instead of leaving it unhandled.
   *
   * @param task - the running promise
   */
  detach(task) {
    task.catch((error) => this.log.debug(`Background task failed: ${error.message}`));
  }
  // ---------------------------------------------------------------- stream
  onStreamOpen() {
    this.streamConnected = true;
    this.reportedUnreachable = false;
    this.log.info("Connected to the Sofabaton X Server event stream");
    this.detach(this.setState("info.connection", true, true));
    this.scheduleReconcile(0);
  }
  onStreamClose(reason) {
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
  isRegistered(hub) {
    return this.hubs.get(hub.hubId) === hub;
  }
  /**
   * Write states of a hub after all earlier writes, so the last event wins. Nothing is written
   * before the objects exist or after the hub was removed.
   *
   * @param hub - hub runtime
   * @param write - writes the states; reads the values from `hub` when it runs
   */
  writeStates(hub, write) {
    const task = hub.writes.then(async () => {
      if (hub.objectsReady && this.isRegistered(hub)) {
        await write();
      }
    });
    hub.writes = task.catch(() => void 0);
    return task;
  }
  /**
   * The hub cannot be reached, so none of its states may claim a connection.
   *
   * @param hub - hub runtime
   */
  setOffline(hub) {
    hub.mode = "disconnected";
    hub.ready = false;
    return this.writeStates(hub, async () => {
      for (const [id, value] of OFFLINE_STATES) {
        await this.setStateChangedAsync(`${hub.key}.info.${id}`, value, true);
      }
    });
  }
  /** Nothing is known about the hubs before the server answers, so no state of the last run may claim a connection. */
  async markHubsUnreachable() {
    var _a;
    for (const id of Object.keys(await this.getAdapterObjectsAsync())) {
      const relative = id.substring(this.namespace.length + 1);
      const name = (_a = /^[^.]+\.info\.([^.]+)$/.exec(relative)) == null ? void 0 : _a[1];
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
  async checkServer(error) {
    if (error instanceof import_api.ApiError && error.unanswered) {
      await this.probeServer();
    }
  }
  /** Ask the server for its version and reconnect the event stream if it does not answer. */
  async probeServer() {
    var _a;
    if (!this.api || !this.streamConnected || this.checkingServer) {
      return;
    }
    this.checkingServer = true;
    try {
      await this.api.getServer();
    } catch (probeError) {
      if (this.streamConnected && probeError instanceof import_api.ApiError && probeError.unanswered) {
        (_a = this.stream) == null ? void 0 : _a.restart("server does not answer");
      }
    } finally {
      this.checkingServer = false;
    }
  }
  onStreamMessage(message) {
    switch (message.type) {
      case "hello":
        if (message.api_version !== API_GENERATION) {
          this.log.warn(
            `Sofabaton X Server ${message.server_version} uses API ${message.api_version}; this adapter was written for API ${API_GENERATION}`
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
  onHubEvent(message) {
    var _a;
    const hub = this.hubs.get(message.hub_id);
    if (!hub) {
      this.scheduleReconcile(1e3);
      return;
    }
    const { seq, kind } = message.event;
    const payload = (_a = message.event.payload) != null ? _a : {};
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
        hub.refreshAgain = true;
        this.detach(this.applyRunning(hub, Number.isFinite(id) ? id : null, name));
        this.schedulePowerRefresh(hub, 1e4);
        return;
      }
      case "activity_list_updated":
      case "snapshot_changed":
        this.scheduleHubReload(hub, 2e3);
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
  onJobEvent({ hub_id: hubId, job }) {
    var _a, _b;
    const hub = this.hubs.get(hubId);
    if (!hub || !job.kind.startsWith("refresh") || !["done", "failed", "cancelled"].includes(job.status)) {
      return;
    }
    if (job.status !== "done") {
      this.log.warn(
        `Hub ${hub.name}: the server could not read all data from the hub (${(_b = (_a = job.error) == null ? void 0 : _a.title) != null ? _b : job.status})`
      );
    }
    this.scheduleHubReload(hub, 500);
  }
  onServerEvent(hubId, kind) {
    if (!kind.startsWith("hub_")) {
      return;
    }
    const hub = this.hubs.get(hubId);
    if ((kind === "hub_disabled" || kind === "hub_removed") && hub) {
      hub.refreshAgain = true;
      this.detach(this.applyStatus(hub, { hub_id: hubId, enabled: false, status: null }));
    }
    if (["hub_added", "hub_removed", "hub_enabled", "hub_disabled", "hub_rekeyed", "hub_host_changed"].includes(
      kind
    )) {
      this.scheduleReconcile(1e3);
    }
  }
  async onPress(message) {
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
      var _a, _b, _c, _d;
      await this.setState(`${p}.label`, (_a = message.label) != null ? _a : "", true);
      await this.setState(`${p}.slot`, (_b = message.slot) != null ? _b : null, true);
      await this.setState(`${p}.pressType`, message.press_type, true);
      await this.setState(`${p}.deviceKey`, (_c = message.device_key) != null ? _c : "", true);
      await this.setState(`${p}.deviceId`, message.device_id, true);
      await this.setState(`${p}.commandId`, (_d = message.command_id) != null ? _d : null, true);
      await this.setState(`${p}.time`, Number.isFinite(time) ? time : Date.now(), true);
      await this.setState(`${p}.json`, JSON.stringify(message), true);
    });
  }
  // ------------------------------------------------------------- reconcile
  scheduleReconcile(delayMs) {
    const due = Date.now() + delayMs;
    if (this.reconcileTimer) {
      if (this.reconcileDue <= due) {
        return;
      }
      this.clearTimeout(this.reconcileTimer);
    }
    this.reconcileDue = due;
    this.reconcileTimer = this.setTimeout(() => {
      this.reconcileTimer = null;
      this.detach(this.reconcileAll());
    }, delayMs);
  }
  async reconcileAll() {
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
          this.log.warn(`Synchronisation with the server failed: ${error.message}`);
          if (this.streamConnected) {
            this.scheduleReconcile((0, import_events.backoffDelay)(this.failedReconciles++, RETRY_MIN_MS, RETRY_MAX_MS));
          }
        }
      } while (this.reconcileAgain && this.streamConnected);
    })().finally(() => {
      this.reconciling = null;
    });
    return this.reconciling;
  }
  async reconcileOnce() {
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
        `Server API generation ${server.api_version} is not ${API_GENERATION}; some functions may fail`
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
        "No hub is registered in the Sofabaton X Server. Add your hub in the server's control panel."
      );
    }
    const registered = new Set(views.map((v) => v.hub_id));
    await this.removeUnregisteredHubs(registered);
    await Promise.all(views.map((view) => this.loadHub(this.runtimeFor(view))));
  }
  runtimeFor(view) {
    var _a, _b, _c, _d;
    const name = ((_a = view.config) == null ? void 0 : _a.name) || view.hub_name || view.hub_id;
    let hub = this.hubs.get(view.hub_id);
    if (!hub) {
      hub = {
        hubId: view.hub_id,
        key: (0, import_naming.hubSegment)(view.hub_id),
        name,
        ownName: false,
        enabled: view.enabled,
        mode: (_c = (_b = view.status) == null ? void 0 : _b.mode) != null ? _c : "disconnected",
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
        activityStates: /* @__PURE__ */ new Map(),
        powerStates: /* @__PURE__ */ new Map(),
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
        powerDue: 0
      };
      this.hubs.set(view.hub_id, hub);
    }
    hub.name = name;
    hub.ownName = !!((_d = view.config) == null ? void 0 : _d.name);
    hub.enabled = view.enabled;
    return hub;
  }
  /**
   * Remove the object trees of hubs that are no longer registered in the server.
   *
   * @param registered - hub ids registered in the server
   */
  async removeUnregisteredHubs(registered) {
    var _a;
    for (const hub of [...this.hubs.values()]) {
      if (!registered.has(hub.hubId)) {
        await this.dropHub(hub);
      }
    }
    const objects = await this.getAdapterObjectsAsync();
    const ids = Object.keys(objects).map((id) => id.substring(this.namespace.length + 1));
    for (const root of ids) {
      const obj = objects[`${this.namespace}.${root}`];
      const hubId = obj.type === "device" ? (_a = obj.native) == null ? void 0 : _a.hubId : void 0;
      if (!hubId || registered.has(hubId)) {
        continue;
      }
      let kept = ids.filter((id) => id === root || id.startsWith(`${root}.`));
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
  async dropHub(hub) {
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
  scheduleHubReload(hub, delayMs) {
    const due = Date.now() + delayMs;
    if (hub.reloadTimer) {
      if (hub.reloadDue <= due) {
        return;
      }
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
  retryHubLoad(hub) {
    if (this.streamConnected && this.isRegistered(hub)) {
      this.scheduleHubReload(hub, (0, import_events.backoffDelay)(hub.failedLoads++, RETRY_MIN_MS, RETRY_MAX_MS));
    }
  }
  async loadHub(hub) {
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
          this.log.warn(`Hub ${hub.name}: loading failed: ${error.message}`);
          this.retryHubLoad(hub);
        }
      } while (hub.reloadAgain && this.isRegistered(hub));
    })().finally(() => {
      hub.loading = null;
    });
    return hub.loading;
  }
  async loadHubOnce(hub) {
    var _a, _b;
    const api = this.api;
    if (!api) {
      return;
    }
    if (!hub.objectsReady) {
      await this.applyObjects(hub, (0, import_tree.buildHubBase)(hub.hubId, hub.name), null);
    }
    if (!await this.refreshStatus(hub)) {
      throw new Error("the status could not be read");
    }
    if (!this.isRegistered(hub)) {
      return;
    }
    if (!hub.ready) {
      await this.applyObjects(hub, (0, import_tree.buildHubBase)(hub.hubId, hub.name), null);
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
    const commands = /* @__PURE__ */ new Map();
    const macros = /* @__PURE__ */ new Map();
    const favorites = /* @__PURE__ */ new Map();
    if ((info == null ? void 0 : info.name) && !hub.ownName) {
      hub.name = info.name;
    }
    for (const device of devices != null ? devices : []) {
      commands.set(
        device.device_id,
        await this.tryRead(
          hub,
          () => api.listCommands(hub.hubId, device.device_id),
          `commands of ${device.name}`
        )
      );
    }
    for (const activity of activities != null ? activities : []) {
      macros.set(
        activity.activity_id,
        await this.tryRead(
          hub,
          () => api.listMacros(hub.hubId, activity.activity_id),
          `macros of ${activity.name}`
        )
      );
      const list = await this.tryRead(
        hub,
        () => api.listFavorites(hub.hubId, activity.activity_id),
        `favorites of ${activity.name}`
      );
      const readable = !list || list.length > 0 || !this.hasFavorites(hub, activity.activity_id, objects) || await this.tryRead(
        hub,
        () => api.listButtons(hub.hubId, activity.activity_id),
        `buttons of ${activity.name}`
      );
      favorites.set(activity.activity_id, readable ? list : null);
    }
    if (!this.isRegistered(hub)) {
      return;
    }
    const existing = Object.keys(objects).map((id) => id.substring(this.namespace.length + 1));
    const tree = (0, import_tree.buildHubTree)(
      { hubId: hub.hubId, hubName: hub.name, activities, devices, commands, macros, favorites },
      existing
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
        var _a2, _b2;
        await this.setStateChangedAsync(`${hub.key}.info.model`, (_a2 = info.model) != null ? _a2 : "", true);
        await this.setStateChangedAsync(`${hub.key}.info.name`, (_b2 = info.name) != null ? _b2 : hub.name, true);
      });
    }
    await this.updateCurrentActivityStates(hub);
    if (devices && !hub.powerVersion) {
      hub.devices = devices;
      await this.applyPower(hub, devices);
    }
    this.schedulePowerRefresh(hub, 1e3);
    const statusRead = await this.refreshStatus(hub);
    const lists = [info, activities, devices, ...commands.values(), ...macros.values(), ...favorites.values()];
    const missing = lists.filter((list) => !list).length;
    if (statusRead && !missing) {
      hub.failedLoads = 0;
    } else {
      if (missing && !hub.failedLoads) {
        this.log.warn(`Hub ${hub.name}: ${missing} list(s) could not be read; trying again later`);
      }
      this.retryHubLoad(hub);
    }
    this.log.debug(
      `Hub ${hub.name}: ${(_a = activities == null ? void 0 : activities.length) != null ? _a : "?"} activities, ${(_b = devices == null ? void 0 : devices.length) != null ? _b : "?"} devices loaded`
    );
  }
  /**
   * Whether there are objects for favorites of an activity.
   *
   * @param hub - hub runtime
   * @param activityId - activity
   * @param objects - existing objects by full id
   */
  hasFavorites(hub, activityId, objects) {
    const parent = `${this.namespace}.${hub.key}.activities.`;
    const channels = Object.keys(objects).filter(
      (id) => {
        var _a;
        return id.startsWith(parent) && !id.includes(".", parent.length) && ((_a = objects[id].native) == null ? void 0 : _a.activityId) === activityId;
      }
    );
    return channels.some((channel) => Object.keys(objects).some((id) => id.startsWith(`${channel}.favorites.`)));
  }
  /**
   * Read a list of a hub.
   *
   * @param hub - hub runtime
   * @param read - sends the request
   * @param what - description for the log
   * @returns null if it could not be read, or if the hub was removed or the adapter stopped meanwhile
   */
  async tryRead(hub, read, what) {
    if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
      return null;
    }
    try {
      return await read();
    } catch (error) {
      this.log.debug(`Could not read ${what}: ${error.message}`);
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
  async applyObjects(hub, specs, tree) {
    const prefix = `${this.namespace}.${hub.key}`;
    const all = await this.getAdapterObjectsAsync();
    const existing = {};
    for (const [id, obj] of Object.entries(all)) {
      if (id === prefix || id.startsWith(`${prefix}.`)) {
        existing[id] = obj;
      }
    }
    for (const spec of specs) {
      const current = existing[`${this.namespace}.${spec.id}`];
      if (!current) {
        await this.setObjectAsync(spec.id, JSON.parse(JSON.stringify(spec.obj)));
      } else {
        const update = (0, import_tree.objectUpdate)(current, spec.obj);
        if (update.common || update.native) {
          await this.extendObjectAsync(spec.id, update);
        }
      }
    }
    hub.objectsReady = true;
    const known = [...this.actions].filter(([, action]) => action.hubId === hub.hubId).map(([id]) => id);
    const gone = tree ? (0, import_tree.obsoleteIds)(known, { hubKey: hub.key, objects: specs, ...tree }) : [];
    gone.forEach((id) => this.actions.delete(id));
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
    if (!hub.volumeBusy && !hub.volumeTimer) {
      await this.setStateChangedAsync(`${hub.key}.remote.volume`, hub.volume.muted ? 0 : import_tree.VOLUME_REST, true);
    }
    if (tree) {
      const relative = Object.keys(existing).map((id) => id.substring(this.namespace.length + 1));
      const obsolete = (0, import_tree.obsoleteIds)(relative, { hubKey: hub.key, objects: specs, ...tree });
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
  async removeObsolete(obsolete, objects) {
    const { remove, keep, custom } = (0, import_tree.splitObsolete)(obsolete, (id) => objects[`${this.namespace}.${id}`]);
    for (const id of remove) {
      this.log.debug(`Removing obsolete object ${id}`);
      await this.delObjectAsync(id);
    }
    for (const id of custom) {
      if (!this.reportedKept.has(id)) {
        this.reportedKept.add(id);
        this.log.warn(
          `${id} no longer exists in the hub, but is kept because it has custom settings (for example logging). Delete the object yourself if you no longer need it.`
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
  refreshStatus(hub) {
    if (hub.refreshing) {
      hub.refreshAgain = true;
      return hub.refreshing;
    }
    hub.refreshing = this.readStatus(hub).finally(() => {
      hub.refreshing = null;
    });
    return hub.refreshing;
  }
  async readStatus(hub) {
    try {
      while (this.api && this.isRegistered(hub)) {
        hub.refreshAgain = false;
        let view;
        try {
          view = await this.api.getStatus(hub.hubId);
        } catch (error) {
          if (hub.refreshAgain) {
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
      if (hub.ready && !hub.catalogLoaded && !hub.loading) {
        this.scheduleHubReload(hub, 500);
      }
      return true;
    } catch (error) {
      this.log.debug(`Status of ${hub.name} not readable: ${error.message}`);
      this.detach(this.checkServer(error));
      if (!hub.loading) {
        this.retryHubLoad(hub);
      }
      return false;
    }
  }
  async applyStatus(hub, view) {
    var _a, _b;
    if (!this.isRegistered(hub)) {
      return;
    }
    const status = view.status;
    const connected = view.enabled && !!(status == null ? void 0 : status.hub_connected) && this.streamConnected;
    const mode = connected ? status.mode : "disconnected";
    if (hub.mode === "observe" && mode === "control") {
      this.schedulePowerRefresh(hub, 1e3);
      if (hub.failedLoads) {
        this.scheduleHubReload(hub, 500);
      }
    }
    hub.enabled = view.enabled;
    hub.mode = mode;
    hub.ready = connected && !!(status == null ? void 0 : status.catalog_ready);
    if (!hub.ready) {
      hub.catalogLoaded = false;
    }
    if (mode === "observe" && !hub.reportedObserve) {
      hub.reportedObserve = true;
      this.log.info(
        `Hub ${hub.name}: the Sofabaton app is connected through the server, so ioBroker can only read. Close the app to control the hub again.`
      );
    } else if (mode === "control") {
      hub.reportedObserve = false;
    }
    const running = status == null ? void 0 : status.running_activity;
    if (connected && (running || hub.ready)) {
      hub.activityKnown = true;
      this.setRunning(hub, (_a = running == null ? void 0 : running.activity_id) != null ? _a : null);
      hub.runningName = (_b = running == null ? void 0 : running.name) != null ? _b : null;
      if (!running && hub.pending && !hub.pending.on && Date.now() - hub.pending.at >= STATUS_CHECK_MS) {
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
      await this.setStateChangedAsync(`${k}.info.controllable`, connected && !!(status == null ? void 0 : status.controllable), true);
      await this.setStateChangedAsync(`${k}.info.appConnected`, connected && !!(status == null ? void 0 : status.app_connected), true);
      await this.setStateChangedAsync(`${k}.info.catalogReady`, hub.ready, true);
      const firmware = [status == null ? void 0 : status.hub_version, status == null ? void 0 : status.firmware_version].filter((v) => v != null && v !== "");
      if (firmware.length) {
        await this.setStateChangedAsync(`${k}.info.firmware`, firmware.join(" "), true);
      }
    });
    await this.updateCurrentActivityStates(hub);
  }
  setRunning(hub, activityId) {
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
  resetVolume(hub) {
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
          await this.setStateChangedAsync(`${hub.key}.remote.volume`, import_tree.VOLUME_REST, true);
        })
      );
    }
  }
  async applyRunning(hub, activityId, name) {
    hub.activityKnown = true;
    this.setRunning(hub, activityId);
    hub.runningName = name;
    const pending = hub.pending;
    if (pending && activityId && ![pending.activityId, ...pending.earlier].includes(activityId)) {
      if (pending.on) {
        hub.replaced = { activityId: pending.activityId, until: Date.now() + ACTIVITY_TIMEOUT_MS };
      }
      this.endPending(hub);
    }
    if ((pending == null ? void 0 : pending.stopNext) && activityId == null) {
      this.endPending(hub);
    }
    this.checkPending(hub);
    this.stopNextActivity(hub);
    await this.updateCurrentActivityStates(hub);
  }
  updateCurrentActivityStates(hub) {
    return this.writeStates(hub, async () => {
      var _a, _b, _c;
      if (!hub.activityKnown) {
        return;
      }
      const id = hub.runningActivityId;
      const name = (_c = (_b = hub.runningName) != null ? _b : (_a = hub.activities.find((a) => a.activity_id === id)) == null ? void 0 : _a.name) != null ? _c : String(id);
      await this.setStateChangedAsync(`${hub.key}.currentActivity`, id == null ? "" : name, true);
      const pending = hub.pending;
      const idState = `${hub.key}.currentActivityId`;
      const keepId = pending && (pending.on ? pending.byId : pending.activityId === id);
      if (!keepId && !this.waiting.has(idState)) {
        await this.setStateChangedAsync(idState, id != null ? id : 0, true);
      }
      for (const [activityId, stateId] of [...hub.activityStates]) {
        if (activityId === (pending == null ? void 0 : pending.activityId) || this.waiting.has(stateId)) {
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
  async updateActivityList(hub) {
    const states = { 0: "Off" };
    for (const activity of hub.activities) {
      states[activity.activity_id] = activity.name;
    }
    const id = `${hub.key}.currentActivityId`;
    const obj = await this.getObjectAsync(id);
    if ((obj == null ? void 0 : obj.type) === "state" && JSON.stringify(obj.common.states) !== JSON.stringify(states)) {
      obj.common.states = states;
      await this.setObjectAsync(id, obj);
    }
  }
  applyPower(hub, devices) {
    return this.writeStates(hub, async () => {
      for (const device of devices) {
        const stateId = hub.powerStates.get(device.device_id);
        if (stateId && device.power_state != null && !this.waiting.has(stateId)) {
          await this.setStateChangedAsync(stateId, device.power_state === 1, true);
        }
      }
    });
  }
  schedulePowerRefresh(hub, delayMs) {
    if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
      return;
    }
    const due = Date.now() + delayMs;
    if (hub.powerTimer) {
      if (hub.powerDue >= due) {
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
  pollAllPower() {
    for (const hub of this.hubs.values()) {
      if (!hub.powerTimer) {
        this.detach(this.refreshPower(hub));
      }
    }
  }
  async refreshPower(hub) {
    const api = this.api;
    if (!api || !hub.enabled || hub.mode === "disconnected" || !hub.powerStates.size) {
      return;
    }
    try {
      const fromHub = hub.mode === "control";
      if (!fromHub && hub.powerSwitched) {
        return;
      }
      const version = hub.powerVersion;
      const devices = await api.listDevices(hub.hubId, fromHub);
      if (hub.powerVersion !== version) {
        this.schedulePowerRefresh(hub, 5e3);
        return;
      }
      hub.powerVersion++;
      hub.powerSwitched = false;
      hub.failedPowerReads = 0;
      hub.devices = devices;
      await this.applyPower(hub, devices);
    } catch (error) {
      this.log.debug(`Power states of ${hub.name} not readable: ${error.message}`);
      if (hub.failedPowerReads++ < POWER_RETRIES) {
        this.schedulePowerRefresh(hub, POWER_RETRY_MS);
      }
      this.detach(this.checkServer(error));
    }
  }
  // --------------------------------------------------------------- control
  async onStateChange(id, state) {
    var _a, _b;
    if (!state || state.ack) {
      return;
    }
    const relative = id.substring(this.namespace.length + 1);
    const action = this.actions.get(relative);
    const api = this.api;
    const hub = action && this.hubs.get(action.hubId);
    if (!api || !hub) {
      this.log.warn(
        `${relative} ignored: the state is read-only, no longer exists in the hub, or the hub has not been loaded yet`
      );
      return;
    }
    const on = (0, import_settings.writtenBoolean)(state.val);
    if (!on && BUTTON_KINDS.includes(action.kind)) {
      return;
    }
    const write = ++this.writeCount;
    this.lastWrite.set(relative, write);
    this.waiting.set(relative, ((_a = this.waiting.get(relative)) != null ? _a : 0) + 1);
    try {
      switch (action.kind) {
        case "key": {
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
          if (await this.press(hub, import_tree.KEY.MUTE, 1, relative)) {
            this.resetVolume(hub);
            await this.confirm(hub, relative, true, write);
          }
          return;
        case "volume":
          await this.changeVolume(hub, (0, import_settings.writtenNumber)(state.val), relative);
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
          this.schedulePowerRefresh(hub, 1e4);
        }
      }
      if (ACTIVITY_KINDS.includes(action.kind) && this.mayBeExecuted(error)) {
        this.scheduleStatusCheck(hub);
      }
    } finally {
      const left = ((_b = this.waiting.get(relative)) != null ? _b : 1) - 1;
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
  enqueue(hub, run) {
    const written = Date.now();
    const task = hub.commands.then(() => {
      if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
        throw new CommandDropped("the hub was removed or the adapter stops");
      }
      if (hub.unansweredAt > written) {
        throw new CommandDropped("the server did not answer the command before");
      }
      if (Date.now() - written > COMMAND_MAX_WAIT_MS) {
        throw new CommandDropped("the commands before took too long");
      }
      return run();
    });
    hub.commands = task.catch((error) => {
      if (error instanceof import_api.ApiError && error.unanswered) {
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
  async execute(api, hub, action, relative, value, write) {
    const on = (0, import_settings.writtenBoolean)(value);
    switch (action.kind) {
      case "activity":
        if (on) {
          await this.switchActivity(hub, action.activityId, true);
        } else if (this.activeActivities(hub).includes(action.activityId)) {
          await this.switchActivity(hub, action.activityId, false);
        } else if (hub.runningActivityId === action.activityId) {
          this.log.info(
            `Hub ${hub.name}: ${relative} not sent, the hub is already starting another activity`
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
        const target = (0, import_settings.writtenNumber)(value);
        if (target === 0) {
          if (!await this.stopRunning(hub) && !hub.activityKnown) {
            return;
          }
        } else if (hub.activities.some((a) => a.activity_id === target)) {
          await this.switchActivity(hub, target, true);
          if (hub.pending) {
            hub.pending.byId = true;
          }
        } else {
          this.log.warn(
            hub.activitiesLoaded ? `Hub ${hub.name}: there is no activity with the ID ${String(value)}` : `Hub ${hub.name}: ${relative} not sent, the activities have not been loaded yet`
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
            `Hub ${hub.name}: device ${action.deviceId} has no power behaviour configured in the Sofabaton app; use its power command instead`
          );
          await this.restorePower(hub, relative, action.deviceId, write);
          return;
        }
        hub.powerVersion++;
        hub.powerSwitched = true;
        await api.send(hub.hubId, action.deviceId, on ? import_api.POWER_ON_KEY : import_api.POWER_OFF_KEY);
        hub.powerVersion++;
        hub.devices.filter((device) => device.device_id === action.deviceId).forEach((device) => device.power_state = on ? 1 : 0);
        await this.confirm(hub, relative, on, write);
        this.schedulePowerRefresh(hub, 5e3);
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
  async refreshHub(hub, relative) {
    try {
      await this.enqueue(hub, async () => {
        var _a;
        return (_a = this.api) == null ? void 0 : _a.refreshSnapshot(hub.hubId);
      });
      this.log.info(`Hub ${hub.name}: the server reads all data from the hub, this can take some minutes`);
      await this.confirm(hub, relative, true);
      return;
    } catch (error) {
      if (!(error instanceof import_api.ApiError)) {
        throw error;
      }
      if (error.status === 401 || error.status === 403) {
        const reason = error.type === "auth_required" ? "the server needs an access token to read the hub again. Enter one in the instance settings" : `the server does not accept the access token for reading the hub again (${error.type}). Check it in the instance settings`;
        this.log.warn(
          `Hub ${hub.name}: ${reason} or use "Refresh all" in the control panel. Only the data stored in the server is loaded now.`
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
  press(hub, code, presses, relative) {
    return this.enqueue(hub, async () => {
      var _a;
      hub.volumeReset = false;
      for (let i = 0; i < presses; i++) {
        if (this.stopping.signal.aborted) {
          return false;
        }
        const pause = hub.lastKey.code === code ? hub.lastKey.at + import_volume.KEY_REPEAT_MS - Date.now() : 0;
        if (pause > 0) {
          await this.delay(Math.min(pause, import_volume.KEY_REPEAT_MS));
        }
        const activityId = hub.runningActivityId;
        const pending = hub.pending;
        const isStopping = (pending == null ? void 0 : pending.activityId) === activityId && !(pending == null ? void 0 : pending.on);
        const isReplaced = !!(pending == null ? void 0 : pending.on) && !pending.uncertain && pending.activityId !== activityId;
        if (activityId == null || isStopping || isReplaced || !this.isRegistered(hub)) {
          let reason = hub.activityKnown ? "no activity running" : "the running activity is not known yet";
          if (isReplaced) {
            reason = "the hub is still starting an activity";
          }
          this.log.info(`Hub ${hub.name}: ${relative} ignored, ${reason}`);
          return i > 0;
        }
        await ((_a = this.api) == null ? void 0 : _a.send(hub.hubId, activityId, code));
        hub.lastKey = { code, at: Date.now() };
      }
      return true;
    });
  }
  /** Presses per volume step (setting, 1 to 10). */
  get volumeSteps() {
    return Math.round((0, import_settings.boundedNumber)(this.config.volumeSteps, 3, 1, 10));
  }
  /**
   * Press volume up/down/mute for a write to the virtual `remote.volume`. Values that arrive while
   * the buttons are being pressed (slider) belong to the same movement; only the newest one counts.
   *
   * @param hub - hub runtime
   * @param value - written value
   * @param relative - state id
   */
  async changeVolume(hub, value, relative) {
    hub.volumeTarget = { value, followsMute: Date.now() - hub.muteAt < import_volume.MUTE_FOLLOW_MS };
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
        const target = hub.volumeTarget;
        const plan = (0, import_volume.planVolume)(hub.volume, target.value, target.followsMute, this.volumeSteps);
        hub.volumeTarget = null;
        if (plan.code !== null) {
          if (!await this.press(hub, plan.code, plan.presses, relative)) {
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
          import_volume.VOLUME_SETTLE_MS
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
  async settleVolume(hub, relative) {
    hub.volumeTimer = null;
    hub.volume = { muted: hub.volume.muted, net: hub.volume.muted ? null : 0 };
    await this.confirm(hub, relative, hub.volume.muted ? 0 : import_tree.VOLUME_REST);
  }
  /**
   * Start or stop an activity. The server accepts this at once, but the hub reports the change
   * only when it is finished. Until then `pending` remembers it.
   *
   * @param hub - hub runtime
   * @param activityId - activity
   * @param on - start or stop
   */
  async switchActivity(hub, activityId, on) {
    var _a, _b, _c;
    const previous = hub.pending;
    const running = hub.runningActivityId === activityId;
    this.endPending(hub);
    if (!on || !running || previous) {
      const earlier = [...(_a = previous == null ? void 0 : previous.earlier) != null ? _a : [], previous == null ? void 0 : previous.activityId, hub.runningActivityId];
      if (hub.replaced && hub.replaced.until > Date.now()) {
        earlier.push(hub.replaced.activityId);
      }
      this.setPending(hub, {
        activityId,
        on,
        earlier: earlier.filter((id) => id != null && id !== activityId),
        opposite: running !== on
      });
    }
    const pending = hub.pending;
    try {
      await (on ? (_b = this.api) == null ? void 0 : _b.startActivity(hub.hubId, activityId) : (_c = this.api) == null ? void 0 : _c.stopActivity(hub.hubId, activityId));
    } catch (error) {
      if (hub.pending === pending) {
        this.endPending(hub);
        if (on && pending && this.mayBeExecuted(error)) {
          this.setPending(hub, { ...pending, uncertain: true, byId: false });
        } else if (previous) {
          this.setPending(hub, previous);
        }
      }
      throw error;
    }
  }
  setPending(hub, change) {
    if (this.stopping.signal.aborted || !this.isRegistered(hub)) {
      return;
    }
    const timer = this.setTimeout(() => {
      hub.pending = null;
      this.detach(this.refreshStatus(hub));
    }, ACTIVITY_TIMEOUT_MS);
    hub.pending = { ...change, timer, at: Date.now() };
  }
  endPending(hub) {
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
  checkPending(hub) {
    var _a, _b;
    const pending = hub.pending;
    if (!pending) {
      return;
    }
    if (hub.runningActivityId === pending.activityId !== pending.on) {
      pending.opposite = true;
    } else if (pending.opposite && !((_b = pending.stopNext) == null ? void 0 : _b.includes((_a = hub.runningActivityId) != null ? _a : 0))) {
      this.endPending(hub);
    }
  }
  /**
   * The activities that "off" has to stop: the one being started or the running one. If it is
   * unknown whether the hub executes the start, both.
   *
   * @param hub - hub runtime
   */
  activeActivities(hub) {
    const { pending, runningActivityId } = hub;
    const ids = (pending == null ? void 0 : pending.on) && !pending.uncertain ? [pending.activityId] : [pending == null ? void 0 : pending.activityId, runningActivityId];
    return [...new Set(ids.filter((id) => id != null))];
  }
  /**
   * Stop the activity that is running or being started.
   *
   * @param hub - hub runtime
   * @returns whether anything was sent
   */
  async stopRunning(hub) {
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
      hub.pending.stopNext = hub.pending.earlier.filter((id) => !activityIds.includes(id));
    }
    return true;
  }
  /**
   * After "everything off", also stop an activity that was running or starting before the stopped one,
   * if the hub reports it as running: then the hub has not carried out the switch in between.
   *
   * @param hub - hub runtime
   */
  stopNextActivity(hub) {
    var _a;
    const activityId = hub.runningActivityId;
    const next = (_a = hub.pending) == null ? void 0 : _a.stopNext;
    if (activityId == null || !(next == null ? void 0 : next.includes(activityId))) {
      return;
    }
    const rest = next.filter((id) => id !== activityId);
    hub.pending.stopNext = rest;
    const stop = async () => {
      var _a2;
      if (((_a2 = hub.pending) == null ? void 0 : _a2.stopNext) !== rest || hub.runningActivityId !== activityId) {
        return;
      }
      await this.switchActivity(hub, activityId, false);
      if (hub.pending) {
        hub.pending.stopNext = rest;
      }
      this.scheduleStatusCheck(hub);
    };
    this.enqueue(hub, stop).catch((error) => {
      if (!this.stopping.signal.aborted && this.isRegistered(hub)) {
        this.log.warn(`Hub ${hub.name}: activity ${activityId} not stopped: ${error.message}`);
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
  confirm(hub, relative, value, write) {
    return this.writeStates(hub, async () => {
      if (write === void 0 || this.lastWrite.get(relative) === write) {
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
  async confirmRunning(hub, relative, write) {
    var _a;
    if (hub.activityKnown) {
      await this.confirm(hub, relative, (_a = hub.runningActivityId) != null ? _a : 0, write);
    }
  }
  async restorePower(hub, relative, deviceId, write) {
    const device = hub.devices.find((d) => d.device_id === deviceId);
    await this.confirm(hub, relative, (device == null ? void 0 : device.power_state) == null ? null : device.power_state === 1, write);
  }
  /**
   * Confirm the activity state shortly after a control call, in case no event arrives.
   *
   * @param hub - hub runtime
   */
  scheduleStatusCheck(hub) {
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
  mayBeExecuted(error) {
    return error instanceof import_api.ApiError && (error.unanswered || error.status >= 500 && error.type !== "hub_not_connected");
  }
  reportControlError(hub, relative, error) {
    var _a;
    if (error instanceof import_api.ApiError) {
      if (((_a = error.problem) == null ? void 0 : _a.mode) === "disconnected") {
        this.log.warn(`Hub ${hub.name}: ${relative} not sent, the hub is not connected to the server`);
        return;
      }
      switch (error.type) {
        case "send_refused":
        case "hub_busy":
          this.log.warn(
            `Hub ${hub.name}: ${relative} refused (${error.type}). Is the Sofabaton app connected? While it is, ioBroker can only read.`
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
    this.log.error(`Hub ${hub.name}: ${relative} failed: ${error.message}`);
  }
  // -------------------------------------------------------------- messages
  async onMessage(obj) {
    var _a, _b, _c;
    if (!obj || typeof obj !== "object" || !obj.command) {
      return;
    }
    const reply = (response) => {
      if (obj.callback && !this.stopping.signal.aborted) {
        this.sendTo(obj.from, obj.command, response, obj.callback);
      }
    };
    const message = (_a = obj.message) != null ? _a : {};
    try {
      switch (obj.command) {
        case "discover": {
          const servers = await (0, import_discovery.discoverServers)(this.adapterTimers, this.stopping.signal, 3e3);
          reply(
            servers.map((server) => ({
              label: `${server.url}  (${server.name}${server.version ? `, v${server.version}` : ""})`,
              value: server.url
            }))
          );
          return;
        }
        case "testConnection": {
          const url = (0, import_api.normalizeBaseUrl)((_b = message.serverUrl) != null ? _b : "");
          if (!url) {
            reply({ error: "No server URL" });
            return;
          }
          const api = new import_api.SofabatonApi({ baseUrl: url, token: (_c = message.token) != null ? _c : "", timeoutMs: 8e3 });
          const server = await api.getServer();
          const hubs = await api.listHubs();
          const names = hubs.map((h) => {
            var _a2;
            return ((_a2 = h.config) == null ? void 0 : _a2.name) || h.hub_name || h.hub_id;
          }).join(", ") || "-";
          reply({
            result: `Sofabaton X Server ${server.version} (API ${server.api_version}), ${hubs.length} hub(s): ${names}`
          });
          return;
        }
        default:
          reply({ error: `Unknown command ${obj.command}` });
      }
    } catch (error) {
      reply({ error: error.message });
    }
  }
  onUnload(callback) {
    var _a;
    try {
      this.stopping.abort();
      this.streamConnected = false;
      (_a = this.stream) == null ? void 0 : _a.stop();
      if (this.serverTimer) {
        this.clearInterval(this.serverTimer);
      }
      if (this.pollTimer) {
        this.clearInterval(this.pollTimer);
      }
      if (this.reconcileTimer) {
        this.clearTimeout(this.reconcileTimer);
      }
      const writes = [this.setState("info.connection", false, true)];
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
      Promise.allSettled(writes).then(() => {
        this.hubs.clear();
        callback();
      }).catch(() => callback());
    } catch {
      callback();
    }
  }
}
if (require.main !== module) {
  module.exports = (options) => new Sofabaton(options);
} else {
  (() => new Sofabaton())();
}
//# sourceMappingURL=main.js.map
