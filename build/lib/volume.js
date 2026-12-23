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
var volume_exports = {};
__export(volume_exports, {
  KEY_REPEAT_MS: () => KEY_REPEAT_MS,
  MAX_VOLUME_PRESSES: () => MAX_VOLUME_PRESSES,
  MUTE_FOLLOW_MS: () => MUTE_FOLLOW_MS,
  planVolume: () => planVolume
});
module.exports = __toCommonJS(volume_exports);
var import_tree = require("./tree");
const KEY_REPEAT_MS = 400;
const MUTE_FOLLOW_MS = 3e3;
const MAX_VOLUME_PRESSES = 20;
function planVolume(previous, value, sinceMuteMs, stepsPerTen) {
  const target = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : previous;
  if (target === 0 && sinceMuteMs < MUTE_FOLLOW_MS) {
    return { code: null, presses: 0, rest: import_tree.VOLUME_REST, level: import_tree.VOLUME_REST };
  }
  if (target === 0) {
    return previous === 0 ? { code: null, presses: 0, rest: 0, level: 0 } : { code: import_tree.KEY.MUTE, presses: 1, rest: 0, level: 0 };
  }
  if (previous === 0) {
    return { code: import_tree.KEY.MUTE, presses: 1, rest: import_tree.VOLUME_REST, level: target };
  }
  const delta = target - previous;
  if (delta === 0) {
    return { code: null, presses: 0, rest: import_tree.VOLUME_REST, level: target };
  }
  const presses = Math.min(MAX_VOLUME_PRESSES, Math.max(1, Math.round(Math.abs(delta) * stepsPerTen / 10)));
  return { code: delta > 0 ? import_tree.KEY.VOL_UP : import_tree.KEY.VOL_DOWN, presses, rest: import_tree.VOLUME_REST, level: target };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  KEY_REPEAT_MS,
  MAX_VOLUME_PRESSES,
  MUTE_FOLLOW_MS,
  planVolume
});
//# sourceMappingURL=volume.js.map
