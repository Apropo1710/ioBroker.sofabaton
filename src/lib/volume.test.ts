import { expect } from "chai";
import { KEY } from "./tree";
import { MAX_VOLUME_PRESSES, planVolume, type VolumeState } from "./volume";

const REST: VolumeState = { muted: false, net: 0 };

/**
 * Presses of a whole movement, up minus down; mute is not counted.
 *
 * @param values - values written one after another
 * @param stepsPerTen - presses per 10 %
 */
function movement(values: number[], stepsPerTen: number): number {
	let state = REST;
	let sum = 0;
	for (const value of values) {
		const plan = planVolume(state, value, false, stepsPerTen);
		sum += plan.code === KEY.VOL_UP ? plan.presses : plan.code === KEY.VOL_DOWN ? -plan.presses : 0;
		state = plan.next;
	}
	return sum;
}

describe("volume", () => {
	it("presses volume up or down in proportion to the change", () => {
		expect(planVolume(REST, 60, false, 3)).to.deep.equal({
			code: KEY.VOL_UP,
			presses: 3,
			next: { muted: false, net: 3 },
		});
		expect(planVolume(REST, 30, false, 3)).to.deep.equal({
			code: KEY.VOL_DOWN,
			presses: 6,
			next: { muted: false, net: -6 },
		});
		expect(planVolume(REST, 51, false, 3).presses).to.equal(1);
		expect(planVolume(REST, 100, false, 10).presses).to.equal(MAX_VOLUME_PRESSES);
		expect(planVolume(REST, 50, false, 3).code).to.equal(null);
		expect(planVolume(REST, NaN, false, 3).code).to.equal(null);
	});

	it("presses as often for a slider movement as for one change", () => {
		const slide = [51, 52, 53, 54, 55, 56, 57, 58, 59, 60];
		expect(movement(slide, 3)).to.equal(3);
		expect(movement(slide, 1)).to.equal(1);
		expect(movement([55, 60, 65, 70, 60, 50], 1)).to.equal(0);
		expect(movement([60, 40], 3)).to.equal(-3);
	});

	it("mutes at 0 and unmutes from 0", () => {
		const muted = { muted: true, net: null };
		expect(planVolume(REST, 0, false, 3)).to.deep.equal({
			code: KEY.MUTE,
			presses: 1,
			next: { muted: true, net: 0 },
		});
		expect(planVolume(muted, 10, false, 3)).to.deep.equal({
			code: KEY.MUTE,
			presses: 1,
			next: { muted: false, net: -12 },
		});
		expect(planVolume(muted, 0, false, 3).code).to.equal(null);
		// Down to 0 and up again in one movement
		expect(movement([40, 0, 40, 50], 3)).to.equal(0);
	});

	it("ignores only the volume 0 that follows a mute write", () => {
		expect(planVolume(REST, 0, true, 3)).to.deep.equal({ code: null, presses: 0, next: REST });
		expect(planVolume(REST, 60, true, 3).presses).to.equal(3);
	});
});
