import { expect } from "chai";
import { decideSmartName, isAlexaWanted, smartNameFor, uniqueAlexaNames } from "./smartname";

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
			text: "Fernsehen",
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

	it("follows renames only while the smart name is still its own", () => {
		const own = smartNameFor("Fernsehen", "de");
		expect(decideSmartName(own, "on", true, "TV-Abend", "de", "SWITCH", "Fernsehen")).to.deep.equal({
			smartName: { de: "TV-Abend", smartType: "SWITCH" },
			mark: "on",
			text: "TV-Abend",
		});
		expect(decideSmartName({ de: "Glotze" }, "on", true, "TV-Abend", "de", "SWITCH", "Fernsehen")).to.equal(null);
		expect(decideSmartName(own, "on", true, "Fernsehen", "de", "SWITCH", "Fernsehen")).to.equal(null);
	});

	it("uses the scene type for the volume buttons", () => {
		expect(smartNameFor("Ton lauter", "de", "button")).to.deep.equal({
			de: "Ton lauter",
			smartType: "button",
		});
		expect(isAlexaWanted("remote", "hub:remote", { ...config, alexaRemote: false })).to.equal(false);
		expect(isAlexaWanted("remote", "hub:remote", config)).to.equal(true);
	});

	it("replaces the scene type of earlier versions only on its own smart names", () => {
		const old = { de: "Ton lauter", smartType: "SCENE_TRIGGER" };
		expect(decideSmartName(old, "on", true, "Ton lauter", "de", "button", "Ton lauter")).to.deep.equal({
			smartName: { de: "Ton lauter", smartType: "button" },
			mark: "on",
			text: "Ton lauter",
		});
		const renamed = { de: "Lauter", smartType: "SCENE_TRIGGER" };
		expect(decideSmartName(renamed, "on", true, "Ton lauter", "de", "button", "Ton lauter")).to.equal(null);
		const current = { de: "Ton lauter", smartType: "button" };
		expect(decideSmartName(current, "on", true, "Ton lauter", "de", "button", "Ton lauter")).to.equal(null);
	});

	it("gives devices named like an activity a unique Alexa name", () => {
		const names = uniqueAlexaNames(
			[
				{ key: "h:d1", group: "devices", name: "FireTV", wanted: true },
				{ key: "h:a1", group: "activities", name: "FireTV", wanted: true },
				{ key: "h:d2", group: "devices", name: "Philips TV", wanted: true },
				{ key: "h:d3", group: "devices", name: "BlueRay", wanted: true },
				{ key: "h:a2", group: "activities", name: "BlueRay", wanted: false },
				{ key: "h:remote:up", group: "remote", name: "Philips TV", wanted: true },
			],
			"de",
		);
		expect(names.get("h:a1")).to.equal("FireTV");
		expect(names.get("h:d1")).to.equal("FireTV Gerät");
		expect(names.get("h:d2")).to.equal("Philips TV");
		expect(names.get("h:d3")).to.equal("BlueRay");
		expect(names.get("h:remote:up")).to.equal("Philips TV Fernbedienung");
		expect(names.has("h:a2")).to.equal(false);
	});
});
