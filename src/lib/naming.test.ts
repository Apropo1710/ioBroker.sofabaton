import { expect } from "chai";
import { hubSegment, toIdSegment, uniqueSegments } from "./naming";

describe("naming", () => {
	it("transliterates umlauts and removes forbidden characters", () => {
		expect(toIdSegment("Fernseher Wohnzimmer", "x")).to.equal("Fernseher_Wohnzimmer");
		expect(toIdSegment("Lautstärke +", "x")).to.equal("Lautstaerke_plus");
		expect(toIdSegment("Größe.Test*?", "x")).to.equal("Groesse_Test");
		expect(toIdSegment("Café", "x")).to.equal("Cafe");
	});

	it("uses the fallback for empty names", () => {
		expect(toIdSegment("", "device_5")).to.equal("device_5");
		expect(toIdSegment("...", "device_5")).to.equal("device_5");
		expect(toIdSegment(null, "macro_3")).to.equal("macro_3");
	});

	it("appends the id to duplicates, case-insensitively", () => {
		const items = [
			{ id: 1, name: "Power" },
			{ id: 2, name: "power" },
			{ id: 3, name: "Volume" },
		];
		const keys = uniqueSegments(
			items,
			i => i.name,
			i => i.id,
			"c",
		);
		expect([...keys.values()]).to.deep.equal(["Power_1", "power_2", "Volume"]);
	});

	it("never returns the same segment twice", () => {
		const items = [
			{ id: 1, name: "A_2" },
			{ id: 2, name: "A" },
			{ id: 3, name: "A" },
		];
		const values = [
			...uniqueSegments(
				items,
				i => i.name,
				i => i.id,
				"c",
			).values(),
		];
		expect(new Set(values.map(v => v.toLowerCase())).size).to.equal(3);
	});

	it("keeps hub ids (MAC) as they are", () => {
		expect(hubSegment("e26a44861b45")).to.equal("e26a44861b45");
		expect(hubSegment("192.168.1.50")).to.equal("192_168_1_50");
	});
});
