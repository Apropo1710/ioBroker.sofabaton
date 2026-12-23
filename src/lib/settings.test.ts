import { expect } from "chai";
import { boundedNumber, powerPollSeconds, writtenBoolean, writtenNumber } from "./settings";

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

	it("accepts only numbers as written numbers", () => {
		expect(writtenNumber(0)).to.equal(0);
		expect(writtenNumber("101")).to.equal(101);
		for (const value of ["TV", "", " ", null, undefined, false, true]) {
			expect(writtenNumber(value), String(value)).to.be.NaN;
		}
	});

	it("understands texts and numbers as written booleans", () => {
		for (const value of [true, 1, "true", "on", "1"]) {
			expect(writtenBoolean(value), String(value)).to.equal(true);
		}
		for (const value of [false, 0, null, "", "false", "FALSE", "0", "off"]) {
			expect(writtenBoolean(value), String(value)).to.equal(false);
		}
	});
});
