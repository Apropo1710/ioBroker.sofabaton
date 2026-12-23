/**
 * Builds the desired ioBroker object tree of one hub from its catalog.
 *
 * Pure function: no adapter access, so the structure is unit tested.
 */

import type { Activity, Command, Device, Favorite, Macro } from "./api";
import { hasPowerControl } from "./api";
import { hubSegment, uniqueSegments } from "./naming";

/** What writing a state does. */
export type Action =
	| { kind: "activity"; hubId: string; activityId: number }
	| { kind: "startActivity"; hubId: string; activityId: number }
	| { kind: "send"; hubId: string; entityId: number; commandId: number }
	| { kind: "power"; hubId: string; deviceId: number; controllable: boolean }
	| { kind: "key"; hubId: string; code: number; volumeStep?: boolean }
	| { kind: "volume"; hubId: string }
	| { kind: "mute"; hubId: string }
	| { kind: "currentActivityId"; hubId: string }
	| { kind: "allOff"; hubId: string }
	| { kind: "findRemote"; hubId: string }
	| { kind: "refresh"; hubId: string };

/** Hub button codes (shared by X1, X1S and X2), sent to the running activity. */
export const KEY = {
	UP: 0xae,
	LEFT: 0xaf,
	OK: 0xb0,
	RIGHT: 0xb1,
	DOWN: 0xb2,
	BACK: 0xb3,
	HOME: 0xb4,
	MENU: 0xb5,
	VOL_UP: 0xb6,
	CH_UP: 0xb7,
	MUTE: 0xb8,
	VOL_DOWN: 0xb9,
	CH_DOWN: 0xba,
	REW: 0xbb,
	PAUSE: 0xbc,
	FWD: 0xbd,
	RED: 0xbe,
	GREEN: 0xbf,
	YELLOW: 0xc0,
	BLUE: 0xc1,
} as const;

/** Value the virtual volume level returns to after each change. */
export const VOLUME_REST = 50;

export interface ObjectSpec {
	/** ID relative to the adapter namespace. */
	id: string;
	obj: ioBroker.SettableObject;
	action?: Action;
}

export interface HubCatalog {
	hubId: string;
	hubName: string;
	/** null: not read (keep what exists) */
	activities: Activity[] | null;
	devices: Device[] | null;
	commands: Map<number, Command[] | null>;
	macros: Map<number, Macro[] | null>;
	favorites: Map<number, Favorite[] | null>;
}

export interface HubTree {
	hubKey: string;
	objects: ObjectSpec[];
	/**
	 * Relative ID prefixes whose children are completely known. Existing
	 * objects below them that are not in `objects` are obsolete.
	 */
	completePrefixes: string[];
	/** Relative ID prefixes that were not read this time; their children are kept. */
	unknownPrefixes: string[];
}

type Name = ioBroker.StringOrTranslated;

