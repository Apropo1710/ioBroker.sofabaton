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
var discovery_exports = {};
__export(discovery_exports, {
  discoverServers: () => discoverServers,
  urlFromRecord: () => urlFromRecord
});
module.exports = __toCommonJS(discovery_exports);
var import_bonjour_service = require("bonjour-service");
function urlFromRecord(record) {
  var _a, _b, _c;
  const baseUrl = (_a = record.txt) == null ? void 0 : _a.base_url;
  if (typeof baseUrl === "string" && baseUrl) {
    return baseUrl.replace(/\/+$/, "");
  }
  const ipv4 = ((_b = record.addresses) != null ? _b : []).find((address) => /^\d+\.\d+\.\d+\.\d+$/.test(address));
  const host = ipv4 != null ? ipv4 : (_c = record.host) == null ? void 0 : _c.replace(/\.$/, "");
  if (!host || !record.port) {
    return null;
  }
  return `http://${host}:${record.port}`;
}
function discoverServers(timers, signal, timeoutMs = 4e3, port = 5353) {
  return new Promise((resolve) => {
    const found = /* @__PURE__ */ new Map();
    let bonjour = null;
    let done = false;
    const finish = () => {
      if (done) {
        return;
      }
      done = true;
      signal.removeEventListener("abort", finish);
      try {
        bonjour == null ? void 0 : bonjour.destroy();
      } catch {
      }
      resolve([...found.values()]);
    };
    try {
      bonjour = new import_bonjour_service.Bonjour({ port }, finish);
      bonjour.server.mdns.on("error", finish);
      const browser = bonjour.find({ type: "sofabaton-x", protocol: "tcp" });
      browser.on("up", (service) => {
        var _a;
        const txt = (_a = service.txt) != null ? _a : {};
        const url = urlFromRecord({
          addresses: service.addresses,
          host: service.host,
          port: service.port,
          txt
        });
        if (!url) {
          return;
        }
        found.set(url, {
          name: service.name,
          url,
          version: typeof txt.version === "string" ? txt.version : ""
        });
      });
    } catch {
      finish();
      return;
    }
    signal.addEventListener("abort", finish);
    timers.schedule(finish, timeoutMs);
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  discoverServers,
  urlFromRecord
});
//# sourceMappingURL=discovery.js.map
