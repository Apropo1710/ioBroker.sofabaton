const assert = require("node:assert");
const path = require("node:path");
const { tests } = require("@iobroker/testing");
const { MockServer } = require("./mockServer");

const HUB = "aabbccddeeff";
const NS = "sofabaton.0";

const promise = call => new Promise((resolve, reject) => call((err, result) => (err ? reject(err) : resolve(result))));

/**
 * Wait until `check` returns a truthy value.
 *
 * @param what - description for the error
 * @param check - async condition
 * @param timeout - milliseconds
 */
async function waitFor(what, check, timeout = 20000) {
	const end = Date.now() + timeout;
	while (Date.now() < end) {
		const result = await check();
		if (result) {
			return result;
		}
		await new Promise(resolve => setTimeout(resolve, 100));
	}
	throw new Error(`Timeout: ${what}`);
}

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, ".."), {
	defineAdditionalTests({ suite }) {
		suite("With a server", getHarness => {
			let harness;
			let server;

			const getObject = id => promise(cb => harness.objects.getObject(`${NS}.${id}`, cb));
			const setObject = (id, obj) => promise(cb => harness.objects.setObject(`${NS}.${id}`, obj, cb));
			const getValue = async id => (await promise(cb => harness.states.getState(`${NS}.${id}`, cb)))?.val;
			// States are written one after another, so give each of them time to arrive.
			const waitForValue = (id, value) => waitFor(`${id} = ${value}`, async () => (await getValue(id)) === value);
			const setValue = (id, val, ack = true) =>
				promise(cb => harness.states.setState(`${NS}.${id}`, { val, ack }, cb));
			const extend = async (id, common) => {
				const obj = await getObject(id);
				await setObject(id, { ...obj, common: { ...obj.common, ...common } });
			};
			let seq = 0;
			const hubEvent = kind => ({ type: "hub_event", hub_id: HUB, event: { seq: ++seq, kind } });
			const state = (common, native = {}) => ({
				type: "state",
				common: { type: "boolean", role: "switch", read: true, write: true, ...common },
				native,
			});

			before(async function () {
				this.timeout(60000);
				harness = getHarness();
				server = new MockServer();
				const serverUrl = await server.start();
				await harness.changeAdapterConfig("sofabaton", { native: { serverUrl, reconnectInterval: 1 } });

				// What an earlier version and the user left behind.
				const old = `${HUB}.devices`;
				await setObject(HUB, { type: "device", common: { name: "Mock hub" }, native: { hubId: HUB } });
				await setObject(`${HUB}.info.connected`, state({ name: "Mein Hub", write: false }));
				await setValue(`${HUB}.info.connected`, true);
				await setObject(
					`${old}.Lamp.power`,
					state({ name: "Meine Lampe", role: "switch.power", smartName: { de: "Lampe" } }, { deviceId: 2 }),
				);
				await setObject(`${old}.Gone`, { type: "channel", common: { name: "Gone" }, native: {} });
				await setObject(`${old}.Gone.power`, state({ name: "x" }));
				await setObject(`${old}.Logged`, { type: "channel", common: { name: "Logged" }, native: {} });
				await setObject(
					`${old}.Logged.power`,
					state({ name: "x", custom: { "history.0": { enabled: true } } }),
				);
				await setObject(`${old}.Logged.commands`, { type: "channel", common: { name: "c" }, native: {} });
				await setObject("112233445566", {
					type: "device",
					common: { name: "Old hub" },
					native: { hubId: "112233445566" },
				});
				await setObject("112233445566.allOff", state({ name: "x" }));

				await harness.startAdapterAndWait(true);
				await waitFor("objects", () => getValue(`${HUB}.info.model`));
				await waitForValue(`${HUB}.info.unreachable`, false);
			});

			after(() => server.stop());

			it("creates the objects and sets the reachability states", async () => {
				await waitForValue(`${HUB}.info.connected`, true);
				await waitForValue(`${HUB}.devices.Screen.power`, true);
				const { common } = await getObject(`${HUB}.info.unreachable`);
				assert.strictEqual(common.role, "indicator.maintenance.unreach");
				assert.ok(await getObject(`${HUB}.activities.TV.start`));
			});

			it("keeps names and smart names of the user and corrects the role", async () => {
				assert.strictEqual((await getObject(`${HUB}.info.connected`)).common.name, "Mein Hub");
				const { common } = await getObject(`${HUB}.devices.Lamp.power`);
				assert.strictEqual(common.name, "Meine Lampe");
				assert.deepStrictEqual(common.smartName, { de: "Lampe" });
				assert.strictEqual(common.role, "indicator");
				assert.strictEqual(common.write, false);
			});

			it("deletes obsolete objects, but not those with custom settings", async () => {
				await waitFor("cleanup", async () => !(await getObject(`${HUB}.devices.Gone`)));
				assert.ok(!(await getObject(`${HUB}.devices.Gone.power`)));
				assert.ok(!(await getObject(`${HUB}.devices.Logged.commands`)));
				assert.ok(await getObject(`${HUB}.devices.Logged`));
				const { common } = await getObject(`${HUB}.devices.Logged.power`);
				assert.deepStrictEqual(common.custom, { "history.0": { enabled: true } });
				assert.ok(!(await getObject("112233445566")));
				assert.ok(!(await getObject("112233445566.allOff")));
			});

			it("sends commands", async () => {
				await setValue(`${HUB}.devices.Screen.power`, false, false);
				await waitFor("command", () => server.sent.length);
				assert.deepStrictEqual(server.sent[0], {
					path: `/hubs/${HUB}/send`,
					body: { entity_id: 1, command_id: 199 },
				});
			});

			it("notices a server that is gone without closing the connection, and reconnects", async function () {
				this.timeout(60000);
				assert.strictEqual(server.streamCount, 1);
				server.silent = true;
				await setValue(`${HUB}.devices.Screen.commands.Power`, true, false);
				await waitForValue(`${HUB}.info.unreachable`, true);
				await waitForValue("info.connection", false);
				await waitForValue(`${HUB}.info.connected`, false);
				server.silent = false;
				await waitForValue(`${HUB}.info.unreachable`, false);
				await waitForValue("info.connection", true);
			});

			it("removes a deleted activity from the list of currentActivityId", async function () {
				this.timeout(60000);
				const states = async () => (await getObject(`${HUB}.currentActivityId`)).common.states;
				const reload = () => server.push(hubEvent("activity_list_updated"));
				server.data.activities.push({ activity_id: 102, name: "Radio", active: false });
				reload();
				await waitFor("new activity", async () => (await states())["102"] === "Radio");
				await extend(`${HUB}.currentActivityId`, { smartName: { de: "Aktivität" } });
				server.data.activities.pop();
				reload();
				await waitFor("deleted activity", async () => !("102" in (await states())));
				assert.deepStrictEqual(await states(), { 0: "Off", 101: "TV" });
				const { common } = await getObject(`${HUB}.currentActivityId`);
				assert.deepStrictEqual(common.smartName, { de: "Aktivität" });
			});

			it("keeps commands working when a list cannot be read, and tries again", async function () {
				this.timeout(90000);
				server.failing = "/devices";
				server.data.devices.push({ ...server.data.devices[0], device_id: 3, name: "Player" });
				server.push(hubEvent("snapshot_changed"));
				await new Promise(resolve => setTimeout(resolve, 4000));
				const count = server.sent.length;
				await setValue(`${HUB}.devices.Screen.commands.Power`, true, false);
				await waitFor("command", () => server.sent.length > count);
				server.failing = null;
				await waitFor("retry", () => getObject(`${HUB}.devices.Player.power`), 60000);
			});

			it("keeps everything when the server reports no hubs, and only custom settings when the hub was replaced", async function () {
				this.timeout(60000);
				await extend(`${HUB}.currentActivity`, { custom: { "history.0": { enabled: true } } });
				server.data.hubs = [];
				server.push({ type: "server_event", hub_id: HUB, kind: "hub_removed" });
				await waitForValue(`${HUB}.info.unreachable`, true);
				await new Promise(resolve => setTimeout(resolve, 3000));
				assert.ok(await getObject(`${HUB}.devices.Screen.power`));

				server.data.hubs = ["ffeeddccbbaa"];
				server.push({ type: "server_event", hub_id: "ffeeddccbbaa", kind: "hub_added" });
				await waitFor("new hub", () => getObject("ffeeddccbbaa.devices.Screen.power"));
				assert.ok(!(await getObject(`${HUB}.devices.Screen.power`)));
				assert.ok(!(await getObject(`${HUB}.info.connected`)));
				assert.ok(await getObject(HUB));
				assert.ok(await getObject(`${HUB}.currentActivity`));
			});
		});
	},
});