const T = {
	info: {
		en: "Hub information",
		de: "Hub-Informationen",
		ru: "Информация о хабе",
		pt: "Informações do hub",
		nl: "Hubinformatie",
		fr: "Informations sur le hub",
		it: "Informazioni sull'hub",
		es: "Información del hub",
		pl: "Informacje o hubie",
		uk: "Інформація про хаб",
		"zh-cn": "集线器信息",
	},
	connected: {
		en: "Hub connected to the server",
		de: "Hub mit dem Server verbunden",
		ru: "Хаб подключён к серверу",
		pt: "Hub ligado ao servidor",
		nl: "Hub verbonden met de server",
		fr: "Hub connecté au serveur",
		it: "Hub collegato al server",
		es: "Hub conectado al servidor",
		pl: "Hub połączony z serwerem",
		uk: "Хаб підключено до сервера",
		"zh-cn": "集线器已连接到服务器",
	},
	unreachable: {
		en: "Hub not reachable",
		de: "Hub nicht erreichbar",
		ru: "Хаб недоступен",
		pt: "Hub inacessível",
		nl: "Hub niet bereikbaar",
		fr: "Hub injoignable",
		it: "Hub non raggiungibile",
		es: "Hub no accesible",
		pl: "Hub nieosiągalny",
		uk: "Хаб недоступний",
		"zh-cn": "集线器无法访问",
	},
	mode: {
		en: "Connection mode (control, observe, disconnected)",
		de: "Verbindungsmodus (control, observe, disconnected)",
		ru: "Режим подключения (control, observe, disconnected)",
		pt: "Modo de ligação (control, observe, disconnected)",
		nl: "Verbindingsmodus (control, observe, disconnected)",
		fr: "Mode de connexion (control, observe, disconnected)",
		it: "Modalità di connessione (control, observe, disconnected)",
		es: "Modo de conexión (control, observe, disconnected)",
		pl: "Tryb połączenia (control, observe, disconnected)",
		uk: "Режим підключення (control, observe, disconnected)",
		"zh-cn": "连接模式 (control, observe, disconnected)",
	},
	controllable: {
		en: "Hub accepts commands",
		de: "Hub nimmt Befehle an",
		ru: "Хаб принимает команды",
		pt: "O hub aceita comandos",
		nl: "Hub accepteert commando's",
		fr: "Le hub accepte les commandes",
		it: "L'hub accetta comandi",
		es: "El hub acepta comandos",
		pl: "Hub przyjmuje polecenia",
		uk: "Хаб приймає команди",
		"zh-cn": "集线器接受命令",
	},
	appConnected: {
		en: "Sofabaton app connected through the server",
		de: "Sofabaton-App über den Server verbunden",
		ru: "Приложение Sofabaton подключено через сервер",
		pt: "Aplicação Sofabaton ligada através do servidor",
		nl: "Sofabaton-app verbonden via de server",
		fr: "Application Sofabaton connectée via le serveur",
		it: "App Sofabaton collegata tramite il server",
		es: "App Sofabaton conectada a través del servidor",
		pl: "Aplikacja Sofabaton połączona przez serwer",
		uk: "Застосунок Sofabaton підключено через сервер",
		"zh-cn": "Sofabaton 应用已通过服务器连接",
	},
	catalogReady: {
		en: "Hub data loaded",
		de: "Hub-Daten geladen",
		ru: "Данные хаба загружены",
		pt: "Dados do hub carregados",
		nl: "Hubgegevens geladen",
		fr: "Données du hub chargées",
		it: "Dati dell'hub caricati",
		es: "Datos del hub cargados",
		pl: "Dane huba wczytane",
		uk: "Дані хаба завантажено",
		"zh-cn": "集线器数据已加载",
	},
	model: {
		en: "Model",
		de: "Modell",
		ru: "Модель",
		pt: "Modelo",
		nl: "Model",
		fr: "Modèle",
		it: "Modello",
		es: "Modelo",
		pl: "Model",
		uk: "Модель",
		"zh-cn": "型号",
	},
	firmware: {
		en: "Firmware version",
		de: "Firmware-Version",
		ru: "Версия прошивки",
		pt: "Versão do firmware",
		nl: "Firmwareversie",
		fr: "Version du firmware",
		it: "Versione del firmware",
		es: "Versión del firmware",
		pl: "Wersja firmware",
		uk: "Версія прошивки",
		"zh-cn": "固件版本",
	},
	hubName: {
		en: "Hub name",
		de: "Hub-Name",
		ru: "Имя хаба",
		pt: "Nome do hub",
		nl: "Hubnaam",
		fr: "Nom du hub",
		it: "Nome dell'hub",
		es: "Nombre del hub",
		pl: "Nazwa huba",
		uk: "Назва хаба",
		"zh-cn": "集线器名称",
	},
	currentActivity: {
		en: "Current activity",
		de: "Aktuelle Aktivität",
		ru: "Текущая активность",
		pt: "Atividade atual",
		nl: "Huidige activiteit",
		fr: "Activité en cours",
		it: "Attività corrente",
		es: "Actividad actual",
		pl: "Bieżąca aktywność",
		uk: "Поточна активність",
		"zh-cn": "当前活动",
	},
	currentActivityId: {
		en: "Current activity ID (0 = off), writable",
		de: "ID der aktuellen Aktivität (0 = aus), schreibbar",
		ru: "ID текущей активности (0 = выкл.), доступно для записи",
		pt: "ID da atividade atual (0 = desligada), gravável",
		nl: "ID van de huidige activiteit (0 = uit), beschrijfbaar",
		fr: "ID de l'activité en cours (0 = arrêt), modifiable",
		it: "ID dell'attività corrente (0 = spenta), scrivibile",
		es: "ID de la actividad actual (0 = apagada), escribible",
		pl: "ID bieżącej aktywności (0 = wył.), z możliwością zapisu",
		uk: "ID поточної активності (0 = вимкнено), доступно для запису",
		"zh-cn": "当前活动 ID (0 = 关闭),可写",
	},
	allOff: {
		en: "Stop the current activity",
		de: "Aktuelle Aktivität beenden",
		ru: "Остановить текущую активность",
		pt: "Terminar a atividade atual",
		nl: "Huidige activiteit stoppen",
		fr: "Arrêter l'activité en cours",
		it: "Termina l'attività corrente",
		es: "Detener la actividad actual",
		pl: "Zakończ bieżącą aktywność",
		uk: "Зупинити поточну активність",
		"zh-cn": "停止当前活动",
	},
	findRemote: {
		en: "Find the remote (beep)",
		de: "Fernbedienung suchen (Piepton)",
		ru: "Найти пульт (звуковой сигнал)",
		pt: "Encontrar o comando (sinal sonoro)",
		nl: "Afstandsbediening zoeken (pieptoon)",
		fr: "Retrouver la télécommande (bip)",
		it: "Trova il telecomando (segnale acustico)",
		es: "Buscar el mando (pitido)",
		pl: "Znajdź pilota (sygnał dźwiękowy)",
		uk: "Знайти пульт (звуковий сигнал)",
		"zh-cn": "查找遥控器(蜂鸣)",
	},
	refresh: {
		en: "Reload hub data",
		de: "Hub-Daten neu laden",
		ru: "Перезагрузить данные хаба",
		pt: "Recarregar dados do hub",
		nl: "Hubgegevens opnieuw laden",
		fr: "Recharger les données du hub",
		it: "Ricarica i dati dell'hub",
		es: "Recargar datos del hub",
		pl: "Wczytaj ponownie dane huba",
		uk: "Перезавантажити дані хаба",
		"zh-cn": "重新加载集线器数据",
	},
	lastPress: {
		en: "Last Wifi command press",
		de: "Letzter Tastendruck (Wifi Commands)",
		ru: "Последнее нажатие (Wifi Commands)",
		pt: "Último toque (Wifi Commands)",
		nl: "Laatste toetsdruk (Wifi Commands)",
		fr: "Dernier appui (Wifi Commands)",
		it: "Ultima pressione (Wifi Commands)",
		es: "Última pulsación (Wifi Commands)",
		pl: "Ostatnie naciśnięcie (Wifi Commands)",
		uk: "Останнє натискання (Wifi Commands)",
		"zh-cn": "最近一次按键 (Wifi Commands)",
	},
	pressLabel: {
		en: "Label",
		de: "Bezeichnung",
		ru: "Название",
		pt: "Designação",
		nl: "Label",
		fr: "Libellé",
		it: "Etichetta",
		es: "Etiqueta",
		pl: "Etykieta",
		uk: "Назва",
		"zh-cn": "标签",
	},
	pressSlot: {
		en: "Slot",
		de: "Platz",
		ru: "Слот",
		pt: "Posição",
		nl: "Slot",
		fr: "Emplacement",
		it: "Slot",
		es: "Posición",
		pl: "Pozycja",
		uk: "Слот",
		"zh-cn": "位置",
	},
	pressType: {
		en: "Press type (short, long)",
		de: "Art (short, long)",
		ru: "Тип нажатия (short, long)",
		pt: "Tipo de toque (short, long)",
		nl: "Type druk (short, long)",
		fr: "Type d'appui (short, long)",
		it: "Tipo di pressione (short, long)",
		es: "Tipo de pulsación (short, long)",
		pl: "Rodzaj naciśnięcia (short, long)",
		uk: "Тип натискання (short, long)",
		"zh-cn": "按键类型 (short, long)",
	},
	pressDeviceKey: {
		en: "Wifi device key",
		de: "Schlüssel des Wifi-Geräts",
		ru: "Ключ Wifi-устройства",
		pt: "Chave do dispositivo Wifi",
		nl: "Sleutel van het Wifi-apparaat",
		fr: "Clé de l'appareil Wifi",
		it: "Chiave del dispositivo Wifi",
		es: "Clave del dispositivo Wifi",
		pl: "Klucz urządzenia Wifi",
		uk: "Ключ пристрою Wifi",
		"zh-cn": "Wifi 设备密钥",
	},
	pressDeviceId: {
		en: "Hub device ID",
		de: "Geräte-ID im Hub",
		ru: "ID устройства в хабе",
		pt: "ID do dispositivo no hub",
		nl: "Apparaat-ID in de hub",
		fr: "ID de l'appareil dans le hub",
		it: "ID del dispositivo nell'hub",
		es: "ID del dispositivo en el hub",
		pl: "ID urządzenia w hubie",
		uk: "ID пристрою в хабі",
		"zh-cn": "集线器中的设备 ID",
	},
	pressCommandId: {
		en: "Command ID",
		de: "Befehls-ID",
		ru: "ID команды",
		pt: "ID do comando",
		nl: "Commando-ID",
		fr: "ID de la commande",
		it: "ID del comando",
		es: "ID del comando",
		pl: "ID polecenia",
		uk: "ID команди",
		"zh-cn": "命令 ID",
	},
	pressTime: {
		en: "Time of the press",
		de: "Zeitpunkt",
		ru: "Время нажатия",
		pt: "Hora do toque",
		nl: "Tijdstip van de druk",
		fr: "Heure de l'appui",
		it: "Ora della pressione",
		es: "Hora de la pulsación",
		pl: "Czas naciśnięcia",
		uk: "Час натискання",
		"zh-cn": "按键时间",
	},
	pressJson: {
		en: "Press event (JSON)",
		de: "Tastendruck (JSON)",
		ru: "Событие нажатия (JSON)",
		pt: "Evento de toque (JSON)",
		nl: "Toetsdrukgebeurtenis (JSON)",
		fr: "Événement d'appui (JSON)",
		it: "Evento di pressione (JSON)",
		es: "Evento de pulsación (JSON)",
		pl: "Zdarzenie naciśnięcia (JSON)",
		uk: "Подія натискання (JSON)",
		"zh-cn": "按键事件 (JSON)",
	},
	activities: {
		en: "Activities",
		de: "Aktivitäten",
		ru: "Активности",
		pt: "Atividades",
		nl: "Activiteiten",
		fr: "Activités",
		it: "Attività",
		es: "Actividades",
		pl: "Aktywności",
		uk: "Активності",
		"zh-cn": "活动",
	},
	devices: {
		en: "Devices",
		de: "Geräte",
		ru: "Устройства",
		pt: "Dispositivos",
		nl: "Apparaten",
		fr: "Appareils",
		it: "Dispositivi",
		es: "Dispositivos",
		pl: "Urządzenia",
		uk: "Пристрої",
		"zh-cn": "设备",
	},
	active: {
		en: "Activity running",
		de: "Aktivität läuft",
		ru: "Активность запущена",
		pt: "Atividade em execução",
		nl: "Activiteit actief",
		fr: "Activité en cours",
		it: "Attività in esecuzione",
		es: "Actividad en curso",
		pl: "Aktywność uruchomiona",
		uk: "Активність запущено",
		"zh-cn": "活动运行中",
	},
	startActivity: {
		en: "Start activity",
		de: "Aktivität starten",
		ru: "Запустить активность",
		pt: "Iniciar atividade",
		nl: "Activiteit starten",
		fr: "Démarrer l'activité",
		it: "Avvia attività",
		es: "Iniciar actividad",
		pl: "Uruchom aktywność",
		uk: "Запустити активність",
		"zh-cn": "启动活动",
	},
	macros: {
		en: "Macros",
		de: "Makros",
		ru: "Макросы",
		pt: "Macros",
		nl: "Macro's",
		fr: "Macros",
		it: "Macro",
		es: "Macros",
		pl: "Makra",
		uk: "Макроси",
		"zh-cn": "宏",
	},
	favorites: {
		en: "Favorites",
		de: "Favoriten",
		ru: "Избранное",
		pt: "Favoritos",
		nl: "Favorieten",
		fr: "Favoris",
		it: "Preferiti",
		es: "Favoritos",
		pl: "Ulubione",
		uk: "Обране",
		"zh-cn": "收藏",
	},
	power: {
		en: "Power",
		de: "Ein/Aus",
		ru: "Питание",
		pt: "Alimentação",
		nl: "Aan/uit",
		fr: "Marche/arrêt",
		it: "Accensione",
		es: "Encendido",
		pl: "Zasilanie",
		uk: "Живлення",
		"zh-cn": "电源",
	},
	commands: {
		en: "Commands",
		de: "Befehle",
		ru: "Команды",
		pt: "Comandos",
		nl: "Commando's",
		fr: "Commandes",
		it: "Comandi",
		es: "Comandos",
		pl: "Polecenia",
		uk: "Команди",
		"zh-cn": "命令",
	},
	remote: {
		en: "Remote buttons (running activity)",
		de: "Fernbedienungstasten (laufende Aktivität)",
		ru: "Кнопки пульта (текущая активность)",
		pt: "Botões do comando (atividade em execução)",
		nl: "Afstandsbedieningstoetsen (lopende activiteit)",
		fr: "Touches de la télécommande (activité en cours)",
		it: "Tasti del telecomando (attività in esecuzione)",
		es: "Botones del mando (actividad en curso)",
		pl: "Przyciski pilota (uruchomiona aktywność)",
		uk: "Кнопки пульта (поточна активність)",
		"zh-cn": "遥控器按键(运行中的活动)",
	},
	volume: {
		en: "Volume (relative: higher = volume up, lower = volume down)",
		de: "Lautstärke (relativ: höher = lauter, niedriger = leiser)",
		ru: "Громкость (относительная: выше = громче, ниже = тише)",
		pt: "Volume (relativo: mais alto = aumentar, mais baixo = diminuir)",
		nl: "Volume (relatief: hoger = harder, lager = zachter)",
		fr: "Volume (relatif : plus haut = plus fort, plus bas = moins fort)",
		it: "Volume (relativo: più alto = aumenta, più basso = diminuisce)",
		es: "Volumen (relativo: más alto = subir, más bajo = bajar)",
		pl: "Głośność (względna: wyżej = głośniej, niżej = ciszej)",
		uk: "Гучність (відносна: вище = гучніше, нижче = тихіше)",
		"zh-cn": "音量(相对值:更高 = 增大,更低 = 减小)",
	},
	mute: {
		en: "Mute (sends the mute button)",
		de: "Stumm (drückt die Stummtaste)",
		ru: "Без звука (нажимает кнопку отключения звука)",
		pt: "Silenciar (prime o botão de silêncio)",
		nl: "Dempen (drukt op de dempknop)",
		fr: "Muet (appuie sur la touche muet)",
		it: "Muto (preme il tasto muto)",
		es: "Silencio (pulsa la tecla de silencio)",
		pl: "Wyciszenie (naciska przycisk wyciszenia)",
		uk: "Без звуку (натискає кнопку вимкнення звуку)",
		"zh-cn": "静音(按下静音键)",
	},
} satisfies Record<string, Name>;

