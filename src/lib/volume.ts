/**
 * Relative volume: the hub cannot set or read a volume level, it can only
 * press volume up, volume down and mute in the running activity.
 *
 * `remote.volume` is a virtual level. A higher value presses volume up, a lower
 * one volume down (`stepsPerTen` presses per 10), then the value returns to
 * VOLUME_REST. 0 presses mute (Alexa without a mute state); from 0, any higher
 * value presses mute again to unmute.
 */

import { KEY, VOLUME_REST } from "./tree";

/** Pause between repeated presses of the same button. */
export const KEY_REPEAT_MS = 400;

/** Volume 0 this soon after a mute write belongs to it (the iot adapter sets volume 0 on mute). */
export const MUTE_FOLLOW_MS = 3000;
/** Upper limit of button presses for one volume change. */
export const MAX_VOLUME_PRESSES = 20;

export interface VolumePlan {
	/** Button to press, null: nothing */
	code: number | null;
	presses: number;
	/** New value of the virtual level */
	rest: number;
	/** Level reached by the presses; the next value of the same movement (slider) continues from here */
	level: number;
}

/**
 * Decide which button to press for a volume write.
 *
 * @param previous - current virtual level
 * @param value - written value
 * @param sinceMuteMs - milliseconds since the last mute write
 * @param stepsPerTen - presses per 10 % change (1 to 10)
 */
export function planVolume(previous: number, value: number, sinceMuteMs: number, stepsPerTen: number): VolumePlan {
	const target = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : previous;
	if (target === 0 && sinceMuteMs < MUTE_FOLLOW_MS) {
		return { code: null, presses: 0, rest: VOLUME_REST, level: VOLUME_REST };
	}
	if (target === 0) {
		return previous === 0
			? { code: null, presses: 0, rest: 0, level: 0 }
			: { code: KEY.MUTE, presses: 1, rest: 0, level: 0 };
	}
	if (previous === 0) {
		return { code: KEY.MUTE, presses: 1, rest: VOLUME_REST, level: target };
	}
	const delta = target - previous;
	if (delta === 0) {
		return { code: null, presses: 0, rest: VOLUME_REST, level: target };
	}
	const presses = Math.min(MAX_VOLUME_PRESSES, Math.max(1, Math.round((Math.abs(delta) * stepsPerTen) / 10)));
	return { code: delta > 0 ? KEY.VOL_UP : KEY.VOL_DOWN, presses, rest: VOLUME_REST, level: target };
}
