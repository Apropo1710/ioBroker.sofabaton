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
var api_exports = {};
__export(api_exports, {
  ApiError: () => ApiError,
  POWER_OFF_KEY: () => POWER_OFF_KEY,
  POWER_ON_KEY: () => POWER_ON_KEY,
  SofabatonApi: () => SofabatonApi,
  eventsUrl: () => eventsUrl,
  hasPowerControl: () => hasPowerControl,
  normalizeBaseUrl: () => normalizeBaseUrl
});
module.exports = __toCommonJS(api_exports);
class ApiError extends Error {
  status;
  problem;
  /**
   * @param message - error text
   * @param status - HTTP status (0 for network errors)
   * @param problem - parsed problem body
   */
  constructor(message, status, problem) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }
  /** The request was sent, but there was no answer at all. */
  get unanswered() {
    return this.status === 0 && this.type !== "invalid_token";
  }
  /** The problem type, for example `send_refused` or `hub_not_connected`. */
  get type() {
    var _a, _b;
    return (_b = (_a = this.problem) == null ? void 0 : _a.type) != null ? _b : this.status === 0 ? "network_error" : `http_${this.status}`;
  }
}
const POWER_ON_KEY = 198;
const POWER_OFF_KEY = 199;
function hasPowerControl(device) {
  const mode = device.idle_behavior;
  return mode === null || mode === void 0 || mode === 1 || mode === 2 || mode === 3;
}
function defaultPort(url) {
  return url.protocol === "https:" ? 443 : 80;
}
function normalizeBaseUrl(input) {
  let url = (input || "").trim();
  if (!url) {
    return "";
  }
  if (url.includes("@")) {
    throw new Error("a user name and password in the server URL are not supported");
  }
  if (!/^https?:\/\//i.test(url)) {
    if (/^https?:|:\/\//i.test(url)) {
      throw new Error("the server URL has to start with http:// or https://");
    }
    url = `http://${url}`;
  }
  url = url.replace(/\/+$/, "");
  url = url.replace(/\/(api\/v1|ui)$/i, "");
  const parsed = new URL(url);
  parsed.search = "";
  parsed.hash = "";
  const hasPort = /^https?:\/\/[^/?#]*:\d+(?=[/?#]|$)/i.test(url);
  if (!hasPort && parsed.protocol === "http:" && !parsed.pathname.replace(/\/+$/, "")) {
    parsed.port = "8480";
  }
  const result = parsed.toString().replace(/\/+$/, "");
  return hasPort && !parsed.port ? result.replace(/^(https?:\/\/[^/]+)/, `$1:${defaultPort(parsed)}`) : result;
}
function eventsUrl(baseUrl) {
  return `${baseUrl.replace(/^http/i, "ws")}/api/v1/events`;
}
class SofabatonApi {
  baseUrl;
  token;
  timeoutMs;
  fetchImpl;
  /**
   * @param options - server base URL, optional token and timeout
   */
  constructor(options) {
    var _a, _b;
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.token = (options.token || "").trim();
    this.timeoutMs = (_a = options.timeoutMs) != null ? _a : 15e3;
    this.fetchImpl = (_b = options.fetchImpl) != null ? _b : fetch;
  }
  /** Headers sent with every request. */
  get headers() {
    const headers = { accept: "application/json" };
    if (this.token) {
      headers.authorization = `Bearer ${this.token}`;
    }
    return headers;
  }
  async request(method, path, body) {
    var _a;
    const url = `${this.baseUrl}/api/v1${path}`;
    const headers = this.headers;
    if (body !== void 0) {
      headers["content-type"] = "application/json";
    }
    if (/[^\x20-\x7e]/.test(this.token)) {
      throw new ApiError("The API token contains characters that are not allowed", 0, {
        type: "invalid_token",
        title: "Invalid token",
        status: 0
      });
    }
    let response;
    let text;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body: body !== void 0 ? JSON.stringify(body) : void 0,
        signal: AbortSignal.timeout(this.timeoutMs)
      });
      text = await response.text();
    } catch (error) {
      const timeout = error.name === "TimeoutError";
      const code = (_a = error.cause) == null ? void 0 : _a.code;
      throw new ApiError(
        `${method} ${path} failed: ${error.message}${code ? ` (${code})` : ""}`,
        0,
        timeout ? { type: "timeout", title: "No answer", status: 0 } : null
      );
    }
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!response.ok) {
      const problem = parsed && typeof parsed === "object" && "type" in parsed ? parsed : null;
      const detail = problem ? `${problem.type}${problem.detail ? `: ${problem.detail}` : ""}` : text.slice(0, 100);
      throw new ApiError(`${method} ${path} -> ${response.status} ${detail}`.trim(), response.status, problem);
    }
    return parsed;
  }
  hub(hubId, path) {
    return `/hubs/${encodeURIComponent(hubId)}${path}`;
  }
  /** GET /server */
  async getServer() {
    const server = await this.request("GET", "/server");
    if (typeof (server == null ? void 0 : server.api_version) !== "string") {
      throw new ApiError(`No Sofabaton X Server at ${this.baseUrl}`, 200, null);
    }
    return server;
  }
  /** GET /hubs: registered hubs */
  listHubs() {
    return this.request("GET", "/hubs");
  }
  /** @param hubId - hub */
  getStatus(hubId) {
    return this.request("GET", this.hub(hubId, "/status"));
  }
  /** @param hubId - hub */
  getInfo(hubId) {
    return this.request("GET", this.hub(hubId, "/info"));
  }
  /** @param hubId - hub */
  listActivities(hubId) {
    return this.request("GET", this.hub(hubId, "/activities"));
  }
  /**
   * @param hubId - hub
   * @param refresh - re-read the list from the hub (reads the power bytes)
   */
  listDevices(hubId, refresh = false) {
    return this.request("GET", this.hub(hubId, `/devices${refresh ? "?refresh=true" : ""}`));
  }
  /**
   * @param hubId - hub
   * @param deviceId - device
   */
  listCommands(hubId, deviceId) {
    return this.request("GET", this.hub(hubId, `/devices/${deviceId}/commands`));
  }
  /**
   * @param hubId - hub
   * @param activityId - activity
   */
  listMacros(hubId, activityId) {
    return this.request("GET", this.hub(hubId, `/activities/${activityId}/macros`));
  }
  /**
   * @param hubId - hub
   * @param activityId - activity
   */
  listButtons(hubId, activityId) {
    return this.request("GET", this.hub(hubId, `/entities/${activityId}/buttons`));
  }
  /**
   * @param hubId - hub
   * @param activityId - activity
   */
  listFavorites(hubId, activityId) {
    return this.request("GET", this.hub(hubId, `/activities/${activityId}/favorites`));
  }
  /**
   * @param hubId - hub
   * @param activityId - activity
   */
  startActivity(hubId, activityId) {
    return this.request("POST", this.hub(hubId, `/activities/${activityId}/start`));
  }
  /**
   * @param hubId - hub
   * @param activityId - activity
   */
  stopActivity(hubId, activityId) {
    return this.request("POST", this.hub(hubId, `/activities/${activityId}/stop`));
  }
  /**
   * Send a command, macro or button code to an activity or device.
   *
   * @param hubId - hub
   * @param entityId - activity id (101+) or device id (1..100)
   * @param commandId - command id, macro id or button code
   */
  send(hubId, entityId, commandId) {
    return this.request("POST", this.hub(hubId, "/send"), { entity_id: entityId, command_id: commandId });
  }
  /**
   * Let the server read the complete configuration from the hub again. Runs as a job that takes up to
   * some minutes. Needs a token when the access to the server is protected.
   *
   * @param hubId - hub
   */
  async refreshSnapshot(hubId) {
    await this.request("POST", this.hub(hubId, "/snapshot/refresh"), {});
  }
  /** @param hubId - hub */
  findRemote(hubId) {
    return this.request("POST", this.hub(hubId, "/find-remote"));
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ApiError,
  POWER_OFF_KEY,
  POWER_ON_KEY,
  SofabatonApi,
  eventsUrl,
  hasPowerControl,
  normalizeBaseUrl
});
//# sourceMappingURL=api.js.map