function channel(id: string, name: Name, native: Record<string, unknown> = {}): ObjectSpec {
	return { id, obj: { type: "channel", common: { name }, native } };
}

function folder(id: string, name: Name): ObjectSpec {
	return { id, obj: { type: "folder", common: { name }, native: {} } };
}

function state(
	id: string,
	common: Partial<ioBroker.StateCommon> & Pick<ioBroker.StateCommon, "name" | "type" | "role">,
	native: Record<string, unknown> = {},
	action?: Action,
): ObjectSpec {
	return {
		id,
		obj: {
			type: "state",
			common: { read: true, write: false, ...common },
			native,
		},
		action,
	};
}

function button(id: string, name: Name, native: Record<string, unknown>, action: Action): ObjectSpec {
	return state(id, { name, type: "boolean", role: "button", read: false, write: true }, native, action);
}

/** Buttons of `<hub>.remote`: id, name, role, code. */
const REMOTE_KEYS: [string, Name, string, number][] = [
	[
		"volumeUp",
		{
			en: "Volume up",
			de: "Lauter",
			ru: "Громче",
			pt: "Aumentar volume",
			nl: "Harder",
			fr: "Volume +",
			it: "Volume su",
			es: "Subir volumen",
			pl: "Głośniej",
			uk: "Гучніше",
			"zh-cn": "音量加",
		},
		"button.volume.up",
		KEY.VOL_UP,
	],
	[
		"volumeDown",
		{
			en: "Volume down",
			de: "Leiser",
			ru: "Тише",
			pt: "Diminuir volume",
			nl: "Zachter",
			fr: "Volume -",
			it: "Volume giù",
			es: "Bajar volumen",
			pl: "Ciszej",
			uk: "Тихіше",
			"zh-cn": "音量减",
		},
		"button.volume.down",
		KEY.VOL_DOWN,
	],
	[
		"channelUp",
		{
			en: "Channel up",
			de: "Kanal hoch",
			ru: "Канал вверх",
			pt: "Canal acima",
			nl: "Kanaal omhoog",
			fr: "Chaîne suivante",
			it: "Canale su",
			es: "Canal siguiente",
			pl: "Kanał w górę",
			uk: "Канал вгору",
			"zh-cn": "频道加",
		},
		"button",
		KEY.CH_UP,
	],
	[
		"channelDown",
		{
			en: "Channel down",
			de: "Kanal runter",
			ru: "Канал вниз",
			pt: "Canal abaixo",
			nl: "Kanaal omlaag",
			fr: "Chaîne précédente",
			it: "Canale giù",
			es: "Canal anterior",
			pl: "Kanał w dół",
			uk: "Канал вниз",
			"zh-cn": "频道减",
		},
		"button",
		KEY.CH_DOWN,
	],
	[
		"up",
		{
			en: "Up",
			de: "Hoch",
			ru: "Вверх",
			pt: "Cima",
			nl: "Omhoog",
			fr: "Haut",
			it: "Su",
			es: "Arriba",
			pl: "Góra",
			uk: "Вгору",
			"zh-cn": "上",
		},
		"button",
		KEY.UP,
	],
	[
		"down",
		{
			en: "Down",
			de: "Runter",
			ru: "Вниз",
			pt: "Baixo",
			nl: "Omlaag",
			fr: "Bas",
			it: "Giù",
			es: "Abajo",
			pl: "Dół",
			uk: "Вниз",
			"zh-cn": "下",
		},
		"button",
		KEY.DOWN,
	],
	[
		"left",
		{
			en: "Left",
			de: "Links",
			ru: "Влево",
			pt: "Esquerda",
			nl: "Links",
			fr: "Gauche",
			it: "Sinistra",
			es: "Izquierda",
			pl: "Lewo",
			uk: "Вліво",
			"zh-cn": "左",
		},
		"button",
		KEY.LEFT,
	],
	[
		"right",
		{
			en: "Right",
			de: "Rechts",
			ru: "Вправо",
			pt: "Direita",
			nl: "Rechts",
			fr: "Droite",
			it: "Destra",
			es: "Derecha",
			pl: "Prawo",
			uk: "Вправо",
			"zh-cn": "右",
		},
		"button",
		KEY.RIGHT,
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
			"zh-cn": "OK",
		},
		"button",
		KEY.OK,
	],
	[
		"back",
		{
			en: "Back",
			de: "Zurück",
			ru: "Назад",
			pt: "Voltar",
			nl: "Terug",
			fr: "Retour",
			it: "Indietro",
			es: "Atrás",
			pl: "Wstecz",
			uk: "Назад",
			"zh-cn": "返回",
		},
		"button",
		KEY.BACK,
	],
	[
		"home",
		{
			en: "Home",
			de: "Home",
			ru: "Домой",
			pt: "Início",
			nl: "Home",
			fr: "Accueil",
			it: "Home",
			es: "Inicio",
			pl: "Ekran główny",
			uk: "Додому",
			"zh-cn": "主页",
		},
		"button",
		KEY.HOME,
	],
	[
		"menu",
		{
			en: "Menu",
			de: "Menü",
			ru: "Меню",
			pt: "Menu",
			nl: "Menu",
			fr: "Menu",
			it: "Menu",
			es: "Menú",
			pl: "Menu",
			uk: "Меню",
			"zh-cn": "菜单",
		},
		"button",
		KEY.MENU,
	],
	[
		"playPause",
		{
			en: "Play/Pause",
			de: "Wiedergabe/Pause",
			ru: "Воспроизведение/пауза",
			pt: "Reproduzir/Pausa",
			nl: "Afspelen/Pauze",
			fr: "Lecture/Pause",
			it: "Riproduci/Pausa",
			es: "Reproducir/Pausa",
			pl: "Odtwarzaj/Pauza",
			uk: "Відтворення/пауза",
			"zh-cn": "播放/暂停",
		},
		"button.pause",
		KEY.PAUSE,
	],
	[
		"rewind",
		{
			en: "Rewind",
			de: "Zurückspulen",
			ru: "Перемотка назад",
			pt: "Retroceder",
			nl: "Terugspoelen",
			fr: "Retour rapide",
			it: "Riavvolgi",
			es: "Rebobinar",
			pl: "Przewiń do tyłu",
			uk: "Перемотування назад",
			"zh-cn": "倒带",
		},
		"button.fastreverse",
		KEY.REW,
	],
	[
		"forward",
		{
			en: "Fast forward",
			de: "Vorspulen",
			ru: "Перемотка вперёд",
			pt: "Avançar",
			nl: "Vooruitspoelen",
			fr: "Avance rapide",
			it: "Avanti veloce",
			es: "Avance rápido",
			pl: "Przewiń do przodu",
			uk: "Перемотування вперед",
			"zh-cn": "快进",
		},
		"button.fastforward",
		KEY.FWD,
	],
	[
		"red",
		{
			en: "Red",
			de: "Rot",
			ru: "Красный",
			pt: "Vermelho",
			nl: "Rood",
			fr: "Rouge",
			it: "Rosso",
			es: "Rojo",
			pl: "Czerwony",
			uk: "Червоний",
			"zh-cn": "红",
		},
		"button",
		KEY.RED,
	],
	[
		"green",
		{
			en: "Green",
			de: "Grün",
			ru: "Зелёный",
			pt: "Verde",
			nl: "Groen",
			fr: "Vert",
			it: "Verde",
			es: "Verde",
			pl: "Zielony",
			uk: "Зелений",
			"zh-cn": "绿",
		},
		"button",
		KEY.GREEN,
	],
	[
		"yellow",
		{
			en: "Yellow",
			de: "Gelb",
			ru: "Жёлтый",
			pt: "Amarelo",
			nl: "Geel",
			fr: "Jaune",
			it: "Giallo",
			es: "Amarillo",
			pl: "Żółty",
			uk: "Жовтий",
			"zh-cn": "黄",
		},
		"button",
		KEY.YELLOW,
	],
	[
		"blue",
		{
			en: "Blue",
			de: "Blau",
			ru: "Синий",
			pt: "Azul",
			nl: "Blauw",
			fr: "Bleu",
			it: "Blu",
			es: "Azul",
			pl: "Niebieski",
			uk: "Синій",
			"zh-cn": "蓝",
		},
		"button",
		KEY.BLUE,
	],
];

