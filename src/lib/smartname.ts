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
	/** Name written, kept in `native.smartNameText` to follow later renames. */
	text?: string;
}

/**
 * Alexa type: SWITCH (on/off, shown as socket by the iot adapter) or button (scene).
 * "button" is the type-detector name; iot before 7.1.11 does not translate "SCENE_TRIGGER".
 */
export type SmartType = "SWITCH" | "button";

/** Types written by earlier adapter versions and their replacement. */
const REPLACED_TYPES: Record<string, SmartType> = { SCENE_TRIGGER: "button" };

/**
 * Smart name object for a state.
 *
 * @param name - name Alexa should use
 * @param language - system language of ioBroker
 * @param smartType - Alexa type
 */
export function smartNameFor(
	name: string,
	language: string,
	smartType: SmartType = "SWITCH",
): ioBroker.StateCommon["smartName"] {
	return { [language || "en"]: name, smartType };
}

/**
 * Decide whether a smart name needs to be written.
 *
 * @param current - common.smartName of the existing object
 * @param mark - native.smartNameSet of the existing object
 * @param wanted - whether the configuration wants a smart name
 * @param name - name to use
 * @param language - system language
 * @param smartType - Alexa type
 * @param written - name the adapter wrote last (`native.smartNameText`)
 */
export function decideSmartName(
	current: ioBroker.StateCommon["smartName"] | undefined | null,
	mark: SmartNameMark,
	wanted: boolean,
	name: string,
	language: string,
	smartType: SmartType = "SWITCH",
	written?: string,
): SmartNameChange | null {
	if (wanted) {
		if (current === undefined || current === null || (current === false && mark === "off")) {
			return { smartName: smartNameFor(name, language, smartType), mark: "on", text: name };
		}
		// Follow a rename (and replace an outdated type) only while the smart name still is the one the adapter wrote.
		const lang = language || "en";
		if (mark === "on" && written !== undefined && typeof current === "object") {
			const obj = current as Record<string, unknown>;
			const oldType = typeof obj.smartType === "string" ? obj.smartType : undefined;
			const typeOutdated = oldType !== undefined && REPLACED_TYPES[oldType] === smartType;
			if (obj[lang] === written && (written !== name || typeOutdated)) {
				return {
					smartName: {
						...obj,
						[lang]: name,
						...(typeOutdated ? { smartType } : {}),
					} as ioBroker.StateCommon["smartName"],
					mark: "on",
					text: name,
				};
			}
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
 * @param group - activities, devices or the remote of a hub
 * @param key - exclusion key
 * @param config - adapter configuration
 * @param config.alexaActivities - activities enabled
 * @param config.alexaDevices - device power enabled
 * @param config.alexaRemote - volume scenes enabled
 * @param config.alexaExcluded - excluded keys
 */
export function isAlexaWanted(
	group: "activities" | "devices" | "remote",
	key: string,
	config: {
		alexaActivities: boolean;
		alexaDevices: boolean;
		alexaRemote?: boolean;
		alexaExcluded: string[] | string | undefined;
	},
): boolean {
	const enabled =
		group === "activities"
			? config.alexaActivities
			: group === "devices"
				? config.alexaDevices
				: config.alexaRemote !== false;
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

const SUFFIX: Record<"devices" | "remote", Record<string, string>> = {
	devices: { de: "Gerät", en: "device" },
	remote: { de: "Fernbedienung", en: "remote" },
};

/**
 * Alexa names without duplicates. The iot adapter merges states with the same
 * smart name into one Alexa device, so a device named like an activity
 * ("FireTV") gets a suffix ("FireTV Gerät"). Activities keep their names.
 *
 * @param candidates - smart name candidates of one hub; only wanted ones count
 * @param language - system language
 */
export function uniqueAlexaNames(
	candidates: { key: string; group: "activities" | "devices" | "remote"; name: string; wanted: boolean }[],
	language: string,
): Map<string, string> {
	const order = { activities: 0, devices: 1, remote: 2 };
	const taken = new Set<string>();
	const result = new Map<string, string>();
	const sorted = [...candidates].sort((a, b) => order[a.group] - order[b.group]);
	for (const candidate of sorted) {
		if (!candidate.wanted) {
			continue;
		}
		let name = candidate.name;
		if (taken.has(name.trim().toLowerCase()) && candidate.group !== "activities") {
			const suffix = SUFFIX[candidate.group][language] ?? SUFFIX[candidate.group].en;
			name = `${candidate.name} ${suffix}`;
		}
		for (let n = 2; taken.has(name.trim().toLowerCase()); n++) {
			name = `${candidate.name} ${n}`;
		}
		taken.add(name.trim().toLowerCase());
		result.set(candidate.key, name);
	}
	return result;
}
