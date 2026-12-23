import { expect } from "chai";
import { KEY } from "./tree";
import { MAX_VOLUME_PRESSES, planVolume } from "./volume";

describe("volume", () => {
	it("presses volume up or down in proportion to the change", () => {
		expect(planVolume(50, 60, 60000, 3)).to.deep.equal({ code: KEY.VOL_UP, presses: 3, rest: 50, level: 60 });
		expect(planVolume(50, 30, 60000, 3)).to.deep.equal({ code: KEY.VOL_DOWN, presses: 6, rest: 50, level: 30 });
		expect(planVolume(50, 51, 60000, 3)).to.deep.equal({ code: KEY.VOL_UP, presses: 1, rest: 50, level: 51 });
		expect(planVolume(50, 100, 60000, 10).presses).to.equal(MAX_VOLUME_PRESSES);
		expect(planVolume(50, 50, 60000, 3).code).to.equal(null);
	});

	it("mutes at 0 and unmutes from 0", () => {
		expect(planVolume(50, 0, 60000, 3)).to.deep.equal({ code: KEY.MUTE, presses: 1, rest: 0, level: 0 });
		expect(planVolume(0, 10, 60000, 3)).to.deep.equal({ code: KEY.MUTE, presses: 1, rest: 50, level: 10 });
		expect(planVolume(0, 0, 60000, 3).code).to.equal(null);
	});

	it("ignores the volume write that follows a mute write", () => {
		expect(planVolume(50, 0, 500, 3)).to.deep.equal({ code: null, presses: 0, rest: 50, level: 50 });
	});

	it("does not ignore another volume after a mute write", () => {
		expect(planVolume(50, 60, 500, 3)).to.deep.equal({ code: KEY.VOL_UP, presses: 3, rest: 50, level: 60 });
	});
});