/**
 * Remote buttons that go to the running activity. Volume up/down press the
 * button several times, so one trigger (for example an Alexa scene the user
 * adds in the iot adapter) is a noticeable step.
 *
 * @param hubId - registered hub id
 */
function buildRemote(hubId: string): ObjectSpec[] {
	const r = `${hubSegment(hubId)}.remote`;
	const objects: ObjectSpec[] = [channel(r, T.remote)];
	for (const [id, name, role, code] of REMOTE_KEYS) {
		const spec = state(
			`${r}.${id}`,
			{ name, type: "boolean", role, read: false, write: true },
			{ buttonCode: code },
			id === "volumeUp" || id === "volumeDown"
				? { kind: "key", hubId, code, volumeStep: true }
				: { kind: "key", hubId, code },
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
				def: VOLUME_REST,
			},
			{},
			{ kind: "volume", hubId },
		),
	);
	objects.push(
		state(
			`${r}.mute`,
			{ name: T.mute, type: "boolean", role: "button", read: false, write: true },
			{ buttonCode: KEY.MUTE },
			{ kind: "mute", hubId },
		),
	);
	return objects;
}

/**
 * Objects that exist for every hub, independent of its catalog.
 *
 * @param hubId - registered hub id
 * @param hubName - display name
 */
export function buildHubBase(hubId: string, hubName: string): ObjectSpec[] {
	const h = hubSegment(hubId);
	return [
		{ id: h, obj: { type: "device", common: { name: hubName || hubId }, native: { hubId } } },
		channel(`${h}.info`, T.info),
		state(`${h}.info.connected`, { name: T.connected, type: "boolean", role: "indicator.reachable" }),
		state(`${h}.info.unreachable`, {
			name: T.unreachable,
			type: "boolean",
			role: "indicator.maintenance.unreach",
		}),
		state(`${h}.info.mode`, {
			name: T.mode,
			type: "string",
			role: "text",
			states: { control: "control", observe: "observe", disconnected: "disconnected" },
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
			{ kind: "currentActivityId", hubId },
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
		...buildRemote(hubId),
	];
}

/**
 * The complete desired tree of a hub.
 *
 * @param catalog - what was read from the server
 * @param existing - relative ids that exist already. A name that only changed its upper and lower case
 * keeps the existing id, because ids must not differ in case only.
 */
export function buildHubTree(catalog: HubCatalog, existing: string[] = []): HubTree {
	const existingIds = new Set(existing);
	const spelling = new Map(existing.map(id => [id.toLowerCase(), id]));
	const idBelow = (parent: string, segment: string | undefined): string => {
		const id = `${parent}.${segment}`;
		const other = existingIds.has(id) ? undefined : spelling.get(id.toLowerCase());
		return other ? `${parent}${other.substring(parent.length)}` : id;
	};

	const { hubId } = catalog;
	const h = hubSegment(hubId);
	const objects = buildHubBase(hubId, catalog.hubName);
	const completePrefixes: string[] = [];
	const unknownPrefixes: string[] = [];
	const commandsKnown = !!catalog.devices && catalog.devices.every(device => catalog.commands.get(device.device_id));

	if (catalog.activities) {
		completePrefixes.push(`${h}.activities`);
		const keys = uniqueSegments(
			catalog.activities,
			a => a.name,
			a => a.activity_id,
			"activity_",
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
					{ kind: "activity", hubId, activityId: id },
				),
			);
			// A button for Alexa scenes: the iot adapter only offers a scene for states with the role "button".
			objects.push(
				button(
					`${a}.start`,
					T.startActivity,
					{ activityId: id },
					{ kind: "startActivity", hubId, activityId: id },
				),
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
				const mk = uniqueSegments(
					macros,
					m => m.label,
					m => m.command_id,
					"macro_",
				);
				for (const macro of macros) {
					objects.push(
						button(
							idBelow(`${a}.macros`, mk.get(macro)),
							macro.label || `Macro ${macro.command_id}`,
							{ entityId: id, commandId: macro.command_id },
							{ kind: "send", hubId, entityId: id, commandId: macro.command_id },
						),
					);
				}
			}
			if (favorites) {
				// The server leaves out favorites whose command it does not know.
				(commandsKnown ? completePrefixes : unknownPrefixes).push(`${a}.favorites`);
				objects.push(channel(`${a}.favorites`, T.favorites));
				const fk = uniqueSegments(
					favorites,
					f => f.label,
					f => `${f.device_id}_${f.command_id}`,
					"favorite_",
				);
				for (const favorite of favorites) {
					objects.push(
						button(
							idBelow(`${a}.favorites`, fk.get(favorite)),
							favorite.label || `Favorite ${favorite.command_id}`,
							{ entityId: favorite.device_id, commandId: favorite.command_id },
							{ kind: "send", hubId, entityId: favorite.device_id, commandId: favorite.command_id },
						),
					);
				}
			}
		}
	}

	if (catalog.devices) {
		completePrefixes.push(`${h}.devices`);
		const keys = uniqueSegments(
			catalog.devices,
			d => d.name,
			d => d.device_id,
			"device_",
		);
		for (const device of catalog.devices) {
			const d = idBelow(`${h}.devices`, keys.get(device));
			const id = device.device_id;
			const controllable = hasPowerControl(device);
			objects.push(
				channel(d, device.name, {
					deviceId: id,
					brand: device.brand,
					deviceClass: device.device_class,
				}),
			);
			const power = state(
				`${d}.power`,
				{
					name: T.power,
					type: "boolean",
					role: controllable ? "switch.power" : "indicator",
					write: controllable,
				},
				{ deviceId: id, powerControl: controllable },
				{ kind: "power", hubId, deviceId: id, controllable },
			);
			objects.push(power);

			const commands = catalog.commands.get(id);
			if (!commands) {
				unknownPrefixes.push(`${d}.commands`);
			}
			if (commands) {
				completePrefixes.push(`${d}.commands`);
				objects.push(channel(`${d}.commands`, T.commands));
				const ck = uniqueSegments(
					commands,
					c => c.label,
					c => c.command_id,
					"command_",
				);
				for (const command of commands) {
					objects.push(
						button(
							idBelow(`${d}.commands`, ck.get(command)),
							command.label || `Command ${command.command_id}`,
							{ entityId: id, commandId: command.command_id },
							{ kind: "send", hubId, entityId: id, commandId: command.command_id },
						),
					);
				}
			}
		}
	}

	return { hubKey: h, objects, completePrefixes, unknownPrefixes };
}

