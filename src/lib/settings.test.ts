import { expect } from "chai";
import { boundedNumber, powerPollSeconds } from "./settings";

describe("settings", () => {
	it("keeps numbers inside the valid range", () => {
		expect(boundedNumber(5, 3, 1, 10)).to.equal(5);
		expect(boundedNumber("7", 3, 1, 10)).to.equal(7);
		expect(boundedNumber(-4, 3, 1, 10)).to.equal(1);
		expect(boundedNumber(1e12, 3, 1, 10)).to.equal(10);
	});

	it("uses the fallback when no number is configured", () => {
		for (const value of [undefined, null, "", "abc", NaN, Infinity]) {
			expect(boundedNumber(value, 3, 1, 10), String(value)).to.equal(3);
		}
	});

	it("limits the power poll interval to 30..3600 seconds, 0 switches it off", () => {
		expect(powerPollSeconds(0)).to.equal(0);
		expect(powerPollSeconds(-1)).to.equal(0);
		expect(powerPollSeconds(1)).to.equal(30);
		expect(powerPollSeconds(300)).to.equal(300);
		expect(powerPollSeconds(9999999)).to.equal(3600);
		expect(powerPollSeconds(undefined)).to.equal(300);
	});
});
