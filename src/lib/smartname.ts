/**
 * Smart names (Alexa/Google via the iot adapter) for activities and device power.
 *
 * The adapter only touches smart names it wrote itself. `native.smartNameSet`
 * remembers what it wrote last ("on" or "off"); a smart name changed or removed
 * by the user in the iot adapter is left alone.
 */

export type SmartNameMark = "on" | "off" | undefined;

export interface SmartNameChange {
	smartName: ioBroker.StateCommon["smartName"];
	mark: "on" | "off";
}

/**
 * Smart name object for a state.
 *
 * @param name - name Alexa should use
 * @param language - system language of ioBroker
 */
export function smartNameFor(name: string, language: string): ioBroker.StateCommon["smartName"] {
	return { [language || "en"]: name, smartType: "SWITCH" };
}

/**
 * Decide whether a smart name needs to be written.
 *
 * @param current - common.smartName of the existing object
 * @param mark - native.smartNameSet of the existing object
 * @param wanted - whether the configuration wants a smart name
 * @param name - name to use
 * @param language - system language
 */
export function decideSmartName(
	current: ioBroker.StateCommon["smartName"] | undefined | null,
	mark: SmartNameMark,
	wanted: boolean,
	name: string,
	language: string,
): SmartNameChange | null {
	if (wanted) {
		if (current === undefined || current === null || (current === false && mark === "off")) {
			return { smartName: smartNameFor(name, language), mark: "on" };
		}
		return null;
	}
	if (mark === "on" && current && typeof current === "object") {
		return { smartName: false, mark: "off" };
	}
	return null;
}

/**
 * Whether a candidate should be offered to Alexa.
 *
 * @param group - activities or devices
 * @param key - exclusion key
 * @param config - adapter configuration
 * @param config.alexaActivities - activities enabled
 * @param config.alexaDevices - device power enabled
 * @param config.alexaExcluded - excluded keys
 */
export function isAlexaWanted(
	group: "activities" | "devices",
	key: string,
	config: { alexaActivities: boolean; alexaDevices: boolean; alexaExcluded: string[] | string | undefined },
): boolean {
	const enabled = group === "activities" ? config.alexaActivities : config.alexaDevices;
	if (!enabled) {
		return false;
	}
	const excluded = Array.isArray(config.alexaExcluded)
		? config.alexaExcluded
		: typeof config.alexaExcluded === "string" && config.alexaExcluded
			? config.alexaExcluded.split(",")
			: [];
	return !excluded.map(entry => entry.trim()).includes(key);
}
