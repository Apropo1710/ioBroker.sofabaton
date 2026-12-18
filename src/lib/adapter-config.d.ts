// This file extends the AdapterConfig type from "@iobroker/types"

declare global {
	namespace ioBroker {
		interface AdapterConfig {
			/** Server base URL, e.g. http://192.168.1.10:8480 */
			serverUrl: string;
			/** Optional API token (sbx_...) */
			token: string;
			/** First reconnect delay in seconds */
			reconnectInterval: number;
			legacySmartNamesRemoved: boolean;
			/** Device power poll interval in seconds, 0 = off */
			powerPollInterval: number;
			/** Volume button presses per 10 % change */
			volumeSteps: number;
		}
	}
}

export {};
