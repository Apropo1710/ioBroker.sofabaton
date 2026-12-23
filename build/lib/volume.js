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
  VOLUME_SETTLE_MS: () => VOLUME_SETTLE_MS,
  planVolume: () => planVolume
});
module.exports = __toCommonJS(volume_exports);
var import_tree = require("./tree");
const KEY_REPEAT_MS = 400;
const MUTE_FOLLOW_MS = 3e3;
const VOLUME_SETTLE_MS = 1e3;
const MAX_VOLUME_PRESSES = 20;
function pressesFor(level, stepsPerTen) {
  const delta = level - import_tree.VOLUME_REST;
  const presses = Math.max(1, Math.round(Math.abs(delta) * stepsPerTen / 10));
  return Math.sign(delta) * Math.min(MAX_VOLUME_PRESSES, presses);
}
function planVolume(state, value, followsMute, stepsPerTen) {
  var _a, _b;
  const nothing = { code: null, presses: 0, next: state };
  if (!Number.isFinite(value)) {
    return nothing;
  }
  const target = Math.min(100, Math.max(0, value));
  if (target === 0) {
    return followsMute || state.muted ? nothing : { code: import_tree.KEY.MUTE, presses: 1, next: { muted: true, net: state.net } };
  }
  const wanted = pressesFor(target, stepsPerTen);
  if (state.muted) {
    return { code: import_tree.KEY.MUTE, presses: 1, next: { muted: false, net: (_a = state.net) != null ? _a : wanted } };
  }
  const net = (_b = state.net) != null ? _b : 0;
  const presses = Math.min(MAX_VOLUME_PRESSES, Math.abs(wanted - net));
  if (!presses) {
    return nothing;
  }
  const up = wanted > net;
  return {
    code: up ? import_tree.KEY.VOL_UP : import_tree.KEY.VOL_DOWN,
    presses,
    next: { muted: false, net: up ? net + presses : net - presses }
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  KEY_REPEAT_MS,
  MAX_VOLUME_PRESSES,
  MUTE_FOLLOW_MS,
  VOLUME_SETTLE_MS,
  planVolume
});
//# sourceMappingURL=volume.js.map
