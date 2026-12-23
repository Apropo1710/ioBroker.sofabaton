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
var settings_exports = {};
__export(settings_exports, {
  boundedNumber: () => boundedNumber,
  powerPollSeconds: () => powerPollSeconds,
  writtenBoolean: () => writtenBoolean,
  writtenNumber: () => writtenNumber
});
module.exports = __toCommonJS(settings_exports);
function boundedNumber(value, fallback, min, max) {
  const number = value === "" || value === null || value === void 0 ? NaN : Number(value);
  return Math.min(max, Math.max(min, Number.isFinite(number) ? number : fallback));
}
function writtenNumber(value) {
  if (typeof value === "string" && value.trim()) {
    return Number(value);
  }
  return typeof value === "number" ? value : NaN;
}
function writtenBoolean(value) {
  return typeof value === "string" ? !["", "0", "false", "off"].includes(value.trim().toLowerCase()) : !!value;
}
function powerPollSeconds(value) {
  const seconds = boundedNumber(value, 300, 0, 3600);
  return seconds > 0 ? Math.max(30, seconds) : 0;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  boundedNumber,
  powerPollSeconds,
  writtenBoolean,
  writtenNumber
});
//# sourceMappingURL=settings.js.map
