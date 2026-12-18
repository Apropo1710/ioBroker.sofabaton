const path = require("path");
const { tests } = require("@iobroker/testing");

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, ".."), {
	defineAdditionalTests({ suite }) {
		suite("Obsolete smart names", getHarness => {
			it("are removed once at the first start", async function () {
				this.timeout(60000);
				const harness = getHarness();
				const id = "sofabaton.0.hub.activities.tv.active";
				await new Promise((resolve, reject) =>
					harness.objects.setObject(
						id,
						{
							type: "state",
							common: {
								name: "Activity running",
								type: "boolean",
								role: "switch",
								read: true,
								write: true,
								smartName: { de: "Fernsehen", smartType: "SWITCH" },
							},
							native: {},
						},
						err => (err ? reject(err) : resolve()),
					),
				);
				await harness.startAdapterAndWait();
				await new Promise(resolve => setTimeout(resolve, 3000));
				const obj = await new Promise((resolve, reject) =>
					harness.objects.getObject(id, (err, o) => (err ? reject(err) : resolve(o))),
				);
				const instance = await new Promise((resolve, reject) =>
					harness.objects.getObject("system.adapter.sofabaton.0", (err, o) => (err ? reject(err) : resolve(o))),
				);
				console.log("OBJ", JSON.stringify(obj && obj.common), "FLAG", instance.native.legacySmartNamesRemoved);
				if (!obj || "smartName" in obj.common) {
					throw new Error("smartName was not removed");
				}
			});
		});
		suite("Instance object names", getHarness => {
			it("are brought up to date at the start", async function () {
				this.timeout(60000);
				const harness = getHarness();
				const id = "sofabaton.0.info.connection";
				await new Promise((resolve, reject) =>
					harness.objects.setObject(
						id,
						{
							type: "state",
							common: {
								name: { en: "Connected", de: "Verbunden" },
								type: "boolean",
								role: "indicator.connected",
								read: true,
								write: false,
							},
							native: {},
						},
						err => (err ? reject(err) : resolve()),
					),
				);
				await harness.startAdapterAndWait();
				await new Promise(resolve => setTimeout(resolve, 3000));
				const obj = await new Promise((resolve, reject) =>
					harness.objects.getObject(id, (err, o) => (err ? reject(err) : resolve(o))),
				);
				const languages = Object.keys(obj.common.name);
				if (languages.length < 11) {
					throw new Error(`name only has ${languages.join(", ")}`);
				}
			});
		});
	},
});
