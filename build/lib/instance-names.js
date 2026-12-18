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
var instance_names_exports = {};
__export(instance_names_exports, {
  INSTANCE_NAMES: () => INSTANCE_NAMES
});
module.exports = __toCommonJS(instance_names_exports);
const INSTANCE_NAMES = {
  info: {
    en: "Information",
    de: "Informationen",
    ru: "\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F",
    pt: "Informa\xE7\xE3o",
    nl: "Informatie",
    fr: "Informations",
    it: "Informazioni",
    es: "Informaci\xF3n",
    pl: "Informacje",
    uk: "\u0406\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0456\u044F",
    "zh-cn": "\u4FE1\u606F"
  },
  "info.connection": {
    en: "Connected to the Sofabaton X Server",
    de: "Mit dem Sofabaton X Server verbunden",
    ru: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u043A Sofabaton X Server",
    pt: "Ligado ao Sofabaton X Server",
    nl: "Verbonden met de Sofabaton X Server",
    fr: "Connect\xE9 au Sofabaton X Server",
    it: "Connesso al Sofabaton X Server",
    es: "Conectado al Sofabaton X Server",
    pl: "Po\u0142\u0105czono z Sofabaton X Server",
    uk: "\u041F\u0456\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0434\u043E Sofabaton X Server",
    "zh-cn": "\u5DF2\u8FDE\u63A5\u5230 Sofabaton X Server"
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  INSTANCE_NAMES
});
//# sourceMappingURL=instance-names.js.map
