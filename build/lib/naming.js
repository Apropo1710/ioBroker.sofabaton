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
var naming_exports = {};
__export(naming_exports, {
  hubSegment: () => hubSegment,
  toIdSegment: () => toIdSegment,
  uniqueSegments: () => uniqueSegments
});
module.exports = __toCommonJS(naming_exports);
const TRANSLITERATION = {
  \u00E4: "ae",
  \u00F6: "oe",
  \u00FC: "ue",
  \u00C4: "Ae",
  \u00D6: "Oe",
  \u00DC: "Ue",
  \u00DF: "ss",
  "+": "plus",
  "&": "and",
  "#": "nr",
  "%": "pct"
};
function toIdSegment(name, fallback) {
  let text = String(name != null ? name : "");
  text = text.replace(/[äöüÄÖÜß+&#%]/g, (ch) => {
    var _a;
    return (_a = TRANSLITERATION[ch]) != null ? _a : "_";
  });
  text = text.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  text = text.replace(/[^A-Za-z0-9_-]+/g, "_");
  text = text.replace(/_+/g, "_").replace(/^[_-]+|[_-]+$/g, "");
  return text || fallback;
}
function uniqueSegments(items, nameOf, idOf, prefix) {
  var _a;
  const base = items.map((item) => toIdSegment(nameOf(item), `${prefix}${idOf(item)}`));
  const counts = /* @__PURE__ */ new Map();
  for (const segment of base) {
    const key = segment.toLowerCase();
    counts.set(key, ((_a = counts.get(key)) != null ? _a : 0) + 1);
  }
  const result = /* @__PURE__ */ new Map();
  const used = /* @__PURE__ */ new Set();
  items.forEach((item, index) => {
    var _a2;
    let segment = base[index];
    if (((_a2 = counts.get(segment.toLowerCase())) != null ? _a2 : 0) > 1) {
      segment = `${segment}_${idOf(item)}`;
    }
    let candidate = segment;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${segment}_${n++}`;
    }
    used.add(candidate.toLowerCase());
    result.set(item, candidate);
  });
  return result;
}
function hubSegment(hubId) {
  return toIdSegment(hubId, "hub");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  hubSegment,
  toIdSegment,
  uniqueSegments
});
//# sourceMappingURL=naming.js.map