/**
 * IDs below `completePrefixes` that exist but are no longer wanted.
 *
 * @param existing - relative IDs currently in the object DB for this hub
 * @param tree - desired tree
 */
export function obsoleteIds(existing: string[], tree: HubTree): string[] {
	const wanted = new Set(tree.objects.map(o => o.id));
	const under = (id: string, prefix: string): boolean => id === prefix || id.startsWith(`${prefix}.`);
	return existing.filter(
		id =>
			!wanted.has(id) &&
			tree.completePrefixes.some(prefix => id.startsWith(`${prefix}.`)) &&
			!tree.unknownPrefixes.some(prefix => under(id, prefix)),
	);
}

/**
 * Whether the user attached settings of other adapters (history, sql, ...) to an object.
 *
 * @param obj - existing object
 */
function hasCustomSettings(obj: ioBroker.Object | undefined): boolean {
	const custom = (obj?.common as { custom?: Record<string, unknown> | null } | undefined)?.custom;
	return !!custom && Object.values(custom).some(settings => settings != null);
}

/**
 * Split obsolete objects into those to delete and those to keep because they, or
 * objects below them, have custom settings.
 *
 * @param obsolete - ids that are no longer wanted
 * @param getObject - returns the existing object of an id
 * @returns `remove` (children first), `keep`, and `custom`: the kept ids that have the settings
 */
