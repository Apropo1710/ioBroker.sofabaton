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
const API_GENERATION = "1";
const RETRY_MIN_MS = 3e4;
const RETRY_MAX_MS = 36e5;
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
  pollTimer = null;
  reconcileTimer = null;
  reconcileDue = 0;
  failedReconciles = 0;
  reconciling = null;
  reconcileAgain = false;
  instanceId = "";
  lastPressSeq = -1;
  streamConnected = false;
  warnedObserve = false;
  checkingServer = false;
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
    } catch {
      baseUrl = "";
    }
    if (!baseUrl) {
      this.log.warn("No valid Sofabaton X Server URL configured. Please open the instance settings.");
      return;
    }
    this.api = new import_api.SofabatonApi({ baseUrl, token: this.config.token });
    this.log.info(`Using Sofabaton X Server at ${baseUrl}`);
    await this.subscribeStatesAsync("*");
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
    this.log.info("Connected to the Sofabaton X Server event stream");
    this.detach(this.setState("info.connection", true, true));
    this.scheduleReconcile(0);
  }
  onStreamClose(reason) {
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
  async setReachable(hubKey, reachable) {
    await this.setStateChangedAsync(`${hubKey}.info.connected`, reachable, true);
    await this.setStateChangedAsync(`${hubKey}.info.unreachable`, !reachable, true);
  }
  /** Nothing is known about the hubs before the server answers, so no state of the last run may claim a connection. */
  async markHubsUnreachable() {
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
  async checkServer(error) {
    var _a;
    if (!(error instanceof import_api.ApiError) || error.type !== "network_error") {
      return;
    }
    if (!this.api || !this.streamConnected || this.checkingServer) {
      return;
    }
    this.checkingServer = true;
    try {
      await this.api.getServer();
    } catch (probeError) {
      if (this.streamConnected && probeError instanceof import_api.ApiError && probeError.type === "network_error") {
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
  onServerEvent(hubId, kind) {
    if (!kind.startsWith("hub_")) {
      return;
    }
    const hub = this.hubs.get(hubId);
    if ((kind === "hub_disabled" || kind === "hub_removed") && hub) {
      hub.enabled = false;
      this.detach(this.applyStatus(hub, { hub_id: hubId, enabled: false, status: null }));
    }
    if (["hub_added", "hub_removed", "hub_enabled", "hub_disabled", "hub_rekeyed", "hub_host_changed"].includes(
      kind
    )) {
      this.scheduleReconcile(1e3);
    }
  }
  async onPress(message) {
    var _a, _b, _c, _d;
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
    await this.setState(`${p}.label`, (_a = message.label) != null ? _a : "", true);
    await this.setState(`${p}.slot`, (_b = message.slot) != null ? _b : null, true);
    await this.setState(`${p}.pressType`, message.press_type, true);
    await this.setState(`${p}.deviceKey`, (_c = message.device_key) != null ? _c : "", true);
    await this.setState(`${p}.deviceId`, message.device_id, true);
    await this.setState(`${p}.commandId`, (_d = message.command_id) != null ? _d : null, true);
    await this.setState(`${p}.time`, Number.isFinite(time) ? time : Date.now(), true);
    await this.setState(`${p}.json`, JSON.stringify(message), true);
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
    if (!views.length) {
      this.log.warn(
        "No hub is registered in the Sofabaton X Server. Add your hub in the server's control panel."
      );
    }
    const registered = new Set(views.map((v) => v.hub_id));
    await this.removeUnregisteredHubs(registered);
    for (const view of views) {
      const hub = this.runtimeFor(view);
      await this.loadHub(hub);
    }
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
        enabled: view.enabled,
        mode: (_c = (_b = view.status) == null ? void 0 : _b.mode) != null ? _c : "disconnected",
        controllable: !!((_d = view.status) == null ? void 0 : _d.controllable),
        runningActivityId: null,
        volume: import_tree.VOLUME_REST,
        muteAt: 0,
        activities: [],
        devices: [],
        activityStates: /* @__PURE__ */ new Map(),
        powerStates: /* @__PURE__ */ new Map(),
        objectsReady: false,
        catalogLoaded: false,
        lastSeq: null,
        loading: null,
        reloadAgain: false,
        reloadTimer: null,
        reloadDue: 0,
        failedLoads: 0,
        powerTimer: null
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
  async removeUnregisteredHubs(registered) {
    var _a;
    for (const hub of [...this.hubs.values()]) {
      if (!registered.has(hub.hubId)) {
        this.dropHub(hub);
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
      for (const [id, value] of [
        [`${root}.info.connected`, false],
        [`${root}.info.unreachable`, true]
      ]) {
        if (kept.includes(id)) {
          await this.setStateChangedAsync(id, value, true);
        }
      }
    }
  }
  dropHub(hub) {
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
    if (this.streamConnected && this.hubs.has(hub.hubId)) {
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
          this.log.warn(`Hub ${hub.name}: loading failed: ${error.message}`);
          this.retryHubLoad(hub);
        }
      } while (hub.reloadAgain && this.hubs.has(hub.hubId));
    })().finally(() => {
      hub.loading = null;
    });
    return hub.loading;
  }
  async loadHubOnce(hub) {
    var _a, _b, _c, _d;
    const api = this.api;
    if (!api) {
      return;
    }
    const statusView = await api.getStatus(hub.hubId);
    const status = statusView.status;
    const readable = statusView.enabled && !!status && status.hub_connected;
    if (!readable || !(status == null ? void 0 : status.catalog_ready)) {
      await this.applyObjects(hub, (0, import_tree.buildHubBase)(hub.hubId, hub.name), null);
      await this.applyStatus(hub, statusView);
      if (statusView.enabled && status && !status.hub_connected) {
        this.log.info(`Hub ${hub.name} is not connected to the server`);
      }
      return;
    }
    const info = await this.tryRead(() => api.getInfo(hub.hubId), `hub info of ${hub.name}`);
    const activities = await this.tryRead(() => api.listActivities(hub.hubId), `activities of ${hub.name}`);
    const devices = await this.tryRead(() => api.listDevices(hub.hubId), `devices of ${hub.name}`);
    const commands = /* @__PURE__ */ new Map();
    const macros = /* @__PURE__ */ new Map();
    const favorites = /* @__PURE__ */ new Map();
    for (const device of devices != null ? devices : []) {
      commands.set(
        device.device_id,
        await this.tryRead(() => api.listCommands(hub.hubId, device.device_id), `commands of ${device.name}`)
      );
    }
    for (const activity of activities != null ? activities : []) {
      macros.set(
        activity.activity_id,
        await this.tryRead(() => api.listMacros(hub.hubId, activity.activity_id), `macros of ${activity.name}`)
      );
      favorites.set(
        activity.activity_id,
        await this.tryRead(
          () => api.listFavorites(hub.hubId, activity.activity_id),
          `favorites of ${activity.name}`
        )
      );
    }
    const tree = (0, import_tree.buildHubTree)({
      hubId: hub.hubId,
      hubName: hub.name,
      activities,
      devices,
      commands,
      macros,
      favorites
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
      await this.setStateChangedAsync(`${hub.key}.info.model`, (_a = info.model) != null ? _a : "", true);
      await this.setStateChangedAsync(`${hub.key}.info.name`, (_b = info.name) != null ? _b : hub.name, true);
    }
    await this.updateCurrentActivityStates(hub);
    await this.applyStatus(hub, statusView);
    if (devices) {
      await this.applyPower(hub, devices);
    }
    this.log.debug(
      `Hub ${hub.name}: ${(_c = activities == null ? void 0 : activities.length) != null ? _c : "?"} activities, ${(_d = devices == null ? void 0 : devices.length) != null ? _d : "?"} devices loaded`
    );
  }
  async tryRead(read, what) {
    try {
      return await read();
    } catch (error) {
      this.log.debug(`Could not read ${what}: ${error.message}`);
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
    await this.setStateChangedAsync(`${hub.key}.remote.volume`, hub.volume, true);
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
  async refreshStatus(hub) {
    var _a, _b;
    const api = this.api;
    if (!api) {
      return;
    }
    try {
      const view = await api.getStatus(hub.hubId);
      const wasReady = hub.mode === "control" || hub.mode === "observe";
      await this.applyStatus(hub, view);
      const ready = !!((_a = view.status) == null ? void 0 : _a.hub_connected) && !!((_b = view.status) == null ? void 0 : _b.catalog_ready);
      if (ready && (!wasReady || !hub.catalogLoaded)) {
        this.scheduleHubReload(hub, 500);
      }
    } catch (error) {
      this.log.debug(`Status of ${hub.name} not readable: ${error.message}`);
      this.detach(this.checkServer(error));
    }
  }
  async applyStatus(hub, view) {
    var _a, _b;
    const status = view.status;
    const connected = view.enabled && !!(status == null ? void 0 : status.hub_connected) && this.streamConnected;
    const mode = view.enabled ? (_a = status == null ? void 0 : status.mode) != null ? _a : "disconnected" : "disconnected";
    hub.enabled = view.enabled;
    hub.mode = mode;
    hub.controllable = connected && !!(status == null ? void 0 : status.controllable);
    const k = hub.key;
    await this.setReachable(k, connected);
    await this.setStateChangedAsync(`${k}.info.mode`, mode, true);
    await this.setStateChangedAsync(`${k}.info.controllable`, hub.controllable, true);
    await this.setStateChangedAsync(`${k}.info.appConnected`, !!(status == null ? void 0 : status.app_connected), true);
    await this.setStateChangedAsync(`${k}.info.catalogReady`, !!(status == null ? void 0 : status.catalog_ready), true);
    if ((status == null ? void 0 : status.firmware_version) != null || (status == null ? void 0 : status.hub_version)) {
      const firmware = [status == null ? void 0 : status.hub_version, status == null ? void 0 : status.firmware_version].filter((v) => v != null && v !== "").join(" ");
      await this.setStateChangedAsync(`${k}.info.firmware`, firmware, true);
    }
    if (mode === "observe" && !this.warnedObserve) {
      this.warnedObserve = true;
      this.log.info(
        `Hub ${hub.name}: the Sofabaton app is connected through the server, so ioBroker can only read. Close the app to control the hub again.`
      );
    } else if (mode === "control") {
      this.warnedObserve = false;
    }
    if (connected && status) {
      const running = status.running_activity;
      await this.applyRunning(hub, running ? running.activity_id : null, (_b = running == null ? void 0 : running.name) != null ? _b : null);
    }
  }
  async applyRunning(hub, activityId, name) {
    hub.runningActivityId = activityId;
    await this.updateCurrentActivityStates(hub, name);
  }
  async updateCurrentActivityStates(hub, name) {
    var _a, _b;
    const id = hub.runningActivityId;
    const label = id == null ? "" : (_b = name != null ? name : (_a = hub.activities.find((a) => a.activity_id === id)) == null ? void 0 : _a.name) != null ? _b : String(id);
    await this.setStateChangedAsync(`${hub.key}.currentActivity`, label, true);
    await this.setStateChangedAsync(`${hub.key}.currentActivityId`, id != null ? id : 0, true);
    for (const [activityId, stateId] of hub.activityStates) {
      await this.setStateChangedAsync(stateId, activityId === id, true);
    }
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
  async applyPower(hub, devices) {
    for (const device of devices) {
      const stateId = hub.powerStates.get(device.device_id);
      if (stateId && device.power_state != null) {
        await this.setStateChangedAsync(stateId, device.power_state === 1, true);
      }
    }
  }
  schedulePowerRefresh(hub, delayMs) {
    if (hub.powerTimer) {
      this.clearTimeout(hub.powerTimer);
    }
    hub.powerTimer = this.setTimeout(() => {
      hub.powerTimer = null;
      this.detach(this.refreshPower(hub));
    }, delayMs);
  }
  pollAllPower() {
    for (const hub of this.hubs.values()) {
      this.detach(this.refreshPower(hub));
    }
  }
  async refreshPower(hub) {
    const api = this.api;
    if (!api || !hub.enabled || hub.mode === "disconnected" || !hub.powerStates.size) {
      return;
    }
    try {
      const devices = await api.listDevices(hub.hubId, hub.mode === "control");
      hub.devices = devices;
      await this.applyPower(hub, devices);
    } catch (error) {
      this.log.debug(`Power states of ${hub.name} not readable: ${error.message}`);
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
          } else if (hub.activities.some((a) => a.activity_id === target)) {
            await api.startActivity(hub.hubId, target);
          } else {
            this.log.warn(`Hub ${hub.name}: activity ${String(state.val)} does not exist`);
            await this.setState(relative, (_a = hub.runningActivityId) != null ? _a : 0, true);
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
              `Hub ${hub.name}: device ${action.deviceId} has no power behaviour configured in the Sofabaton app; use its power command instead`
            );
            await this.restorePower(hub, relative, action.deviceId);
            return;
          }
          await api.send(hub.hubId, action.deviceId, state.val ? import_api.POWER_ON_KEY : import_api.POWER_OFF_KEY);
          await this.setState(relative, !!state.val, true);
          this.schedulePowerRefresh(hub, 5e3);
          return;
        case "key": {
          const presses = action.volumeStep ? this.volumeSteps : 1;
          await this.pressRepeated(hub, action.code, presses, relative);
          await this.setState(relative, true, true);
          return;
        }
        case "mute":
          hub.muteAt = Date.now();
          await this.pressKey(hub, import_tree.KEY.MUTE, relative);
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
        await this.setState(relative, (_b = hub.runningActivityId) != null ? _b : 0, true);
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
  async pressKey(hub, code, relative) {
    var _a;
    if (hub.runningActivityId == null) {
      this.log.info(`Hub ${hub.name}: ${relative} ignored, no activity running`);
      return false;
    }
    await ((_a = this.api) == null ? void 0 : _a.send(hub.hubId, hub.runningActivityId, code));
    return true;
  }
  /** Presses per volume step (setting, 1 to 10). */
  get volumeSteps() {
    return Math.round((0, import_settings.boundedNumber)(this.config.volumeSteps, 3, 1, 10));
  }
  /**
   * Press volume up/down/mute for a write to the virtual `remote.volume`.
   *
   * @param hub - hub runtime
   * @param value - written value
   * @param relative - state id
   */
  async changeVolume(hub, value, relative) {
    const plan = (0, import_volume.planVolume)(hub.volume, value, Date.now() - hub.muteAt, this.volumeSteps);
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
  async pressRepeated(hub, code, presses, relative) {
    for (let i = 0; i < presses; i++) {
      if (i > 0) {
        await this.delay(import_volume.KEY_REPEAT_MS);
      }
      if (!await this.pressKey(hub, code, relative)) {
        return;
      }
    }
  }
  async stopRunning(hub) {
    var _a;
    if (hub.runningActivityId == null) {
      this.log.debug(`Hub ${hub.name}: no activity running`);
      return;
    }
    await ((_a = this.api) == null ? void 0 : _a.stopActivity(hub.hubId, hub.runningActivityId));
  }
  async restorePower(hub, relative, deviceId) {
    const device = hub.devices.find((d) => d.device_id === deviceId);
    await this.setState(relative, (device == null ? void 0 : device.power_state) == null ? null : device.power_state === 1, true);
  }
  /**
   * Confirm the activity state shortly after a control call, in case no event arrives.
   *
   * @param hub - hub runtime
   */
  scheduleStatusCheck(hub) {
    this.setTimeout(() => this.detach(this.refreshStatus(hub)), 4e3);
  }
  reportControlError(hub, relative, error) {
    if (error instanceof import_api.ApiError) {
      switch (error.type) {
        case "send_refused":
        case "hub_busy":
          this.log.warn(
            `Hub ${hub.name}: command refused (${error.type}). Is the Sofabaton app connected? While it is, ioBroker can only read.`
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
    this.log.error(`Hub ${hub.name}: ${relative} failed: ${error.message}`);
  }
  // -------------------------------------------------------------- messages
  async onMessage(obj) {
    var _a, _b, _c;
    if (!obj || typeof obj !== "object" || !obj.command) {
      return;
    }
    const reply = (response) => {
      if (obj.callback) {
        this.sendTo(obj.from, obj.command, response, obj.callback);
      }
    };
    const message = (_a = obj.message) != null ? _a : {};
    try {
      switch (obj.command) {
        case "discover": {
          const servers = await (0, import_discovery.discoverServers)(this.adapterTimers, 3e3);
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
      (_a = this.stream) == null ? void 0 : _a.stop();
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
  module.exports = (options) => new Sofabaton(options);
} else {
  (() => new Sofabaton())();
}
//# sourceMappingURL=main.js.map
