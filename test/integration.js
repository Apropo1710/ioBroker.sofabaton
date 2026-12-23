const assert = require("node:assert");
const fs = require("node:fs");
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
			const waitForAck = (id, value) =>
				waitFor(`${id} = ${value} (ack)`, async () => {
					const current = await promise(cb => harness.states.getState(`${NS}.${id}`, cb));
					return current?.ack && current.val === value;
				});
			const setValue = (id, val, ack = true) =>
				promise(cb => harness.states.setState(`${NS}.${id}`, { val, ack }, cb));
			const extend = async (id, common) => {
				const obj = await getObject(id);
				await setObject(id, { ...obj, common: { ...obj.common, ...common } });
			};
			let seq = 0;
			const hubEvent = (kind, payload) => ({
				type: "hub_event",
				hub_id: HUB,
				event: { seq: ++seq, kind, payload },
			});
			const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
			const runActivity = activity => {
				server.running = activity;
				server.push(hubEvent("activity_changed", activity ?? { activity_id: null, name: null }));
			};
			const TV = { activity_id: 101, name: "TV" };
			const RADIO = { activity_id: 102, name: "Radio" };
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
				assert.strictEqual(server.sent[0].path, `/hubs/${HUB}/send`);
				assert.deepStrictEqual(server.sent[0].body, { entity_id: 1, command_id: 199 });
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

			it("reconnects after failed connection attempts", async function () {
				this.timeout(60000);
				const { port } = server.server.address();
				await server.stop();
				await waitForValue("info.connection", false);
				await waitForValue(`${HUB}.info.mode`, "disconnected");
				await waitForValue(`${HUB}.info.controllable`, false);
				// Longer than the reconnect delay of 1 s, so at least one attempt fails.
				await pause(2500);
				await server.start(port);
				await waitForValue("info.connection", true);
				await waitForValue(`${HUB}.info.unreachable`, false);
				await waitForValue(`${HUB}.info.mode`, "control");
				await waitForValue(`${HUB}.info.controllable`, true);
			});

			it("survives events in an unknown format", async () => {
				server.push({ type: "server_event", hub_id: HUB });
				server.push({ type: "hub_event", hub_id: HUB });
				await pause(500);
				assert.strictEqual(await getValue("info.connection"), true);
			});

			it("does not press or confirm a button while no activity is running", async () => {
				const count = server.sent.length;
				await setValue(`${HUB}.remote.ok`, true, false);
				await pause(500);
				assert.strictEqual(server.sent.length, count);
				const { ack } = await promise(cb => harness.states.getState(`${NS}.${HUB}.remote.ok`, cb));
				assert.strictEqual(ack, false);
			});

			it("keeps an activity switched on until the hub confirms the start", async function () {
				this.timeout(30000);
				server.startTime = 6000;
				server.onStarted = () => runActivity(TV);
				await setValue(`${HUB}.activities.TV.active`, true, false);
				const end = Date.now() + 5500;
				while (Date.now() < end) {
					assert.strictEqual(await getValue(`${HUB}.activities.TV.active`), true);
					await pause(100);
				}
				await waitForValue(`${HUB}.currentActivityId`, 101);
				server.startTime = null;
				runActivity(null);
				await waitForValue(`${HUB}.activities.TV.active`, false);
			});

			for (const [id, off] of [
				["activities.TV.active", false],
				["allOff", true],
				["currentActivityId", 0],
			]) {
				it(`stops an activity that is still starting with ${id}`, async () => {
					server.sent = [];
					await setValue(`${HUB}.activities.TV.start`, true, false);
					await waitFor("start", () => server.sent.length);
					await setValue(`${HUB}.${id}`, off, false);
					await waitFor("stop", () => server.sent.length === 2);
					assert.strictEqual(server.sent[1].path, `/hubs/${HUB}/activities/101/stop`);
					// The hub finishes the start before it stops the activity.
					runActivity(TV);
					await waitForValue(`${HUB}.currentActivity`, "TV");
					runActivity(null);
					await waitForValue(`${HUB}.currentActivity`, "");
					assert.strictEqual(await getValue(`${HUB}.activities.TV.active`), false);
				});
			}

			it("keeps the running activity until the server has read the hub", async function () {
				this.timeout(40000);
				runActivity(TV);
				await waitForValue(`${HUB}.activities.TV.active`, true);
				await waitForValue(`${HUB}.currentActivityId`, 101);
				server.view = { catalog_ready: false, running_activity: null };
				server.push(hubEvent("catalog_ready", { ready: false }));
				await waitForValue(`${HUB}.info.catalogReady`, false);
				await pause(1000);
				assert.strictEqual(await getValue(`${HUB}.currentActivity`), "TV");
				assert.strictEqual(await getValue(`${HUB}.currentActivityId`), 101);
				assert.strictEqual(await getValue(`${HUB}.activities.TV.active`), true);
				server.view = {};
				server.running = null;
				server.push(hubEvent("catalog_ready", { ready: true }));
				await waitForValue(`${HUB}.activities.TV.active`, false);
				await waitForValue(`${HUB}.currentActivityId`, 0);
			});

			it("can switch off an activity whose start timed out", async function () {
				this.timeout(40000);
				server.sent = [];
				server.timeouts = ["/activities/101/start"];
				await setValue(`${HUB}.activities.TV.active`, true, false);
				await waitForAck(`${HUB}.activities.TV.active`, false);
				await setValue(`${HUB}.allOff`, true, false);
				await waitForAck(`${HUB}.allOff`, true);
				const paths = () => server.sent.map(command => command.path.split("/activities/")[1]);
				assert.deepStrictEqual(paths(), ["101/start", "101/stop"]);

				// It is unknown which of the two activities is running, so both are stopped.
				runActivity(RADIO);
				await waitForValue(`${HUB}.currentActivityId`, 102);
				server.sent = [];
				await setValue(`${HUB}.activities.TV.active`, true, false);
				await setValue(`${HUB}.currentActivityId`, 0, false);
				await waitFor("commands", () => server.sent.length >= 3);
				assert.deepStrictEqual(paths(), ["101/start", "101/stop", "102/stop"]);
				server.timeouts = [];
				runActivity(null);
				await waitForAck(`${HUB}.activities.TV.active`, false);
				await waitForAck(`${HUB}.currentActivityId`, 0);
			});

			it("shows no state of the hub after the connection was lost", async function () {
				this.timeout(40000);
				server.view = { app_connected: true };
				server.delays = { "/status": 1500 };
				server.requests = [];
				server.push(hubEvent("catalog_ready", { ready: true }));
				await waitFor("status", () => server.requests.includes(`/hubs/${HUB}/status`));
				server.silent = true;
				server.streams.forEach(socket => socket.destroy());
				await waitForValue(`${HUB}.info.catalogReady`, false);
				await pause(2000);
				assert.strictEqual(await getValue(`${HUB}.info.catalogReady`), false);
				assert.strictEqual(await getValue(`${HUB}.info.appConnected`), false);
				server.view = {};
				server.delays = {};
				server.silent = false;
				await waitForValue(`${HUB}.info.catalogReady`, true);
			});

			it("keeps a power state that changes while the hub is loading", async function () {
				this.timeout(30000);
				server.delays = { "/devices/1/commands": 2000 };
				server.requests = [];
				await setValue(`${HUB}.refresh`, true, false);
				await waitFor("running load", () => server.requests.includes(`/hubs/${HUB}/devices/1/commands`));
				// The server's list still contains the old state until the hub is asked.
				server.hubPower = { 1: 0 };
				await setValue(`${HUB}.devices.Screen.power`, false, false);
				const end = Date.now() + 7000;
				while (Date.now() < end) {
					assert.strictEqual(await getValue(`${HUB}.devices.Screen.power`), false);
					await pause(100);
				}
				server.delays = {};
			});

			it("reads the power states again when a power command timed out", async function () {
				this.timeout(60000);
				server.hubPower = { 1: 1 };
				await setValue(`${HUB}.devices.Screen.power`, true, false);
				await waitForAck(`${HUB}.devices.Screen.power`, true);
				// Wait for the reads that were planned before.
				await pause(12000);
				server.timeouts = ["/send"];
				server.hubPower = { 1: 0 };
				await setValue(`${HUB}.devices.Screen.power`, false, false);
				await waitForAck(`${HUB}.devices.Screen.power`, true);
				await waitForAck(`${HUB}.devices.Screen.power`, false);
				server.timeouts = [];
			});

			it("asks the hub for the power states after loading", async function () {
				this.timeout(30000);
				server.hubPower = { 1: 1 };
				await setValue(`${HUB}.refresh`, true, false);
				await waitForValue(`${HUB}.devices.Screen.power`, true);
			});

			it("keeps an activity switched off until the hub confirms the stop", async function () {
				this.timeout(30000);
				runActivity(TV);
				await waitForValue(`${HUB}.activities.TV.active`, true);
				await waitForValue(`${HUB}.currentActivityId`, 101);
				await setValue(`${HUB}.activities.TV.active`, false, false);
				await setValue(`${HUB}.currentActivityId`, 0, false);
				const end = Date.now() + 5500;
				while (Date.now() < end) {
					assert.strictEqual(await getValue(`${HUB}.activities.TV.active`), false);
					assert.strictEqual(await getValue(`${HUB}.currentActivityId`), 0);
					await pause(100);
				}
				runActivity(null);
				await waitForValue(`${HUB}.currentActivity`, "");
				runActivity(TV);
				await waitForValue(`${HUB}.currentActivityId`, 101);
				runActivity(null);
				await waitForValue(`${HUB}.currentActivityId`, 0);
			});

			it("keeps the last of two started activities", async function () {
				this.timeout(30000);
				server.data.activities.push({ activity_id: 102, name: "Radio", active: false });
				server.push(hubEvent("activity_list_updated"));
				await waitFor("new activity", () => getObject(`${HUB}.activities.Radio.start`));
				await pause(1000);
				server.sent = [];
				await setValue(`${HUB}.activities.TV.active`, true, false);
				await waitFor("first start", () => server.sent.length === 1);
				await setValue(`${HUB}.activities.Radio.active`, true, false);
				await waitFor("second start", () => server.sent.length === 2);
				runActivity(TV);
				await waitForValue(`${HUB}.currentActivity`, "TV");
				await pause(300);
				assert.strictEqual(await getValue(`${HUB}.activities.Radio.active`), true);
				await setValue(`${HUB}.allOff`, true, false);
				await waitFor("stop", () => server.sent.length === 3);
				assert.strictEqual(server.sent[2].path, `/hubs/${HUB}/activities/102/stop`);
				runActivity({ activity_id: 102, name: "Radio" });
				runActivity(null);
				await waitForValue(`${HUB}.activities.TV.active`, false);
			});

			it("follows an activity that is chosen on the remote while another one is starting", async function () {
				this.timeout(30000);
				server.sent = [];
				await setValue(`${HUB}.activities.TV.start`, true, false);
				await waitFor("start", () => server.sent.length === 1);
				runActivity({ activity_id: 102, name: "Radio" });
				await waitForValue(`${HUB}.currentActivityId`, 102);
				await setValue(`${HUB}.allOff`, true, false);
				await waitFor("stop", () => server.sent.length === 2);
				assert.strictEqual(server.sent[1].path, `/hubs/${HUB}/activities/102/stop`);
				runActivity(null);
				await waitForValue(`${HUB}.currentActivityId`, 0);
			});

			it("does not press a button when false is written", async () => {
				server.sent = [];
				for (const id of ["activities.TV.start", "allOff", "findRemote", "devices.Screen.commands.Power"]) {
					await setValue(`${HUB}.${id}`, false, false);
				}
				await setValue(`${HUB}.devices.Screen.power`, "false", false);
				await waitFor("power command", () => server.sent.length);
				await pause(300);
				assert.strictEqual(server.sent.length, 1);
				assert.deepStrictEqual(server.sent[0].body, { entity_id: 1, command_id: 199 });
			});

			it("shows the last of two events that arrive together", async () => {
				runActivity(TV);
				await waitForValue(`${HUB}.activities.TV.active`, true);
				runActivity(null);
				runActivity(TV);
				await pause(500);
				assert.strictEqual(await getValue(`${HUB}.currentActivityId`), 101);
				assert.strictEqual(await getValue(`${HUB}.currentActivity`), "TV");
				assert.strictEqual(await getValue(`${HUB}.activities.TV.active`), true);
				runActivity(null);
				await waitForValue(`${HUB}.activities.TV.active`, false);
			});

			it("keeps an activity change that arrives while the hub is loading", async function () {
				this.timeout(30000);
				server.delays = { "/devices": 2000 };
				server.requests = [];
				await setValue(`${HUB}.refresh`, true, false);
				await waitFor("running load", () => server.requests.includes(`/hubs/${HUB}/devices`));
				runActivity(TV);
				await waitForValue(`${HUB}.activities.TV.active`, true);
				server.delays = {};
				await waitFor("end of the load", () =>
					server.requests.includes(`/hubs/${HUB}/activities/101/favorites`),
				);
				await pause(1000);
				assert.strictEqual(await getValue(`${HUB}.currentActivityId`), 101);
				assert.strictEqual(await getValue(`${HUB}.activities.TV.active`), true);
			});

			it("ignores a value for currentActivityId that is not a number", async () => {
				const count = server.sent.length;
				for (const value of ["foo", null, 999]) {
					await setValue(`${HUB}.currentActivityId`, value, false);
					await waitForValue(`${HUB}.currentActivityId`, 101);
				}
				assert.strictEqual(server.sent.length, count);
			});

			it("presses the volume buttons one after another when a slider is moved", async function () {
				this.timeout(30000);
				server.sent = [];
				for (const value of [55, 60, 65, 70]) {
					await setValue(`${HUB}.remote.volume`, value, false);
				}
				await setValue(`${HUB}.remote.volumeUp`, true, false);
				await waitForValue(`${HUB}.remote.volume`, 50);
				await waitFor("presses", () => server.sent.length >= 9);
				await pause(1000);
				// 50 -> 55 -> 70 with 3 presses per 10, and 3 presses for volumeUp
				assert.strictEqual(server.sent.length, 2 + 4 + 3);
				server.sent.forEach((press, i) => {
					assert.deepStrictEqual(press.body, { entity_id: 101, command_id: 0xb6 });
					assert.ok(!i || press.at - server.sent[i - 1].at >= 350, `press ${i} follows too closely`);
				});
			});

			it("drops commands that waited for a command without an answer", async function () {
				this.timeout(40000);
				server.delays = { "/send": 20000 };
				server.sent = [];
				for (const id of ["remote.up", "remote.down", "devices.Screen.commands.Power"]) {
					await setValue(`${HUB}.${id}`, true, false);
				}
				await pause(16000);
				server.delays = {};
				assert.strictEqual(server.sent.length, 1);
				await setValue(`${HUB}.remote.left`, true, false);
				await waitFor("next command", () => server.sent.length === 2);
			});

			it("sends commands one after another in the order they were written", async () => {
				server.delays = { "/send": 30, "/activities/101/start": 200 };
				server.sent = [];
				server.parallel = 0;
				const values = [true, false, true, true, false];
				for (const value of values) {
					await setValue(`${HUB}.devices.Screen.power`, value, false);
				}
				await setValue(`${HUB}.activities.TV.start`, true, false);
				await setValue(`${HUB}.allOff`, true, false);
				await waitFor("commands", () => server.sent.length === 7);
				server.delays = {};
				assert.strictEqual(server.parallel, 1);
				assert.deepStrictEqual(
					server.sent.slice(0, 5).map(command => command.body.command_id),
					values.map(value => (value ? 198 : 199)),
				);
				assert.ok(server.sent[5].path.endsWith("/activities/101/start"));
				assert.ok(server.sent[6].path.endsWith("/activities/101/stop"));
				runActivity(null);
				runActivity(TV);
				await waitForValue(`${HUB}.currentActivityId`, 101);
			});

			it("keeps the order when remote buttons and other commands are mixed", async () => {
				server.sent = [];
				for (const id of [
					"remote.home",
					"remote.down",
					"remote.ok",
					"devices.Screen.commands.Power",
					"allOff",
				]) {
					await setValue(`${HUB}.${id}`, true, false);
				}
				await waitFor("commands", () => server.sent.length === 5);
				assert.deepStrictEqual(
					server.sent.map(command => command.body?.command_id ?? "stop"),
					[0xb4, 0xb2, 0xb0, 1, "stop"],
				);
				runActivity(null);
				await waitForValue(`${HUB}.currentActivityId`, 0);
			});

			it("does not confirm an older value when a state is written twice", async () => {
				server.sent = [];
				await setValue(`${HUB}.activities.TV.active`, false, false);
				await setValue(`${HUB}.activities.TV.active`, true, false);
				await waitFor("start", () => server.sent.length === 1);
				await pause(500);
				assert.strictEqual(await getValue(`${HUB}.activities.TV.active`), true);
				runActivity(TV);
				await waitForValue(`${HUB}.currentActivityId`, 101);
			});

			it("forgets that it muted when the mute button is pressed", async function () {
				this.timeout(30000);
				server.sent = [];
				await setValue(`${HUB}.remote.volume`, 0, false);
				await waitFor("mute", () => server.sent.length === 1);
				await setValue(`${HUB}.remote.mute`, true, false);
				await waitForValue(`${HUB}.remote.volume`, 50);
				await pause(3100);
				await setValue(`${HUB}.remote.volume`, 60, false);
				await waitFor("volume up", () => server.sent.length === 5);
				assert.deepStrictEqual(
					server.sent.map(press => press.body.command_id),
					[0xb8, 0xb8, 0xb6, 0xb6, 0xb6],
				);
			});

			it("lets the server read the hub again with refresh", async function () {
				this.timeout(30000);
				server.onRefresh = () => {
					server.data.devices = [
						...server.data.devices,
						{ ...server.data.devices[1], device_id: 9, name: "New" },
					];
				};
				await setValue(`${HUB}.refresh`, true, false);
				await waitFor("new device", () => getObject(`${HUB}.devices.New.commands.Power`));
				server.onRefresh = () => undefined;
				server.data.devices = server.data.devices.filter(device => device.device_id !== 9);

				// Without the needed token only the stored data is loaded.
				server.claimed = true;
				await setValue(`${HUB}.refresh`, true, false);
				await waitFor("removed device", async () => !(await getObject(`${HUB}.devices.New`)));
				server.claimed = false;
			});

			it("deletes favorites only when the hub can be read", async function () {
				this.timeout(40000);
				const favorite = `${HUB}.activities.TV.favorites.ARD`;
				const load = async () => {
					server.requests = [];
					await setValue(`${HUB}.refresh`, true, false);
					await waitFor("load", () => server.requests.includes(`/hubs/${HUB}/entities/101/buttons`));
					await pause(1000);
				};
				server.data.favorites = [{ device_id: 1, command_id: 5, label: "ARD" }];
				await setValue(`${HUB}.refresh`, true, false);
				await waitFor("favorite", () => getObject(favorite));
				server.data.favorites = [];
				server.failing = ["/entities/101/buttons"];
				await load();
				assert.ok(await getObject(favorite));
				// The server leaves out favorites whose command it cannot read.
				server.failing = ["/devices/1/commands"];
				await load();
				assert.ok(await getObject(favorite));
				server.failing = [];
				await load();
				assert.ok(!(await getObject(favorite)));
			});

			it("removes a deleted activity from the list of currentActivityId", async function () {
				this.timeout(60000);
				const states = async () => (await getObject(`${HUB}.currentActivityId`)).common.states;
				const reload = () => server.push(hubEvent("activity_list_updated"));
				assert.strictEqual((await states())["102"], "Radio");
				await extend(`${HUB}.currentActivityId`, { smartName: { de: "Aktivität" } });
				server.data.activities.pop();
				reload();
				await waitFor("deleted activity", async () => !("102" in (await states())));
				assert.deepStrictEqual(await states(), { 0: "Off", 101: "TV" });
				const { common } = await getObject(`${HUB}.currentActivityId`);
				assert.deepStrictEqual(common.smartName, { de: "Aktivität" });
			});

			it("keeps commands working when their list cannot be read, and tries again", async function () {
				this.timeout(90000);
				server.failing = ["/devices/1/commands", "/devices/3/commands"];
				server.data.devices.push({ ...server.data.devices[0], device_id: 3, name: "Player" });
				server.push(hubEvent("snapshot_changed"));
				await waitFor("new device", () => getObject(`${HUB}.devices.Player.power`));
				await pause(1000);
				assert.ok(!(await getObject(`${HUB}.devices.Player.commands`)));
				const count = server.sent.length;
				await setValue(`${HUB}.devices.Screen.commands.Power`, true, false);
				await waitFor("command", () => server.sent.length > count);
				server.failing = [];
				await waitFor("retry", () => getObject(`${HUB}.devices.Player.commands.Power`), 60000);
			});

			it("keeps everything when the server reports no hubs, and only custom settings when the hub was replaced", async function () {
				this.timeout(60000);
				await extend(`${HUB}.currentActivity`, { custom: { "history.0": { enabled: true } } });
				server.data.hubs = [];
				server.push({ type: "server_event", hub_id: HUB, kind: "hub_removed" });
				await waitForValue(`${HUB}.info.unreachable`, true);
				await pause(3000);
				assert.ok(await getObject(`${HUB}.devices.Screen.power`));

				server.data.hubs = ["ffeeddccbbaa"];
				server.push({ type: "server_event", hub_id: "ffeeddccbbaa", kind: "hub_added" });
				await waitFor("new hub", () => getObject("ffeeddccbbaa.devices.Screen.power"));
				assert.ok(!(await getObject(`${HUB}.devices.Screen.power`)));
				assert.ok(!(await getObject(`${HUB}.info.connected`)));
				assert.ok(await getObject(HUB));
				assert.ok(await getObject(`${HUB}.currentActivity`));
			});

			it("creates no objects for a hub that is removed while it is loading", async function () {
				this.timeout(60000);
				const old = "ffeeddccbbaa";
				server.delays = { "/devices": 4000 };
				server.requests = [];
				await setValue(`${old}.refresh`, true, false);
				await waitFor("running load", () => server.requests.includes(`/hubs/${old}/devices`));
				// A command that is confirmed after the removal must not leave a state behind.
				server.delays["/send"] = 3000;
				await setValue(`${old}.devices.Screen.commands.Power`, true, false);
				await pause(300);
				server.data.hubs = ["001122334455"];
				server.push({ type: "server_event", hub_id: old, kind: "hub_removed" });
				server.running = TV;
				// The running activity is known before all lists have been read.
				await waitForValue("001122334455.currentActivityId", 101);
				assert.ok(!(await getObject("001122334455.devices.Screen.power")));
				server.delays = {};
				await waitFor("new hub", () => getObject("001122334455.devices.Screen.power"));
				await pause(4000);
				// The lists of the removed hub are not read any further.
				assert.deepStrictEqual(
					server.requests.filter(path => path.startsWith(`/hubs/${old}/`) && path.endsWith("/commands")),
					[],
				);
				assert.ok(!(await getObject(old)));
				assert.ok(!(await getObject(`${old}.devices.Screen.power`)));
				assert.ok(!(await getObject(`${old}.info.connected`)));
				const left = await promise(cb =>
					harness.states.getState(`${NS}.${old}.devices.Screen.commands.Power`, cb),
				);
				assert.ok(!left);
			});

			it("shows no connection after the instance was stopped", async function () {
				this.timeout(30000);
				await waitForValue("001122334455.info.connected", true);
				await harness.stopAdapter();
				assert.strictEqual(await getValue("info.connection"), false);
				assert.strictEqual(await getValue("001122334455.info.connected"), false);
				assert.strictEqual(await getValue("001122334455.info.unreachable"), true);
			});
		});

		suite("With two activities", getHarness => {
			let harness;
			let server;
			let seq = 0;
			const TV = { activity_id: 101, name: "TV" };
			const RADIO = { activity_id: 102, name: "Radio" };
			const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
			const getState = id => promise(cb => harness.states.getState(`${NS}.${HUB}.${id}`, cb));
			const setValue = (id, val, ack = false) =>
				promise(cb => harness.states.setState(`${NS}.${HUB}.${id}`, { val, ack }, cb));
			const waitForValue = (id, value) =>
				waitFor(`${id} = ${value}`, async () => {
					const state = await getState(id);
					return state?.ack && state.val === value;
				});
			const hubEvent = (kind, payload) =>
				server.push({ type: "hub_event", hub_id: HUB, event: { seq: ++seq, kind, payload } });
			const runActivity = async activity => {
				server.running = activity;
				hubEvent("activity_changed", activity ?? { activity_id: null, name: null });
				await waitForValue("currentActivity", activity?.name ?? "");
			};
			const sent = () => server.sent.map(({ path, body }) => body?.command_id ?? path.split("/activities/")[1]);

			before(async function () {
				this.timeout(60000);
				harness = getHarness();
				server = new MockServer();
				server.data.activities.push({ activity_id: 102, name: "Radio", active: false });
				server.data.activities.push({ activity_id: 103, name: "Game", active: false });
				server.view = { catalog_ready: false, running_activity: null };
				server.failing = ["/activities"];
				const serverUrl = await server.start();
				await harness.changeAdapterConfig("sofabaton", { native: { serverUrl, reconnectInterval: 1 } });
				await harness.startAdapterAndWait(true);
			});

			beforeEach(() => {
				server.sent = [];
			});

			after(() => server.stop());

			it("does not confirm a value for currentActivityId before the running activity is known", async function () {
				this.timeout(30000);
				await waitForValue("info.connected", true);
				for (const value of [102, 0]) {
					await setValue("currentActivityId", value);
					await pause(500);
					const { val, ack } = await getState("currentActivityId");
					assert.deepStrictEqual({ val, ack }, { val: value, ack: false });
				}
				assert.strictEqual(server.sent.length, 0);
				server.view = {};
				server.running = TV;
				hubEvent("catalog_ready", { ready: true });
				await waitForValue("currentActivityId", 101);
			});

			it("does not claim that an activity is missing before the activities have been read", async function () {
				this.timeout(60000);
				await waitForValue("info.model", "X1S");
				const dir = path.join(harness.testDir, "log");
				const messages = () =>
					fs
						.readdirSync(dir)
						.filter(name => /^iobroker.*\.log$/.test(name))
						.map(name => fs.readFileSync(path.join(dir, name), "utf8"))
						.join("\n")
						.split("currentActivityId not sent, the activities have not been loaded yet").length;
				const before = messages();
				await setValue("currentActivityId", 102);
				await waitFor("message", () => messages() > before);
				server.failing = [];
				await setValue("refresh", true);
				await waitFor("activities", () =>
					promise(cb => harness.objects.getObject(`${NS}.${HUB}.activities.Radio.start`, cb)),
				);
				await waitForValue("activities.TV.active", true);
			});

			it("ignores remote buttons while another activity is starting", async function () {
				this.timeout(30000);
				await setValue("activities.Radio.active", true);
				await setValue("remote.ok", true);
				await pause(500);
				assert.deepStrictEqual(sent(), ["102/start"]);
				await runActivity(RADIO);
				await setValue("remote.ok", true);
				await waitForValue("remote.ok", true);
				assert.deepStrictEqual(sent(), ["102/start", 0xb0]);
			});

			it("does not keep the mute of an activity that was replaced meanwhile", async function () {
				this.timeout(30000);
				server.delays = { "/send": 1000 };
				await setValue("remote.volume", 0);
				await waitFor("mute", () => server.sent.length);
				await runActivity(TV);
				await waitForValue("remote.volume", 50);
				server.delays = {};
				await setValue("remote.volume", 60);
				await waitForValue("remote.volume", 50);
				assert.deepStrictEqual(sent(), [0xb8, 0xb6, 0xb6, 0xb6]);
			});

			it("presses as often for a slowly moved slider as for one change", async function () {
				this.timeout(30000);
				for (let value = 51; value <= 60; value++) {
					await setValue("remote.volume", value);
					await pause(300);
				}
				await waitForValue("remote.volume", 50);
				assert.deepStrictEqual(sent(), [0xb6, 0xb6, 0xb6]);
			});

			it("does not reset written states while their commands are waiting", async function () {
				this.timeout(40000);
				await setValue("remote.volume", 75);
				await setValue("activities.Radio.active", true);
				await setValue("currentActivityId", 102);
				await setValue("devices.Screen.power", false);
				server.hubPower = { 1: 1 };
				while (sent().filter(command => command === 0xb6).length < 8) {
					hubEvent("activity_changed", TV);
					await pause(200);
					assert.strictEqual((await getState("activities.Radio.active")).val, true);
					assert.strictEqual((await getState("currentActivityId")).val, 102);
					assert.strictEqual((await getState("devices.Screen.power")).val, false);
				}
				server.hubPower = { 1: 0 };
				await waitFor("commands", () => server.sent.length === 11);
				assert.deepStrictEqual(sent().slice(8), ["102/start", "102/start", 199]);
				await runActivity(RADIO);
				await waitForValue("activities.Radio.active", true);
				await waitForValue("currentActivityId", 102);
				await runActivity(TV);
				await waitForValue("currentActivityId", 101);
			});

			it("shows the end of an activity while another one is starting", async function () {
				this.timeout(30000);
				await setValue("activities.Radio.start", true);
				await waitForValue("activities.Radio.start", true);
				await runActivity(null);
				await waitForValue("currentActivityId", 0);
				await runActivity(RADIO);
				await runActivity(TV);
				await waitForValue("currentActivityId", 101);
			});

			it("can switch off the running activity after a start was cancelled", async function () {
				this.timeout(30000);
				for (const value of [true, false]) {
					await setValue("activities.Radio.active", value);
				}
				await setValue("activities.TV.active", false);
				await waitFor("commands", () => server.sent.length === 3);
				assert.deepStrictEqual(sent(), ["102/start", "102/stop", "101/stop"]);
				await runActivity(null);
				await waitForValue("activities.TV.active", false);
			});

			it("does not stop an activity that is started on the remote after allOff", async function () {
				this.timeout(30000);
				for (const id of ["activities.TV.start", "activities.Radio.start", "allOff"]) {
					await setValue(id, true);
				}
				await waitFor("commands", () => server.sent.length === 3);
				// The status is read 4 s later and says that nothing is running.
				await pause(5000);
				await runActivity(TV);
				await waitForValue("activities.TV.active", true);
				await waitForValue("currentActivityId", 101);
				await pause(1000);
				assert.strictEqual(server.sent.length, 3);
			});

			it("follows the remote at once when it interrupts a start", async function () {
				this.timeout(30000);
				await setValue("activities.TV.start", true);
				await waitForValue("activities.TV.start", true);
				await runActivity(RADIO);
				await setValue("currentActivityId", 103);
				await waitForValue("currentActivityId", 103);
				await runActivity(TV);
				await waitForValue("currentActivityId", 101);
				await setValue("remote.ok", true);
				await waitForValue("remote.ok", true);
				await runActivity(RADIO);
				await setValue("allOff", true);
				await waitFor("stop", () => server.sent.length === 4);
				// The start of TV was finished before, so this is a new choice.
				await runActivity(TV);
				await pause(500);
				assert.deepStrictEqual(sent(), ["101/start", "103/start", 0xb0, "102/stop"]);
				await waitForValue("activities.TV.active", true);
			});

			it("switches off an activity that is reported instead of the one that was started again", async function () {
				this.timeout(30000);
				for (const id of ["activities.Radio.start", "activities.TV.start", "allOff"]) {
					await setValue(id, true);
				}
				await waitFor("commands", () => server.sent.length === 3);
				await runActivity(RADIO);
				await waitFor("stop", () => server.sent.length === 4);
				assert.deepStrictEqual(sent(), ["102/start", "101/start", "101/stop", "102/stop"]);
				await runActivity(null);
				await runActivity(TV);
				await waitForValue("activities.TV.active", true);
			});

			it("does not use the older list of the server when the app connects after a power command", async function () {
				this.timeout(40000);
				await pause(11000);
				server.hubPower = {};
				server.data.devices[0].power_state = 1;
				await setValue("devices.Screen.power", false);
				await waitForValue("devices.Screen.power", false);
				server.data.devices[0].power_state = 1;
				server.view = { mode: "observe", controllable: false, app_connected: true };
				hubEvent("app_state", { connected: true });
				await waitForValue("info.mode", "observe");
				await pause(7000);
				assert.strictEqual((await getState("devices.Screen.power")).val, false);
				server.hubPower = { 1: 1 };
				server.view = {};
				hubEvent("app_state", { connected: false });
				await waitForValue("devices.Screen.power", true);
			});

			it("takes over a new name of the hub with refresh", async function () {
				this.timeout(30000);
				const name = async () =>
					(await promise(cb => harness.objects.getObject(`${NS}.${HUB}`, cb))).common.name;
				server.data.ownName = "Living room";
				await setValue("refresh", true);
				await waitForValue("info.name", "Living room");
				assert.strictEqual(await name(), "Mock hub");
				server.data.hubName = null;
				server.push({ type: "server_event", hub_id: HUB, kind: "hub_enabled" });
				await waitFor("name of the hub", async () => (await name()) === "Living room");
				server.data.ownName = "Kitchen";
				await setValue("refresh", true);
				await waitFor("new name", async () => (await name()) === "Kitchen");
			});

			it("switches everything off when the hub did not carry out the last start", async function () {
				this.timeout(40000);
				// The TV is running and stays on.
				await setValue("activities.Radio.start", true);
				await waitForValue("activities.Radio.start", true);
				await setValue("allOff", true);
				await waitFor("second stop", () => server.sent.length === 3);
				await pause(5000);
				assert.deepStrictEqual(sent(), ["102/start", "102/stop", "101/stop"]);
				await runActivity(null);
				await waitForValue("activities.TV.active", false);
				await waitForValue("currentActivityId", 0);
			});

			it("switches off an activity that finishes starting after allOff", async function () {
				this.timeout(40000);
				await setValue("activities.TV.start", true);
				await waitForValue("activities.TV.start", true);
				server.timeouts = ["/activities/102/start"];
				await setValue("activities.Radio.start", true);
				await waitFor("starts", () => server.sent.length === 2);
				await setValue("allOff", true);
				await waitForValue("allOff", true);
				server.timeouts = [];
				await runActivity(TV);
				await waitFor("stop", () => server.sent.length === 4);
				assert.deepStrictEqual(sent(), ["101/start", "102/start", "102/stop", "101/stop"]);
				await runActivity(null);
				await waitForValue("activities.TV.active", false);
				// A start after that is not stopped any more.
				await runActivity(TV);
				await pause(1000);
				assert.strictEqual(server.sent.length, 4);
			});
		});

		suite("With a cyclic power refresh", getHarness => {
			it("does not reset a device that was just switched", async function () {
				this.timeout(70000);
				const harness = getHarness();
				const server = new MockServer();
				const serverUrl = await server.start();
				const id = `${NS}.${HUB}.devices.Screen.power`;
				const power = () => promise(cb => harness.states.getState(id, cb));
				const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
				await harness.changeAdapterConfig("sofabaton", { native: { serverUrl, powerPollInterval: 30 } });
				await harness.startAdapterAndWait();
				await waitFor("connection", () => server.requests.length);
				const start = Date.now();
				await pause(28000);
				await promise(cb => harness.states.setState(id, { val: false, ack: false }, cb));
				await waitFor("command", () => server.sent.length);
				// The hub needs some seconds until it reports the new state.
				setTimeout(() => (server.hubPower = { 1: 0 }), 3500);
				while (Date.now() < start + 36000) {
					assert.strictEqual((await power()).val, false);
					await pause(100);
				}
				await server.stop();
			});
		});
	},
});
