import { expect } from "chai";
import type { HubCatalog } from "./tree";
import { buildHubTree, obsoleteIds } from "./tree";

function catalog(overrides: Partial<HubCatalog> = {}): HubCatalog {
	return {
		hubId: "e26a44861b45",
		hubName: "Wohnzimmer",
		scenes: { up: "Ton lauter", down: "Ton leiser", mute: "Ton stumm" },
		activities: [
			{ activity_id: 101, name: "Fernsehen", active: false },
			{ activity_id: 102, name: "Musik hören", active: false },
		],
		devices: [
			{
				device_id: 1,
				name: "Fernseher",
				brand: "LG",
				device_class: "tv",
				power_state: 1,
				idle_behavior: 1,
			},
			{
				device_id: 2,
				name: "Licht",
				brand: null,
				device_class: null,
				power_state: null,
				idle_behavior: 0,
			},
		],
		commands: new Map([
			[
				1,
				[
					{ command_id: 1, label: "Power" },
					{ command_id: 2, label: "Vol +" },
				],
			],
			[2, null],
		]),
		macros: new Map([[101, [{ command_id: 5, label: "Netflix" }]]]),
		favorites: new Map([[101, [{ device_id: 1, command_id: 2, label: "Lauter" }]]]),
		...overrides,
	};
}

describe("tree", () => {
	const tree = buildHubTree(catalog());
	const byId = new Map(tree.objects.map(o => [o.id, o]));

	it("creates the hub as device with info states", () => {
		expect(tree.hubKey).to.equal("e26a44861b45");
		expect(byId.get("e26a44861b45")?.obj.type).to.equal("device");
		expect(byId.has("e26a44861b45.info.connected")).to.equal(true);
		expect(byId.has("e26a44861b45.lastPress.label")).to.equal(true);
	});

	it("creates remote buttons for the running activity and volume scenes for Alexa", () => {
		const up = byId.get("e26a44861b45.remote.volumeUp");
		expect(up?.action).to.deep.equal({ kind: "key", hubId: "e26a44861b45", code: 0xb6, volumeStep: true });
		expect(up?.alexa).to.deep.equal({
			key: "e26a44861b45:remote:up",
			group: "remote",
			name: "Ton lauter",
			smartType: "button",
		});
		expect(byId.get("e26a44861b45.remote.volumeDown")?.alexa?.name).to.equal("Ton leiser");
		const mute = byId.get("e26a44861b45.remote.mute");
		expect(mute?.obj.common).to.include({ role: "button", type: "boolean", read: false });
		expect(mute?.alexa?.name).to.equal("Ton stumm");
		const volume = byId.get("e26a44861b45.remote.volume");
		expect(volume?.obj.common).to.include({ role: "level.volume", min: 0, max: 100, write: true });
		expect(volume?.alexa).to.equal(undefined);
		expect(byId.get("e26a44861b45.remote.channelUp")?.alexa).to.equal(undefined);
	});

	it("creates activities as switches with an Alexa candidate", () => {
		const active = byId.get("e26a44861b45.activities.Fernsehen.active");
		expect(active?.obj.common).to.include({ role: "switch", write: true, type: "boolean" });
		expect(active?.action).to.deep.equal({ kind: "activity", hubId: "e26a44861b45", activityId: 101 });
		expect(active?.alexa).to.deep.equal({ key: "e26a44861b45:a101", group: "activities", name: "Fernsehen" });
		expect(byId.has("e26a44861b45.activities.Musik_hoeren.active")).to.equal(true);
	});

	it("sends macros to the activity and favorites to their device", () => {
		expect(byId.get("e26a44861b45.activities.Fernsehen.macros.Netflix")?.action).to.deep.equal({
			kind: "send",
			hubId: "e26a44861b45",
			entityId: 101,
			commandId: 5,
		});
		expect(byId.get("e26a44861b45.activities.Fernsehen.favorites.Lauter")?.action).to.deep.equal({
			kind: "send",
			hubId: "e26a44861b45",
			entityId: 1,
			commandId: 2,
		});
	});

	it("offers power to Alexa only for devices with a power behaviour", () => {
		const tv = byId.get("e26a44861b45.devices.Fernseher.power");
		const light = byId.get("e26a44861b45.devices.Licht.power");
		expect(tv?.alexa?.key).to.equal("e26a44861b45:d1");
		expect(tv?.obj.common).to.include({ write: true });
		expect(light?.alexa).to.equal(undefined);
		expect(light?.obj.common).to.include({ write: false });
	});

	it("creates command buttons", () => {
		const vol = byId.get("e26a44861b45.devices.Fernseher.commands.Vol_plus");
		expect(vol?.obj.common).to.include({ role: "button", write: true, read: false });
		expect(vol?.obj.native).to.deep.equal({ entityId: 1, commandId: 2 });
	});

	it("removes vanished objects but keeps parts that were not read", () => {
		const existing = [
			"e26a44861b45.activities.Fernsehen.active",
			"e26a44861b45.activities.Alt",
			"e26a44861b45.activities.Alt.active",
			"e26a44861b45.activities.Fernsehen.macros.Weg",
			"e26a44861b45.devices.Licht.commands.An",
			"e26a44861b45.devices.Licht.commands",
			"e26a44861b45.info.connected",
		];
		expect(obsoleteIds(existing, tree)).to.deep.equal([
			"e26a44861b45.activities.Alt",
			"e26a44861b45.activities.Alt.active",
			"e26a44861b45.activities.Fernsehen.macros.Weg",
		]);
	});

	it("deletes nothing below a list that could not be read", () => {
		const partial = buildHubTree(catalog({ activities: null, devices: null }));
		expect(
			obsoleteIds(["e26a44861b45.activities.Fernsehen.active", "e26a44861b45.devices.Fernseher.power"], partial),
		).to.deep.equal([]);
	});

	it("translates every fixed object name into all 11 languages", () => {
		const languages = ["en", "de", "ru", "pt", "nl", "fr", "it", "es", "pl", "uk", "zh-cn"];
		const tree = buildHubTree(catalog());
		for (const { id, obj } of tree.objects) {
			const name = obj.common?.name;
			if (typeof name === "object") {
				expect(Object.keys(name).sort(), id).to.deep.equal([...languages].sort());
			}
		}
	});
});
