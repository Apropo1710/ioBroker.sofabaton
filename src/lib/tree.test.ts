import { expect } from "chai";
import type { HubCatalog } from "./tree";
import { buildHubTree, objectUpdate, obsoleteIds, splitObsolete } from "./tree";

function catalog(overrides: Partial<HubCatalog> = {}): HubCatalog {
	return {
		hubId: "e26a44861b45",
		hubName: "Wohnzimmer",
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
		expect(byId.get("e26a44861b45.info.connected")?.obj.common).to.include({ role: "indicator.reachable" });
		expect(byId.get("e26a44861b45.info.unreachable")?.obj.common).to.include({
			type: "boolean",
			role: "indicator.maintenance.unreach",
			read: true,
			write: false,
		});
		expect(byId.has("e26a44861b45.lastPress.label")).to.equal(true);
	});

	it("creates remote buttons for the running activity", () => {
		const up = byId.get("e26a44861b45.remote.volumeUp");
		expect(up?.action).to.deep.equal({ kind: "key", hubId: "e26a44861b45", code: 0xb6, volumeStep: true });
		expect(byId.get("e26a44861b45.remote.channelUp")?.action).to.deep.equal({
			kind: "key",
			hubId: "e26a44861b45",
			code: 0xb7,
		});
		const mute = byId.get("e26a44861b45.remote.mute");
		expect(mute?.obj.common).to.include({ role: "button", type: "boolean", read: false });
		const volume = byId.get("e26a44861b45.remote.volume");
		expect(volume?.obj.common).to.include({ role: "level.volume", min: 0, max: 100, write: true });
	});

	it("creates activities as switches", () => {
		const active = byId.get("e26a44861b45.activities.Fernsehen.active");
		expect(active?.obj.common).to.include({ role: "switch", write: true, type: "boolean" });
		expect(active?.action).to.deep.equal({ kind: "activity", hubId: "e26a44861b45", activityId: 101 });
		expect(byId.has("e26a44861b45.activities.Musik_hoeren.active")).to.equal(true);
	});

	it("creates a start button per activity for Alexa scenes", () => {
		const start = byId.get("e26a44861b45.activities.Fernsehen.start");
		expect(start?.obj.common).to.include({ role: "button", write: true, read: false, type: "boolean" });
		expect(start?.action).to.deep.equal({ kind: "startActivity", hubId: "e26a44861b45", activityId: 101 });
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

	it("makes device power writable only for devices with a power behaviour", () => {
		const tv = byId.get("e26a44861b45.devices.Fernseher.power");
		const light = byId.get("e26a44861b45.devices.Licht.power");
		expect(tv?.obj.common).to.include({ role: "switch.power", read: true, write: true });
		expect(light?.obj.common).to.include({ role: "indicator", read: true, write: false });
	});

	it("never sets a smart name itself", () => {
		for (const { id, obj } of tree.objects) {
			expect(obj.common, id).to.not.have.property("smartName");
		}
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

	it("keeps obsolete objects with custom settings and their parents", () => {
		const objects: Record<string, ioBroker.Object> = {};
		const add = (id: string, custom?: unknown): void => {
			objects[id] = { _id: id, type: "state", common: { name: id, custom }, native: {} } as never;
		};
		add("h.devices.Alt");
		add("h.devices.Alt.power", { "history.0": { enabled: true } });
		add("h.devices.Alt.commands");
		add("h.devices.Alt.commands.An", {});
		add("h.devices.Alt2");
		add("h.devices.Alt2.power", { "sql.0": null });
		const { remove, keep, custom } = splitObsolete(Object.keys(objects), id => objects[id]);
		expect(keep).to.deep.equal(["h.devices.Alt", "h.devices.Alt.power"]);
		expect(custom).to.deep.equal(["h.devices.Alt.power"]);
		expect(remove).to.have.members([
			"h.devices.Alt.commands.An",
			"h.devices.Alt.commands",
			"h.devices.Alt2.power",
			"h.devices.Alt2",
		]);
		expect(remove.indexOf("h.devices.Alt.commands.An")).to.be.lessThan(remove.indexOf("h.devices.Alt.commands"));
		expect(remove.indexOf("h.devices.Alt2.power")).to.be.lessThan(remove.indexOf("h.devices.Alt2"));
	});

	it("follows names from the hub but leaves the names of fixed objects alone", () => {
		const existing = (id: string, common: Record<string, unknown>): ioBroker.Object => {
			const obj = JSON.parse(JSON.stringify(byId.get(id)?.obj)) as ioBroker.Object;
			return { ...obj, _id: id, common: { ...obj.common, ...common } } as ioBroker.Object;
		};
		const update = (id: string, common: Record<string, unknown>): unknown =>
			objectUpdate(existing(id, common), byId.get(id)!.obj);
		expect(update("e26a44861b45.devices.Fernseher", { name: "Alt" })).to.deep.equal({
			common: { name: "Fernseher" },
		});
		expect(update("e26a44861b45.devices.Fernseher.power", { name: "Mein Name" })).to.deep.equal({});
		expect(update("e26a44861b45.devices.Licht.power", { name: "X", role: "switch.power" })).to.deep.equal({
			common: { role: "indicator" },
		});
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

	it("keeps the existing spelling when a name only changes its upper and lower case", () => {
		const ids = buildHubTree(catalog()).objects.map(o => o.id);
		const other = (id: string): string => {
			const parts = id.split(".");
			return parts.length > 2 ? [parts[0], parts[1], parts[2].toUpperCase(), ...parts.slice(3)].join(".") : id;
		};
		const existing = ids.map(id => (/\.(activities|devices)\./.test(id) ? other(id) : id));
		expect(existing).to.not.deep.equal(ids);
		expect(buildHubTree(catalog(), existing).objects.map(o => o.id)).to.deep.equal(existing);
		// Both spellings exist: use the exact one.
		expect(buildHubTree(catalog(), [...ids, ...existing]).objects.map(o => o.id)).to.deep.equal(ids);
	});
});
