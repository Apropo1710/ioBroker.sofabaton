/**
 * Relative volume: the hub cannot set or read a volume level, it can only
 * press volume up, volume down and mute in the running activity.
 *
 * `remote.volume` is a virtual level that rests at VOLUME_REST. A higher value presses volume up, a
 * lower one volume down (`stepsPerTen` presses per 10). Values that follow each other closely (slider)
 * are one movement: only the presses that are still missing for the newest value are added. After the
 * movement the value returns to VOLUME_REST. 0 presses mute (Alexa without a mute state); from 0, any
 * higher value presses mute again to unmute.
 */

import { KEY, VOLUME_REST } from "./tree";

/** Pause between repeated presses of the same button. */
export const KEY_REPEAT_MS = 400;

/** Volume 0 this soon after a mute write belongs to it (the iot adapter sets volume 0 on mute). */
export const MUTE_FOLLOW_MS = 3000;
/** A movement ends when no new value arrives for this time. */
export const VOLUME_SETTLE_MS = 1000;
/** Upper limit of button presses for one volume change. */
export const MAX_VOLUME_PRESSES = 20;

export interface VolumeState {
	/** `remote.volume` pressed mute */
	muted: boolean;
	/** Presses of this movement, up minus down; null: muted since an earlier movement */
	net: number | null;
}

export interface VolumePlan {
	/** Button to press, null: nothing */
	code: number | null;
	presses: number;
	/** State after the presses */
	next: VolumeState;
}

/**
 * Presses that a level needs, up minus down.
 *
 * @param level - virtual level (1 to 100)
 * @param stepsPerTen - presses per 10 % change (1 to 10)
 */
function pressesFor(level: number, stepsPerTen: number): number {
	const delta = level - VOLUME_REST;
	const presses = Math.max(1, Math.round((Math.abs(delta) * stepsPerTen) / 10));
	return Math.sign(delta) * Math.min(MAX_VOLUME_PRESSES, presses);
}

/**
 * Decide which button to press for a volume write.
 *
 * @param state - state before the write
 * @param value - written value
 * @param followsMute - the value was written shortly after a mute write
 * @param stepsPerTen - presses per 10 % change (1 to 10)
 */
export function planVolume(state: VolumeState, value: number, followsMute: boolean, stepsPerTen: number): VolumePlan {
	const nothing = { code: null, presses: 0, next: state };
	if (!Number.isFinite(value)) {
		return nothing;
	}
	const target = Math.min(100, Math.max(0, value));
	if (target === 0) {
		return followsMute || state.muted
			? nothing
			: { code: KEY.MUTE, presses: 1, next: { muted: true, net: state.net } };
	}
	const wanted = pressesFor(target, stepsPerTen);
	if (state.muted) {
		return { code: KEY.MUTE, presses: 1, next: { muted: false, net: state.net ?? wanted } };
	}
	const net = state.net ?? 0;
	const presses = Math.min(MAX_VOLUME_PRESSES, Math.abs(wanted - net));
	if (!presses) {
		return nothing;
	}
	const up = wanted > net;
	return {
		code: up ? KEY.VOL_UP : KEY.VOL_DOWN,
		presses,
		next: { muted: false, net: up ? net + presses : net - presses },
	};
}
