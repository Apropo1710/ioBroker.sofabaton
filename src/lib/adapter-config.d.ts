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
			/** Device power poll interval in seconds, 0 = off */
			powerPollInterval: number;
			/** Offer activities to Alexa */
			alexaActivities: boolean;
			/** Offer device power to Alexa */
			alexaDevices: boolean;
			/** Offer the remote volume control to Alexa */
			alexaRemote: boolean;
			/** Alexa name of the volume control, empty = "Fernseher"/"TV" */
			alexaRemoteName: string;
			/** Volume button presses per 10 % change */
			volumeSteps: number;
			/** Excluded keys `<hubId>:a<id>` / `<hubId>:d<id>` */
			alexaExcluded: string[];
		}
	}
}

export {};