export function splitObsolete(
	obsolete: string[],
	getObject: (id: string) => ioBroker.Object | undefined,
): { remove: string[]; keep: string[]; custom: string[] } {
	const custom = obsolete.filter(id => hasCustomSettings(getObject(id)));
	const isKept = (id: string): boolean => custom.some(kept => kept === id || kept.startsWith(`${id}.`));
	return {
		remove: obsolete.filter(id => !isKept(id)).sort((a, b) => b.length - a.length),
		keep: obsolete.filter(isKept),
		custom,
	};
}

/**
 * Fields of `wanted` that differ from `current`.
 *
 * Names that come from the hub (plain strings) follow the hub. The fixed, translated names
 * are only set when an object is created, so a name changed by the user stays.
 *
 * @param current - existing object
 * @param wanted - desired object
 */
export function objectUpdate(
	current: ioBroker.Object,
	wanted: ioBroker.SettableObject,
): { common?: Record<string, unknown>; native?: Record<string, unknown> } {
	const update: { common?: Record<string, unknown>; native?: Record<string, unknown> } = {};
	const cur = current.common as unknown as Record<string, unknown>;
	const want = wanted.common as unknown as Record<string, unknown>;
	for (const key of ["name", "role", "type", "read", "write", "states", "def", "min", "max", "unit"]) {
		if (key === "name" && typeof want.name !== "string") {
			continue;
		}
		if (key in want && JSON.stringify(cur[key]) !== JSON.stringify(want[key])) {
			update.common = { ...(update.common ?? {}), [key]: want[key] };
		}
	}
	for (const [key, value] of Object.entries(wanted.native ?? {})) {
		if (JSON.stringify(current.native?.[key]) !== JSON.stringify(value)) {
			update.native = { ...(update.native ?? {}), [key]: value };
		}
	}
	return update;
}
