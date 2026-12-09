import { expect } from "chai";
import { decideSmartName, isAlexaWanted, smartNameFor } from "./smartname";

describe("smart names", () => {
	const config = { alexaActivities: true, alexaDevices: false, alexaExcluded: ["hub:a102"] };

	it("follows the group switches and the exclusion list", () => {
		expect(isAlexaWanted("activities", "hub:a101", config)).to.equal(true);
		expect(isAlexaWanted("activities", "hub:a102", config)).to.equal(false);
		expect(isAlexaWanted("devices", "hub:d1", config)).to.equal(false);
		expect(isAlexaWanted("activities", "hub:a102", { ...config, alexaExcluded: "hub:a101, hub:a103" })).to.equal(
			true,
		);
	});

	it("sets a smart name on objects without one", () => {
		expect(decideSmartName(undefined, undefined, true, "Fernsehen", "de")).to.deep.equal({
			smartName: { de: "Fernsehen", smartType: "SWITCH" },
			mark: "on",
		});
	});

	it("leaves smart names alone that the user changed", () => {
		expect(decideSmartName({ de: "TV" }, "on", true, "Fernsehen", "de")).to.equal(null);
		// user disabled it in the iot adapter after the adapter set it
		expect(decideSmartName(false, "on", true, "Fernsehen", "de")).to.equal(null);
		// user's own smart name is not removed when Alexa gets disabled
		expect(decideSmartName({ de: "TV" }, undefined, false, "Fernsehen", "de")).to.equal(null);
	});

	it("removes and restores smart names it manages", () => {
		const own = smartNameFor("Fernsehen", "de");
		expect(decideSmartName(own, "on", false, "Fernsehen", "de")).to.deep.equal({ smartName: false, mark: "off" });
		expect(decideSmartName(false, "off", true, "Fernsehen", "de")?.mark).to.equal("on");
	});
});
