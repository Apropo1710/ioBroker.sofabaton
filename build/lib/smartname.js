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
var smartname_exports = {};
__export(smartname_exports, {
  decideSmartName: () => decideSmartName,
  isAlexaWanted: () => isAlexaWanted,
  smartNameFor: () => smartNameFor,
  uniqueAlexaNames: () => uniqueAlexaNames
});
module.exports = __toCommonJS(smartname_exports);
const REPLACED_TYPES = { SCENE_TRIGGER: "button" };
function smartNameFor(name, language, smartType = "SWITCH") {
  return { [language || "en"]: name, smartType };
}
function decideSmartName(current, mark, wanted, name, language, smartType = "SWITCH", written) {
  if (wanted) {
    if (current === void 0 || current === null || current === false && mark === "off") {
      return { smartName: smartNameFor(name, language, smartType), mark: "on", text: name };
    }
    const lang = language || "en";
    if (mark === "on" && written !== void 0 && typeof current === "object") {
      const obj = current;
      const oldType = typeof obj.smartType === "string" ? obj.smartType : void 0;
      const typeOutdated = oldType !== void 0 && REPLACED_TYPES[oldType] === smartType;
      if (obj[lang] === written && (written !== name || typeOutdated)) {
        return {
          smartName: {
            ...obj,
            [lang]: name,
            ...typeOutdated ? { smartType } : {}
          },
          mark: "on",
          text: name
        };
      }
    }
    return null;
  }
  if (mark === "on" && current && typeof current === "object") {
    return { smartName: false, mark: "off" };
  }
  return null;
}
function isAlexaWanted(group, key, config) {
  const enabled = group === "activities" ? config.alexaActivities : group === "devices" ? config.alexaDevices : config.alexaRemote !== false;
  if (!enabled) {
    return false;
  }
  const excluded = Array.isArray(config.alexaExcluded) ? config.alexaExcluded : typeof config.alexaExcluded === "string" && config.alexaExcluded ? config.alexaExcluded.split(",") : [];
  return !excluded.map((entry) => entry.trim()).includes(key);
}
const SUFFIX = {
  devices: { de: "Ger\xE4t", en: "device" },
  remote: { de: "Fernbedienung", en: "remote" }
};
function uniqueAlexaNames(candidates, language) {
  var _a;
  const order = { activities: 0, devices: 1, remote: 2 };
  const taken = /* @__PURE__ */ new Set();
  const result = /* @__PURE__ */ new Map();
  const sorted = [...candidates].sort((a, b) => order[a.group] - order[b.group]);
  for (const candidate of sorted) {
    if (!candidate.wanted) {
      continue;
    }
    let name = candidate.name;
    if (taken.has(name.trim().toLowerCase()) && candidate.group !== "activities") {
      const suffix = (_a = SUFFIX[candidate.group][language]) != null ? _a : SUFFIX[candidate.group].en;
      name = `${candidate.name} ${suffix}`;
    }
    for (let n = 2; taken.has(name.trim().toLowerCase()); n++) {
      name = `${candidate.name} ${n}`;
    }
    taken.add(name.trim().toLowerCase());
    result.set(candidate.key, name);
  }
  return result;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  decideSmartName,
  isAlexaWanted,
  smartNameFor,
  uniqueAlexaNames
});
//# sourceMappingURL=smartname.js.map
