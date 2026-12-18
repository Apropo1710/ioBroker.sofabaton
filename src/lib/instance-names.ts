/**
 * Names of the objects that io-package.json creates for every instance. ioBroker does not
 * update objects that already exist, so the adapter extends them on every start.
 * Must match `instanceObjects` in io-package.json (checked by a test).
 */
export const INSTANCE_NAMES: Record<string, ioBroker.StringOrTranslated> = {
	info: {
		en: "Information",
		de: "Informationen",
		ru: "Информация",
		pt: "Informação",
		nl: "Informatie",
		fr: "Informations",
		it: "Informazioni",
		es: "Información",
		pl: "Informacje",
		uk: "Інформація",
		"zh-cn": "信息",
	},
	"info.connection": {
		en: "Connected to the Sofabaton X Server",
		de: "Mit dem Sofabaton X Server verbunden",
		ru: "Подключено к Sofabaton X Server",
		pt: "Ligado ao Sofabaton X Server",
		nl: "Verbonden met de Sofabaton X Server",
		fr: "Connecté au Sofabaton X Server",
		it: "Connesso al Sofabaton X Server",
		es: "Conectado al Sofabaton X Server",
		pl: "Połączono z Sofabaton X Server",
		uk: "Підключено до Sofabaton X Server",
		"zh-cn": "已连接到 Sofabaton X Server",
	},
};
