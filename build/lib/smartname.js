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
  smartNameFor: () => smartNameFor
});
module.exports = __toCommonJS(smartname_exports);
function smartNameFor(name, language) {
  return { [language || "en"]: name, smartType: "SWITCH" };
}
function decideSmartName(current, mark, wanted, name, language) {
  if (wanted) {
    if (current === void 0 || current === null || current === false && mark === "off") {
      return { smartName: smartNameFor(name, language), mark: "on" };
    }
    return null;
  }
  if (mark === "on" && current && typeof current === "object") {
    return { smartName: false, mark: "off" };
  }
  return null;
}
function isAlexaWanted(group, key, config) {
  const enabled = group === "activities" ? config.alexaActivities : config.alexaDevices;
  if (!enabled) {
    return false;
  }
  const excluded = Array.isArray(config.alexaExcluded) ? config.alexaExcluded : typeof config.alexaExcluded === "string" && config.alexaExcluded ? config.alexaExcluded.split(",") : [];
  return !excluded.map((entry) => entry.trim()).includes(key);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  decideSmartName,
  isAlexaWanted,
  smartNameFor
});
//# sourceMappingURL=smartname.js.map
