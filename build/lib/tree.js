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
var tree_exports = {};
__export(tree_exports, {
  KEY: () => KEY,
  VOLUME_REST: () => VOLUME_REST,
  buildHubBase: () => buildHubBase,
  buildHubTree: () => buildHubTree,
  objectUpdate: () => objectUpdate,
  obsoleteIds: () => obsoleteIds,
  splitObsolete: () => splitObsolete
});
module.exports = __toCommonJS(tree_exports);
var import_api = require("./api");
var import_naming = require("./naming");
const KEY = {
  UP: 174,
  LEFT: 175,
  OK: 176,
  RIGHT: 177,
  DOWN: 178,
  BACK: 179,
  HOME: 180,
  MENU: 181,
  VOL_UP: 182,
  CH_UP: 183,
  MUTE: 184,
  VOL_DOWN: 185,
  CH_DOWN: 186,
  REW: 187,
  PAUSE: 188,
  FWD: 189,
  RED: 190,
  GREEN: 191,
  YELLOW: 192,
  BLUE: 193
};
const VOLUME_REST = 50;
const T = {
  info: {
    en: "Hub information",
    de: "Hub-Informationen",
    ru: "\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F \u043E \u0445\u0430\u0431\u0435",
    pt: "Informa\xE7\xF5es do hub",
    nl: "Hubinformatie",
    fr: "Informations sur le hub",
    it: "Informazioni sull'hub",
    es: "Informaci\xF3n del hub",
    pl: "Informacje o hubie",
    uk: "\u0406\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0456\u044F \u043F\u0440\u043E \u0445\u0430\u0431",
    "zh-cn": "\u96C6\u7EBF\u5668\u4FE1\u606F"
  },
  connected: {
    en: "Hub connected to the server",
    de: "Hub mit dem Server verbunden",
    ru: "\u0425\u0430\u0431 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D \u043A \u0441\u0435\u0440\u0432\u0435\u0440\u0443",
    pt: "Hub ligado ao servidor",
    nl: "Hub verbonden met de server",
    fr: "Hub connect\xE9 au serveur",
    it: "Hub collegato al server",
    es: "Hub conectado al servidor",
    pl: "Hub po\u0142\u0105czony z serwerem",
    uk: "\u0425\u0430\u0431 \u043F\u0456\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0434\u043E \u0441\u0435\u0440\u0432\u0435\u0440\u0430",
    "zh-cn": "\u96C6\u7EBF\u5668\u5DF2\u8FDE\u63A5\u5230\u670D\u52A1\u5668"
  },
  unreachable: {
    en: "Hub not reachable",
    de: "Hub nicht erreichbar",
    ru: "\u0425\u0430\u0431 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D",
    pt: "Hub inacess\xEDvel",
    nl: "Hub niet bereikbaar",
    fr: "Hub injoignable",
    it: "Hub non raggiungibile",
    es: "Hub no accesible",
    pl: "Hub nieosi\u0105galny",
    uk: "\u0425\u0430\u0431 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0438\u0439",
    "zh-cn": "\u96C6\u7EBF\u5668\u65E0\u6CD5\u8BBF\u95EE"
  },
  mode: {
    en: "Connection mode (control, observe, disconnected)",
    de: "Verbindungsmodus (control, observe, disconnected)",
    ru: "\u0420\u0435\u0436\u0438\u043C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F (control, observe, disconnected)",
    pt: "Modo de liga\xE7\xE3o (control, observe, disconnected)",
    nl: "Verbindingsmodus (control, observe, disconnected)",
    fr: "Mode de connexion (control, observe, disconnected)",
    it: "Modalit\xE0 di connessione (control, observe, disconnected)",
    es: "Modo de conexi\xF3n (control, observe, disconnected)",
    pl: "Tryb po\u0142\u0105czenia (control, observe, disconnected)",
    uk: "\u0420\u0435\u0436\u0438\u043C \u043F\u0456\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043D\u044F (control, observe, disconnected)",
    "zh-cn": "\u8FDE\u63A5\u6A21\u5F0F (control, observe, disconnected)"
  },
  controllable: {
    en: "Hub accepts commands",
    de: "Hub nimmt Befehle an",
    ru: "\u0425\u0430\u0431 \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0435\u0442 \u043A\u043E\u043C\u0430\u043D\u0434\u044B",
    pt: "O hub aceita comandos",
    nl: "Hub accepteert commando's",
    fr: "Le hub accepte les commandes",
    it: "L'hub accetta comandi",
    es: "El hub acepta comandos",
    pl: "Hub przyjmuje polecenia",
    uk: "\u0425\u0430\u0431 \u043F\u0440\u0438\u0439\u043C\u0430\u0454 \u043A\u043E\u043C\u0430\u043D\u0434\u0438",
    "zh-cn": "\u96C6\u7EBF\u5668\u63A5\u53D7\u547D\u4EE4"
  },
  appConnected: {
    en: "Sofabaton app connected through the server",
    de: "Sofabaton-App \xFCber den Server verbunden",
    ru: "\u041F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435 Sofabaton \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0447\u0435\u0440\u0435\u0437 \u0441\u0435\u0440\u0432\u0435\u0440",
    pt: "Aplica\xE7\xE3o Sofabaton ligada atrav\xE9s do servidor",
    nl: "Sofabaton-app verbonden via de server",
    fr: "Application Sofabaton connect\xE9e via le serveur",
    it: "App Sofabaton collegata tramite il server",
    es: "App Sofabaton conectada a trav\xE9s del servidor",
    pl: "Aplikacja Sofabaton po\u0142\u0105czona przez serwer",
    uk: "\u0417\u0430\u0441\u0442\u043E\u0441\u0443\u043D\u043E\u043A Sofabaton \u043F\u0456\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0447\u0435\u0440\u0435\u0437 \u0441\u0435\u0440\u0432\u0435\u0440",
    "zh-cn": "Sofabaton \u5E94\u7528\u5DF2\u901A\u8FC7\u670D\u52A1\u5668\u8FDE\u63A5"
  },
  catalogReady: {
    en: "Hub data loaded",
    de: "Hub-Daten geladen",
    ru: "\u0414\u0430\u043D\u043D\u044B\u0435 \u0445\u0430\u0431\u0430 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u044B",
    pt: "Dados do hub carregados",
    nl: "Hubgegevens geladen",
    fr: "Donn\xE9es du hub charg\xE9es",
    it: "Dati dell'hub caricati",
    es: "Datos del hub cargados",
    pl: "Dane huba wczytane",
    uk: "\u0414\u0430\u043D\u0456 \u0445\u0430\u0431\u0430 \u0437\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043E",
    "zh-cn": "\u96C6\u7EBF\u5668\u6570\u636E\u5DF2\u52A0\u8F7D"
  },
  model: {
    en: "Model",
    de: "Modell",
    ru: "\u041C\u043E\u0434\u0435\u043B\u044C",
    pt: "Modelo",
    nl: "Model",
    fr: "Mod\xE8le",
    it: "Modello",
    es: "Modelo",
    pl: "Model",
    uk: "\u041C\u043E\u0434\u0435\u043B\u044C",
    "zh-cn": "\u578B\u53F7"
  },
  firmware: {
    en: "Firmware version",
    de: "Firmware-Version",
    ru: "\u0412\u0435\u0440\u0441\u0438\u044F \u043F\u0440\u043E\u0448\u0438\u0432\u043A\u0438",
    pt: "Vers\xE3o do firmware",
    nl: "Firmwareversie",
    fr: "Version du firmware",
    it: "Versione del firmware",
    es: "Versi\xF3n del firmware",
    pl: "Wersja firmware",
    uk: "\u0412\u0435\u0440\u0441\u0456\u044F \u043F\u0440\u043E\u0448\u0438\u0432\u043A\u0438",
    "zh-cn": "\u56FA\u4EF6\u7248\u672C"
  },
  hubName: {
    en: "Hub name",
    de: "Hub-Name",
    ru: "\u0418\u043C\u044F \u0445\u0430\u0431\u0430",
    pt: "Nome do hub",
    nl: "Hubnaam",
    fr: "Nom du hub",
    it: "Nome dell'hub",
    es: "Nombre del hub",
    pl: "Nazwa huba",
    uk: "\u041D\u0430\u0437\u0432\u0430 \u0445\u0430\u0431\u0430",
    "zh-cn": "\u96C6\u7EBF\u5668\u540D\u79F0"
  },
  currentActivity: {
    en: "Current activity",
    de: "Aktuelle Aktivit\xE4t",
    ru: "\u0422\u0435\u043A\u0443\u0449\u0430\u044F \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C",
    pt: "Atividade atual",
    nl: "Huidige activiteit",
    fr: "Activit\xE9 en cours",
    it: "Attivit\xE0 corrente",
    es: "Actividad actual",
    pl: "Bie\u017C\u0105ca aktywno\u015B\u0107",
    uk: "\u041F\u043E\u0442\u043E\u0447\u043D\u0430 \u0430\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C",
    "zh-cn": "\u5F53\u524D\u6D3B\u52A8"
  },
  currentActivityId: {
    en: "Current activity ID (0 = off), writable",
    de: "ID der aktuellen Aktivit\xE4t (0 = aus), schreibbar",
    ru: "ID \u0442\u0435\u043A\u0443\u0449\u0435\u0439 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438 (0 = \u0432\u044B\u043A\u043B.), \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u0434\u043B\u044F \u0437\u0430\u043F\u0438\u0441\u0438",
    pt: "ID da atividade atual (0 = desligada), grav\xE1vel",
    nl: "ID van de huidige activiteit (0 = uit), beschrijfbaar",
    fr: "ID de l'activit\xE9 en cours (0 = arr\xEAt), modifiable",
    it: "ID dell'attivit\xE0 corrente (0 = spenta), scrivibile",
    es: "ID de la actividad actual (0 = apagada), escribible",
    pl: "ID bie\u017C\u0105cej aktywno\u015Bci (0 = wy\u0142.), z mo\u017Cliwo\u015Bci\u0105 zapisu",
    uk: "ID \u043F\u043E\u0442\u043E\u0447\u043D\u043E\u0457 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0456 (0 = \u0432\u0438\u043C\u043A\u043D\u0435\u043D\u043E), \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u0434\u043B\u044F \u0437\u0430\u043F\u0438\u0441\u0443",
    "zh-cn": "\u5F53\u524D\u6D3B\u52A8 ID (0 = \u5173\u95ED),\u53EF\u5199"
  },
  allOff: {
    en: "Stop the current activity",
    de: "Aktuelle Aktivit\xE4t beenden",
    ru: "\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0442\u0435\u043A\u0443\u0449\u0443\u044E \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C",
    pt: "Terminar a atividade atual",
    nl: "Huidige activiteit stoppen",
    fr: "Arr\xEAter l'activit\xE9 en cours",
    it: "Termina l'attivit\xE0 corrente",
    es: "Detener la actividad actual",
    pl: "Zako\u0144cz bie\u017C\u0105c\u0105 aktywno\u015B\u0107",
    uk: "\u0417\u0443\u043F\u0438\u043D\u0438\u0442\u0438 \u043F\u043E\u0442\u043E\u0447\u043D\u0443 \u0430\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C",
    "zh-cn": "\u505C\u6B62\u5F53\u524D\u6D3B\u52A8"
  },
  findRemote: {
    en: "Find the remote (beep)",
    de: "Fernbedienung suchen (Piepton)",
    ru: "\u041D\u0430\u0439\u0442\u0438 \u043F\u0443\u043B\u044C\u0442 (\u0437\u0432\u0443\u043A\u043E\u0432\u043E\u0439 \u0441\u0438\u0433\u043D\u0430\u043B)",
    pt: "Encontrar o comando (sinal sonoro)",
    nl: "Afstandsbediening zoeken (pieptoon)",
    fr: "Retrouver la t\xE9l\xE9commande (bip)",
    it: "Trova il telecomando (segnale acustico)",
    es: "Buscar el mando (pitido)",
    pl: "Znajd\u017A pilota (sygna\u0142 d\u017Awi\u0119kowy)",
    uk: "\u0417\u043D\u0430\u0439\u0442\u0438 \u043F\u0443\u043B\u044C\u0442 (\u0437\u0432\u0443\u043A\u043E\u0432\u0438\u0439 \u0441\u0438\u0433\u043D\u0430\u043B)",
    "zh-cn": "\u67E5\u627E\u9065\u63A7\u5668(\u8702\u9E23)"
  },
  refresh: {
    en: "Reload hub data",
    de: "Hub-Daten neu laden",
    ru: "\u041F\u0435\u0440\u0435\u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435 \u0445\u0430\u0431\u0430",
    pt: "Recarregar dados do hub",
    nl: "Hubgegevens opnieuw laden",
    fr: "Recharger les donn\xE9es du hub",
    it: "Ricarica i dati dell'hub",
    es: "Recargar datos del hub",
    pl: "Wczytaj ponownie dane huba",
    uk: "\u041F\u0435\u0440\u0435\u0437\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0438\u0442\u0438 \u0434\u0430\u043D\u0456 \u0445\u0430\u0431\u0430",
    "zh-cn": "\u91CD\u65B0\u52A0\u8F7D\u96C6\u7EBF\u5668\u6570\u636E"
  },
  lastPress: {
    en: "Last Wifi command press",
    de: "Letzter Tastendruck (Wifi Commands)",
    ru: "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0435 \u043D\u0430\u0436\u0430\u0442\u0438\u0435 (Wifi Commands)",
    pt: "\xDAltimo toque (Wifi Commands)",
    nl: "Laatste toetsdruk (Wifi Commands)",
    fr: "Dernier appui (Wifi Commands)",
    it: "Ultima pressione (Wifi Commands)",
    es: "\xDAltima pulsaci\xF3n (Wifi Commands)",
    pl: "Ostatnie naci\u015Bni\u0119cie (Wifi Commands)",
    uk: "\u041E\u0441\u0442\u0430\u043D\u043D\u0454 \u043D\u0430\u0442\u0438\u0441\u043A\u0430\u043D\u043D\u044F (Wifi Commands)",
    "zh-cn": "\u6700\u8FD1\u4E00\u6B21\u6309\u952E (Wifi Commands)"
  },
  pressLabel: {
    en: "Label",
    de: "Bezeichnung",
    ru: "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435",
    pt: "Designa\xE7\xE3o",
    nl: "Label",
    fr: "Libell\xE9",
    it: "Etichetta",
    es: "Etiqueta",
    pl: "Etykieta",
    uk: "\u041D\u0430\u0437\u0432\u0430",
    "zh-cn": "\u6807\u7B7E"
  },
  pressSlot: {
    en: "Slot",
    de: "Platz",
    ru: "\u0421\u043B\u043E\u0442",
    pt: "Posi\xE7\xE3o",
    nl: "Slot",
    fr: "Emplacement",
    it: "Slot",
    es: "Posici\xF3n",
    pl: "Pozycja",
    uk: "\u0421\u043B\u043E\u0442",
    "zh-cn": "\u4F4D\u7F6E"
  },
  pressType: {
    en: "Press type (short, long)",
    de: "Art (short, long)",
    ru: "\u0422\u0438\u043F \u043D\u0430\u0436\u0430\u0442\u0438\u044F (short, long)",
    pt: "Tipo de toque (short, long)",
    nl: "Type druk (short, long)",
    fr: "Type d'appui (short, long)",
    it: "Tipo di pressione (short, long)",
    es: "Tipo de pulsaci\xF3n (short, long)",
    pl: "Rodzaj naci\u015Bni\u0119cia (short, long)",
    uk: "\u0422\u0438\u043F \u043D\u0430\u0442\u0438\u0441\u043A\u0430\u043D\u043D\u044F (short, long)",
    "zh-cn": "\u6309\u952E\u7C7B\u578B (short, long)"
  },
  pressDeviceKey: {
    en: "Wifi device key",
    de: "Schl\xFCssel des Wifi-Ger\xE4ts",
    ru: "\u041A\u043B\u044E\u0447 Wifi-\u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430",
    pt: "Chave do dispositivo Wifi",
    nl: "Sleutel van het Wifi-apparaat",
    fr: "Cl\xE9 de l'appareil Wifi",
    it: "Chiave del dispositivo Wifi",
    es: "Clave del dispositivo Wifi",
    pl: "Klucz urz\u0105dzenia Wifi",
    uk: "\u041A\u043B\u044E\u0447 \u043F\u0440\u0438\u0441\u0442\u0440\u043E\u044E Wifi",
    "zh-cn": "Wifi \u8BBE\u5907\u5BC6\u94A5"
  },
  pressDeviceId: {
    en: "Hub device ID",
    de: "Ger\xE4te-ID im Hub",
    ru: "ID \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430 \u0432 \u0445\u0430\u0431\u0435",
    pt: "ID do dispositivo no hub",
    nl: "Apparaat-ID in de hub",
    fr: "ID de l'appareil dans le hub",
    it: "ID del dispositivo nell'hub",
    es: "ID del dispositivo en el hub",
    pl: "ID urz\u0105dzenia w hubie",
    uk: "ID \u043F\u0440\u0438\u0441\u0442\u0440\u043E\u044E \u0432 \u0445\u0430\u0431\u0456",
    "zh-cn": "\u96C6\u7EBF\u5668\u4E2D\u7684\u8BBE\u5907 ID"
  },
  pressCommandId: {
    en: "Command ID",
    de: "Befehls-ID",
    ru: "ID \u043A\u043E\u043C\u0430\u043D\u0434\u044B",
    pt: "ID do comando",
    nl: "Commando-ID",
    fr: "ID de la commande",
    it: "ID del comando",
    es: "ID del comando",
    pl: "ID polecenia",
    uk: "ID \u043A\u043E\u043C\u0430\u043D\u0434\u0438",
    "zh-cn": "\u547D\u4EE4 ID"
  },
  pressTime: {
    en: "Time of the press",
    de: "Zeitpunkt",
    ru: "\u0412\u0440\u0435\u043C\u044F \u043D\u0430\u0436\u0430\u0442\u0438\u044F",
    pt: "Hora do toque",
    nl: "Tijdstip van de druk",
    fr: "Heure de l'appui",
    it: "Ora della pressione",
    es: "Hora de la pulsaci\xF3n",
    pl: "Czas naci\u015Bni\u0119cia",
    uk: "\u0427\u0430\u0441 \u043D\u0430\u0442\u0438\u0441\u043A\u0430\u043D\u043D\u044F",
    "zh-cn": "\u6309\u952E\u65F6\u95F4"
  },
  pressJson: {
    en: "Press event (JSON)",
    de: "Tastendruck (JSON)",
    ru: "\u0421\u043E\u0431\u044B\u0442\u0438\u0435 \u043D\u0430\u0436\u0430\u0442\u0438\u044F (JSON)",
    pt: "Evento de toque (JSON)",
    nl: "Toetsdrukgebeurtenis (JSON)",
    fr: "\xC9v\xE9nement d'appui (JSON)",
    it: "Evento di pressione (JSON)",
    es: "Evento de pulsaci\xF3n (JSON)",
    pl: "Zdarzenie naci\u015Bni\u0119cia (JSON)",
    uk: "\u041F\u043E\u0434\u0456\u044F \u043D\u0430\u0442\u0438\u0441\u043A\u0430\u043D\u043D\u044F (JSON)",
    "zh-cn": "\u6309\u952E\u4E8B\u4EF6 (JSON)"
  },
  activities: {
    en: "Activities",
    de: "Aktivit\xE4ten",
    ru: "\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438",
    pt: "Atividades",
    nl: "Activiteiten",
    fr: "Activit\xE9s",
    it: "Attivit\xE0",
    es: "Actividades",
    pl: "Aktywno\u015Bci",
    uk: "\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0456",
    "zh-cn": "\u6D3B\u52A8"
  },
  devices: {
    en: "Devices",
    de: "Ger\xE4te",
    ru: "\u0423\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430",
    pt: "Dispositivos",
    nl: "Apparaten",
    fr: "Appareils",
    it: "Dispositivi",
    es: "Dispositivos",
    pl: "Urz\u0105dzenia",
    uk: "\u041F\u0440\u0438\u0441\u0442\u0440\u043E\u0457",
    "zh-cn": "\u8BBE\u5907"
  },
  active: {
    en: "Activity running",
    de: "Aktivit\xE4t l\xE4uft",
    ru: "\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C \u0437\u0430\u043F\u0443\u0449\u0435\u043D\u0430",
    pt: "Atividade em execu\xE7\xE3o",
    nl: "Activiteit actief",
    fr: "Activit\xE9 en cours",
    it: "Attivit\xE0 in esecuzione",
    es: "Actividad en curso",
    pl: "Aktywno\u015B\u0107 uruchomiona",
    uk: "\u0410\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C \u0437\u0430\u043F\u0443\u0449\u0435\u043D\u043E",
    "zh-cn": "\u6D3B\u52A8\u8FD0\u884C\u4E2D"
  },
  startActivity: {
    en: "Start activity",
    de: "Aktivit\xE4t starten",
    ru: "\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C",
    pt: "Iniciar atividade",
    nl: "Activiteit starten",
    fr: "D\xE9marrer l'activit\xE9",
    it: "Avvia attivit\xE0",
    es: "Iniciar actividad",
    pl: "Uruchom aktywno\u015B\u0107",
    uk: "\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C",
    "zh-cn": "\u542F\u52A8\u6D3B\u52A8"
  },
  macros: {
    en: "Macros",
    de: "Makros",
    ru: "\u041C\u0430\u043A\u0440\u043E\u0441\u044B",
    pt: "Macros",
    nl: "Macro's",
    fr: "Macros",
    it: "Macro",
    es: "Macros",
    pl: "Makra",
    uk: "\u041C\u0430\u043A\u0440\u043E\u0441\u0438",
    "zh-cn": "\u5B8F"
  },
  favorites: {
    en: "Favorites",
    de: "Favoriten",
    ru: "\u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435",
    pt: "Favoritos",
    nl: "Favorieten",
    fr: "Favoris",
    it: "Preferiti",
    es: "Favoritos",
    pl: "Ulubione",
    uk: "\u041E\u0431\u0440\u0430\u043D\u0435",
    "zh-cn": "\u6536\u85CF"
  },
  power: {
    en: "Power",
    de: "Ein/Aus",
    ru: "\u041F\u0438\u0442\u0430\u043D\u0438\u0435",
    pt: "Alimenta\xE7\xE3o",
    nl: "Aan/uit",
    fr: "Marche/arr\xEAt",
    it: "Accensione",
    es: "Encendido",
    pl: "Zasilanie",
    uk: "\u0416\u0438\u0432\u043B\u0435\u043D\u043D\u044F",
    "zh-cn": "\u7535\u6E90"
  },
  commands: {
    en: "Commands",
    de: "Befehle",
    ru: "\u041A\u043E\u043C\u0430\u043D\u0434\u044B",
    pt: "Comandos",
    nl: "Commando's",
    fr: "Commandes",
    it: "Comandi",
    es: "Comandos",
    pl: "Polecenia",
    uk: "\u041A\u043E\u043C\u0430\u043D\u0434\u0438",
    "zh-cn": "\u547D\u4EE4"
  },
  remote: {
    en: "Remote buttons (running activity)",
    de: "Fernbedienungstasten (laufende Aktivit\xE4t)",
    ru: "\u041A\u043D\u043E\u043F\u043A\u0438 \u043F\u0443\u043B\u044C\u0442\u0430 (\u0442\u0435\u043A\u0443\u0449\u0430\u044F \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C)",
    pt: "Bot\xF5es do comando (atividade em execu\xE7\xE3o)",
    nl: "Afstandsbedieningstoetsen (lopende activiteit)",
    fr: "Touches de la t\xE9l\xE9commande (activit\xE9 en cours)",
    it: "Tasti del telecomando (attivit\xE0 in esecuzione)",
    es: "Botones del mando (actividad en curso)",
    pl: "Przyciski pilota (uruchomiona aktywno\u015B\u0107)",
    uk: "\u041A\u043D\u043E\u043F\u043A\u0438 \u043F\u0443\u043B\u044C\u0442\u0430 (\u043F\u043E\u0442\u043E\u0447\u043D\u0430 \u0430\u043A\u0442\u0438\u0432\u043D\u0456\u0441\u0442\u044C)",
    "zh-cn": "\u9065\u63A7\u5668\u6309\u952E(\u8FD0\u884C\u4E2D\u7684\u6D3B\u52A8)"
  },
  volume: {
    en: "Volume (relative: higher = volume up, lower = volume down)",
    de: "Lautst\xE4rke (relativ: h\xF6her = lauter, niedriger = leiser)",
    ru: "\u0413\u0440\u043E\u043C\u043A\u043E\u0441\u0442\u044C (\u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0435\u043B\u044C\u043D\u0430\u044F: \u0432\u044B\u0448\u0435 = \u0433\u0440\u043E\u043C\u0447\u0435, \u043D\u0438\u0436\u0435 = \u0442\u0438\u0448\u0435)",
    pt: "Volume (relativo: mais alto = aumentar, mais baixo = diminuir)",
    nl: "Volume (relatief: hoger = harder, lager = zachter)",
    fr: "Volume (relatif : plus haut = plus fort, plus bas = moins fort)",
    it: "Volume (relativo: pi\xF9 alto = aumenta, pi\xF9 basso = diminuisce)",
    es: "Volumen (relativo: m\xE1s alto = subir, m\xE1s bajo = bajar)",
    pl: "G\u0142o\u015Bno\u015B\u0107 (wzgl\u0119dna: wy\u017Cej = g\u0142o\u015Bniej, ni\u017Cej = ciszej)",
    uk: "\u0413\u0443\u0447\u043D\u0456\u0441\u0442\u044C (\u0432\u0456\u0434\u043D\u043E\u0441\u043D\u0430: \u0432\u0438\u0449\u0435 = \u0433\u0443\u0447\u043D\u0456\u0448\u0435, \u043D\u0438\u0436\u0447\u0435 = \u0442\u0438\u0445\u0456\u0448\u0435)",
    "zh-cn": "\u97F3\u91CF(\u76F8\u5BF9\u503C:\u66F4\u9AD8 = \u589E\u5927,\u66F4\u4F4E = \u51CF\u5C0F)"
  },
  mute: {
    en: "Mute (sends the mute button)",
    de: "Stumm (dr\xFCckt die Stummtaste)",
    ru: "\u0411\u0435\u0437 \u0437\u0432\u0443\u043A\u0430 (\u043D\u0430\u0436\u0438\u043C\u0430\u0435\u0442 \u043A\u043D\u043E\u043F\u043A\u0443 \u043E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F \u0437\u0432\u0443\u043A\u0430)",
    pt: "Silenciar (prime o bot\xE3o de sil\xEAncio)",
    nl: "Dempen (drukt op de dempknop)",
    fr: "Muet (appuie sur la touche muet)",
    it: "Muto (preme il tasto muto)",
    es: "Silencio (pulsa la tecla de silencio)",
    pl: "Wyciszenie (naciska przycisk wyciszenia)",
    uk: "\u0411\u0435\u0437 \u0437\u0432\u0443\u043A\u0443 (\u043D\u0430\u0442\u0438\u0441\u043A\u0430\u0454 \u043A\u043D\u043E\u043F\u043A\u0443 \u0432\u0438\u043C\u043A\u043D\u0435\u043D\u043D\u044F \u0437\u0432\u0443\u043A\u0443)",
    "zh-cn": "\u9759\u97F3(\u6309\u4E0B\u9759\u97F3\u952E)"
  }
};
function channel(id, name, native = {}) {
  return { id, obj: { type: "channel", common: { name }, native } };
}
function folder(id, name) {
  return { id, obj: { type: "folder", common: { name }, native: {} } };
}
function state(id, common, native = {}, action) {
  return {
    id,
    obj: {
      type: "state",
      common: { read: true, write: false, ...common },
      native
    },
    action
  };
}
function button(id, name, native, action) {
  return state(id, { name, type: "boolean", role: "button", read: false, write: true }, native, action);
}
const REMOTE_KEYS = [
  [
    "volumeUp",
    {
      en: "Volume up",
      de: "Lauter",
      ru: "\u0413\u0440\u043E\u043C\u0447\u0435",
      pt: "Aumentar volume",
      nl: "Harder",
      fr: "Volume +",
      it: "Volume su",
      es: "Subir volumen",
      pl: "G\u0142o\u015Bniej",
      uk: "\u0413\u0443\u0447\u043D\u0456\u0448\u0435",
      "zh-cn": "\u97F3\u91CF\u52A0"
    },
    "button.volume.up",
    KEY.VOL_UP
  ],
  [
    "volumeDown",
    {
      en: "Volume down",
      de: "Leiser",
      ru: "\u0422\u0438\u0448\u0435",
      pt: "Diminuir volume",
      nl: "Zachter",
      fr: "Volume -",
      it: "Volume gi\xF9",
      es: "Bajar volumen",
      pl: "Ciszej",
      uk: "\u0422\u0438\u0445\u0456\u0448\u0435",
      "zh-cn": "\u97F3\u91CF\u51CF"
    },
    "button.volume.down",
    KEY.VOL_DOWN
  ],
  [
    "channelUp",
    {
      en: "Channel up",
      de: "Kanal hoch",
      ru: "\u041A\u0430\u043D\u0430\u043B \u0432\u0432\u0435\u0440\u0445",
      pt: "Canal acima",
      nl: "Kanaal omhoog",
      fr: "Cha\xEEne suivante",
      it: "Canale su",
      es: "Canal siguiente",
      pl: "Kana\u0142 w g\xF3r\u0119",
      uk: "\u041A\u0430\u043D\u0430\u043B \u0432\u0433\u043E\u0440\u0443",
      "zh-cn": "\u9891\u9053\u52A0"
    },
    "button",
    KEY.CH_UP
  ],
  [
    "channelDown",
    {
      en: "Channel down",
      de: "Kanal runter",
      ru: "\u041A\u0430\u043D\u0430\u043B \u0432\u043D\u0438\u0437",
      pt: "Canal abaixo",
      nl: "Kanaal omlaag",
      fr: "Cha\xEEne pr\xE9c\xE9dente",
      it: "Canale gi\xF9",
      es: "Canal anterior",
      pl: "Kana\u0142 w d\xF3\u0142",
      uk: "\u041A\u0430\u043D\u0430\u043B \u0432\u043D\u0438\u0437",
      "zh-cn": "\u9891\u9053\u51CF"
    },
    "button",
    KEY.CH_DOWN
  ],
  [
    "up",
    {
      en: "Up",
      de: "Hoch",
      ru: "\u0412\u0432\u0435\u0440\u0445",
      pt: "Cima",
      nl: "Omhoog",
      fr: "Haut",
      it: "Su",
      es: "Arriba",
      pl: "G\xF3ra",
      uk: "\u0412\u0433\u043E\u0440\u0443",
      "zh-cn": "\u4E0A"
    },
    "button",
    KEY.UP
  ],
  [
    "down",
    {
      en: "Down",
      de: "Runter",
      ru: "\u0412\u043D\u0438\u0437",
      pt: "Baixo",
      nl: "Omlaag",
      fr: "Bas",
      it: "Gi\xF9",
      es: "Abajo",
      pl: "D\xF3\u0142",
      uk: "\u0412\u043D\u0438\u0437",
      "zh-cn": "\u4E0B"
    },
    "button",
    KEY.DOWN
  ],
  [
    "left",
    {
      en: "Left",
      de: "Links",
      ru: "\u0412\u043B\u0435\u0432\u043E",
      pt: "Esquerda",
      nl: "Links",
      fr: "Gauche",
      it: "Sinistra",
      es: "Izquierda",
      pl: "Lewo",
      uk: "\u0412\u043B\u0456\u0432\u043E",
      "zh-cn": "\u5DE6"
    },
    "button",
    KEY.LEFT
  ],
  [
    "right",
    {
      en: "Right",
      de: "Rechts",
      ru: "\u0412\u043F\u0440\u0430\u0432\u043E",
      pt: "Direita",
      nl: "Rechts",
      fr: "Droite",
      it: "Destra",
      es: "Derecha",
      pl: "Prawo",
      uk: "\u0412\u043F\u0440\u0430\u0432\u043E",
      "zh-cn": "\u53F3"
    },
    "button",
    KEY.RIGHT
  ],
  [
    "ok",
    {
      en: "OK",
      de: "OK",
      ru: "OK",
      pt: "OK",
      nl: "OK",
      fr: "OK",
      it: "OK",
      es: "OK",
      pl: "OK",
      uk: "OK",
      "zh-cn": "OK"
    },
    "button",
    KEY.OK
  ],
  [
    "back",
    {
      en: "Back",
      de: "Zur\xFCck",
      ru: "\u041D\u0430\u0437\u0430\u0434",
      pt: "Voltar",
      nl: "Terug",
      fr: "Retour",
      it: "Indietro",
      es: "Atr\xE1s",
      pl: "Wstecz",
      uk: "\u041D\u0430\u0437\u0430\u0434",
      "zh-cn": "\u8FD4\u56DE"
    },
    "button",
    KEY.BACK
  ],
  [
    "home",
    {
      en: "Home",
      de: "Home",
      ru: "\u0414\u043E\u043C\u043E\u0439",
      pt: "In\xEDcio",
      nl: "Home",
      fr: "Accueil",
      it: "Home",
      es: "Inicio",
      pl: "Ekran g\u0142\xF3wny",
      uk: "\u0414\u043E\u0434\u043E\u043C\u0443",
      "zh-cn": "\u4E3B\u9875"
    },
    "button",
    KEY.HOME
  ],
  [
    "menu",
    {
      en: "Menu",
      de: "Men\xFC",
      ru: "\u041C\u0435\u043D\u044E",
      pt: "Menu",
      nl: "Menu",
      fr: "Menu",
      it: "Menu",
      es: "Men\xFA",
      pl: "Menu",
      uk: "\u041C\u0435\u043D\u044E",
      "zh-cn": "\u83DC\u5355"
    },
    "button",
    KEY.MENU
  ],
  [
    "playPause",
    {
      en: "Play/Pause",
      de: "Wiedergabe/Pause",
      ru: "\u0412\u043E\u0441\u043F\u0440\u043E\u0438\u0437\u0432\u0435\u0434\u0435\u043D\u0438\u0435/\u043F\u0430\u0443\u0437\u0430",
      pt: "Reproduzir/Pausa",
      nl: "Afspelen/Pauze",
      fr: "Lecture/Pause",
      it: "Riproduci/Pausa",
      es: "Reproducir/Pausa",
      pl: "Odtwarzaj/Pauza",
      uk: "\u0412\u0456\u0434\u0442\u0432\u043E\u0440\u0435\u043D\u043D\u044F/\u043F\u0430\u0443\u0437\u0430",
      "zh-cn": "\u64AD\u653E/\u6682\u505C"
    },
    "button.pause",
    KEY.PAUSE
  ],
  [
    "rewind",
    {
      en: "Rewind",
      de: "Zur\xFCckspulen",
      ru: "\u041F\u0435\u0440\u0435\u043C\u043E\u0442\u043A\u0430 \u043D\u0430\u0437\u0430\u0434",
      pt: "Retroceder",
      nl: "Terugspoelen",
      fr: "Retour rapide",
      it: "Riavvolgi",
      es: "Rebobinar",
      pl: "Przewi\u0144 do ty\u0142u",
      uk: "\u041F\u0435\u0440\u0435\u043C\u043E\u0442\u0443\u0432\u0430\u043D\u043D\u044F \u043D\u0430\u0437\u0430\u0434",
      "zh-cn": "\u5012\u5E26"
    },
    "button.fastreverse",
    KEY.REW
  ],
  [
    "forward",
    {
      en: "Fast forward",
      de: "Vorspulen",
      ru: "\u041F\u0435\u0440\u0435\u043C\u043E\u0442\u043A\u0430 \u0432\u043F\u0435\u0440\u0451\u0434",
      pt: "Avan\xE7ar",
      nl: "Vooruitspoelen",
      fr: "Avance rapide",
      it: "Avanti veloce",
      es: "Avance r\xE1pido",
      pl: "Przewi\u0144 do przodu",
      uk: "\u041F\u0435\u0440\u0435\u043C\u043E\u0442\u0443\u0432\u0430\u043D\u043D\u044F \u0432\u043F\u0435\u0440\u0435\u0434",
      "zh-cn": "\u5FEB\u8FDB"
    },
    "button.fastforward",
    KEY.FWD
  ],
  [
    "red",
    {
      en: "Red",
      de: "Rot",
      ru: "\u041A\u0440\u0430\u0441\u043D\u044B\u0439",
      pt: "Vermelho",
      nl: "Rood",
      fr: "Rouge",
      it: "Rosso",
      es: "Rojo",
      pl: "Czerwony",
      uk: "\u0427\u0435\u0440\u0432\u043E\u043D\u0438\u0439",
      "zh-cn": "\u7EA2"
    },
    "button",
    KEY.RED
  ],
  [
    "green",
    {
      en: "Green",
      de: "Gr\xFCn",
      ru: "\u0417\u0435\u043B\u0451\u043D\u044B\u0439",
      pt: "Verde",
      nl: "Groen",
      fr: "Vert",
      it: "Verde",
      es: "Verde",
      pl: "Zielony",
      uk: "\u0417\u0435\u043B\u0435\u043D\u0438\u0439",
      "zh-cn": "\u7EFF"
    },
    "button",
    KEY.GREEN
  ],
  [
    "yellow",
    {
      en: "Yellow",
      de: "Gelb",
      ru: "\u0416\u0451\u043B\u0442\u044B\u0439",
      pt: "Amarelo",
      nl: "Geel",
      fr: "Jaune",
      it: "Giallo",
      es: "Amarillo",
      pl: "\u017B\xF3\u0142ty",
      uk: "\u0416\u043E\u0432\u0442\u0438\u0439",
      "zh-cn": "\u9EC4"
    },
    "button",
    KEY.YELLOW
  ],
  [
    "blue",
    {
      en: "Blue",
      de: "Blau",
      ru: "\u0421\u0438\u043D\u0438\u0439",
      pt: "Azul",
      nl: "Blauw",
      fr: "Bleu",
      it: "Blu",
      es: "Azul",
      pl: "Niebieski",
      uk: "\u0421\u0438\u043D\u0456\u0439",
      "zh-cn": "\u84DD"
    },
    "button",
    KEY.BLUE
  ]
];
function buildRemote(hubId) {
  const r = `${(0, import_naming.hubSegment)(hubId)}.remote`;
  const objects = [channel(r, T.remote)];
  for (const [id, name, role, code] of REMOTE_KEYS) {
    const spec = state(
      `${r}.${id}`,
      { name, type: "boolean", role, read: false, write: true },
      { buttonCode: code },
      id === "volumeUp" || id === "volumeDown" ? { kind: "key", hubId, code, volumeStep: true } : { kind: "key", hubId, code }
    );
    objects.push(spec);
  }
  objects.push(
    state(
      `${r}.volume`,
      {
        name: T.volume,
        type: "number",
        role: "level.volume",
        write: true,
        min: 0,
        max: 100,
        unit: "%",
        def: VOLUME_REST
      },
      {},
      { kind: "volume", hubId }
    )
  );
  objects.push(
    state(
      `${r}.mute`,
      { name: T.mute, type: "boolean", role: "button", read: false, write: true },
      { buttonCode: KEY.MUTE },
      { kind: "mute", hubId }
    )
  );
  return objects;
}
function buildHubBase(hubId, hubName) {
  const h = (0, import_naming.hubSegment)(hubId);
  return [
    { id: h, obj: { type: "device", common: { name: hubName || hubId }, native: { hubId } } },
    channel(`${h}.info`, T.info),
    state(`${h}.info.connected`, { name: T.connected, type: "boolean", role: "indicator.reachable" }),
    state(`${h}.info.unreachable`, {
      name: T.unreachable,
      type: "boolean",
      role: "indicator.maintenance.unreach"
    }),
    state(`${h}.info.mode`, {
      name: T.mode,
      type: "string",
      role: "text",
      states: { control: "control", observe: "observe", disconnected: "disconnected" }
    }),
    state(`${h}.info.controllable`, { name: T.controllable, type: "boolean", role: "indicator" }),
    state(`${h}.info.appConnected`, { name: T.appConnected, type: "boolean", role: "indicator" }),
    state(`${h}.info.catalogReady`, { name: T.catalogReady, type: "boolean", role: "indicator" }),
    state(`${h}.info.model`, { name: T.model, type: "string", role: "info.model" }),
    state(`${h}.info.firmware`, { name: T.firmware, type: "string", role: "info.firmware" }),
    state(`${h}.info.name`, { name: T.hubName, type: "string", role: "info.name" }),
    state(`${h}.currentActivity`, { name: T.currentActivity, type: "string", role: "text" }),
    state(
      `${h}.currentActivityId`,
      { name: T.currentActivityId, type: "number", role: "level", write: true },
      {},
      { kind: "currentActivityId", hubId }
    ),
    button(`${h}.allOff`, T.allOff, {}, { kind: "allOff", hubId }),
    button(`${h}.findRemote`, T.findRemote, {}, { kind: "findRemote", hubId }),
    button(`${h}.refresh`, T.refresh, {}, { kind: "refresh", hubId }),
    channel(`${h}.lastPress`, T.lastPress),
    state(`${h}.lastPress.label`, { name: T.pressLabel, type: "string", role: "text" }),
    state(`${h}.lastPress.slot`, { name: T.pressSlot, type: "number", role: "value" }),
    state(`${h}.lastPress.pressType`, { name: T.pressType, type: "string", role: "text" }),
    state(`${h}.lastPress.deviceKey`, { name: T.pressDeviceKey, type: "string", role: "text" }),
    state(`${h}.lastPress.deviceId`, { name: T.pressDeviceId, type: "number", role: "value" }),
    state(`${h}.lastPress.commandId`, { name: T.pressCommandId, type: "number", role: "value" }),
    state(`${h}.lastPress.time`, { name: T.pressTime, type: "number", role: "date" }),
    state(`${h}.lastPress.json`, { name: T.pressJson, type: "string", role: "json" }),
    folder(`${h}.activities`, T.activities),
    folder(`${h}.devices`, T.devices),
    ...buildRemote(hubId)
  ];
}
function buildHubTree(catalog, existing = []) {
  const existingIds = new Set(existing);
  const spelling = new Map(existing.map((id) => [id.toLowerCase(), id]));
  const idBelow = (parent, segment) => {
    const id = `${parent}.${segment}`;
    const other = existingIds.has(id) ? void 0 : spelling.get(id.toLowerCase());
    return other ? `${parent}${other.substring(parent.length)}` : id;
  };
  const { hubId } = catalog;
  const h = (0, import_naming.hubSegment)(hubId);
  const objects = buildHubBase(hubId, catalog.hubName);
  const completePrefixes = [];
  const unknownPrefixes = [];
  const commandsKnown = !!catalog.devices && catalog.devices.every((device) => catalog.commands.get(device.device_id));
  if (catalog.activities) {
    completePrefixes.push(`${h}.activities`);
    const keys = (0, import_naming.uniqueSegments)(
      catalog.activities,
      (a) => a.name,
      (a) => a.activity_id,
      "activity_"
    );
    for (const activity of catalog.activities) {
      const a = idBelow(`${h}.activities`, keys.get(activity));
      const id = activity.activity_id;
      objects.push(channel(a, activity.name, { activityId: id }));
      objects.push(
        state(
          `${a}.active`,
          { name: T.active, type: "boolean", role: "switch", write: true },
          { activityId: id },
          { kind: "activity", hubId, activityId: id }
        )
      );
      objects.push(
        button(
          `${a}.start`,
          T.startActivity,
          { activityId: id },
          { kind: "startActivity", hubId, activityId: id }
        )
      );
      const macros = catalog.macros.get(id);
      const favorites = catalog.favorites.get(id);
      if (!macros) {
        unknownPrefixes.push(`${a}.macros`);
      }
      if (!favorites) {
        unknownPrefixes.push(`${a}.favorites`);
      }
      if (macros) {
        completePrefixes.push(`${a}.macros`);
        objects.push(channel(`${a}.macros`, T.macros));
        const mk = (0, import_naming.uniqueSegments)(
          macros,
          (m) => m.label,
          (m) => m.command_id,
          "macro_"
        );
        for (const macro of macros) {
          objects.push(
            button(
              idBelow(`${a}.macros`, mk.get(macro)),
              macro.label || `Macro ${macro.command_id}`,
              { entityId: id, commandId: macro.command_id },
              { kind: "send", hubId, entityId: id, commandId: macro.command_id }
            )
          );
        }
      }
      if (favorites) {
        (commandsKnown ? completePrefixes : unknownPrefixes).push(`${a}.favorites`);
        objects.push(channel(`${a}.favorites`, T.favorites));
        const fk = (0, import_naming.uniqueSegments)(
          favorites,
          (f) => f.label,
          (f) => `${f.device_id}_${f.command_id}`,
          "favorite_"
        );
        for (const favorite of favorites) {
          objects.push(
            button(
              idBelow(`${a}.favorites`, fk.get(favorite)),
              favorite.label || `Favorite ${favorite.command_id}`,
              { entityId: favorite.device_id, commandId: favorite.command_id },
              { kind: "send", hubId, entityId: favorite.device_id, commandId: favorite.command_id }
            )
          );
        }
      }
    }
  }
  if (catalog.devices) {
    completePrefixes.push(`${h}.devices`);
    const keys = (0, import_naming.uniqueSegments)(
      catalog.devices,
      (d) => d.name,
      (d) => d.device_id,
      "device_"
    );
    for (const device of catalog.devices) {
      const d = idBelow(`${h}.devices`, keys.get(device));
      const id = device.device_id;
      const controllable = (0, import_api.hasPowerControl)(device);
      objects.push(
        channel(d, device.name, {
          deviceId: id,
          brand: device.brand,
          deviceClass: device.device_class
        })
      );
      const power = state(
        `${d}.power`,
        {
          name: T.power,
          type: "boolean",
          role: controllable ? "switch.power" : "indicator",
          write: controllable
        },
        { deviceId: id, powerControl: controllable },
        { kind: "power", hubId, deviceId: id, controllable }
      );
      objects.push(power);
      const commands = catalog.commands.get(id);
      if (!commands) {
        unknownPrefixes.push(`${d}.commands`);
      }
      if (commands) {
        completePrefixes.push(`${d}.commands`);
        objects.push(channel(`${d}.commands`, T.commands));
        const ck = (0, import_naming.uniqueSegments)(
          commands,
          (c) => c.label,
          (c) => c.command_id,
          "command_"
        );
        for (const command of commands) {
          objects.push(
            button(
              idBelow(`${d}.commands`, ck.get(command)),
              command.label || `Command ${command.command_id}`,
              { entityId: id, commandId: command.command_id },
              { kind: "send", hubId, entityId: id, commandId: command.command_id }
            )
          );
        }
      }
    }
  }
  return { hubKey: h, objects, completePrefixes, unknownPrefixes };
}
function obsoleteIds(existing, tree) {
  const wanted = new Set(tree.objects.map((o) => o.id));
  const under = (id, prefix) => id === prefix || id.startsWith(`${prefix}.`);
  return existing.filter(
    (id) => !wanted.has(id) && tree.completePrefixes.some((prefix) => id.startsWith(`${prefix}.`)) && !tree.unknownPrefixes.some((prefix) => under(id, prefix))
  );
}
function hasCustomSettings(obj) {
  var _a;
  const custom = (_a = obj == null ? void 0 : obj.common) == null ? void 0 : _a.custom;
  return !!custom && Object.values(custom).some((settings) => settings != null);
}
function splitObsolete(obsolete, getObject) {
  const custom = obsolete.filter((id) => hasCustomSettings(getObject(id)));
  const isKept = (id) => custom.some((kept) => kept === id || kept.startsWith(`${id}.`));
  return {
    remove: obsolete.filter((id) => !isKept(id)).sort((a, b) => b.length - a.length),
    keep: obsolete.filter(isKept),
    custom
  };
}
function objectUpdate(current, wanted) {
  var _a, _b, _c, _d;
  const update = {};
  const cur = current.common;
  const want = wanted.common;
  for (const key of ["name", "role", "type", "read", "write", "states", "def", "min", "max", "unit"]) {
    if (key === "name" && typeof want.name !== "string") {
      continue;
    }
    if (key in want && JSON.stringify(cur[key]) !== JSON.stringify(want[key])) {
      update.common = { ...(_a = update.common) != null ? _a : {}, [key]: want[key] };
    }
  }
  for (const [key, value] of Object.entries((_b = wanted.native) != null ? _b : {})) {
    if (JSON.stringify((_c = current.native) == null ? void 0 : _c[key]) !== JSON.stringify(value)) {
      update.native = { ...(_d = update.native) != null ? _d : {}, [key]: value };
    }
  }
  return update;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  KEY,
  VOLUME_REST,
  buildHubBase,
  buildHubTree,
  objectUpdate,
  obsoleteIds,
  splitObsolete
});
//# sourceMappingURL=tree.js.map
