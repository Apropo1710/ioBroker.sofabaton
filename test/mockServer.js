const crypto = require("node:crypto");
const http = require("node:http");

/**
 * Small stand-in for the Sofabaton X Server: the REST endpoints the adapter reads
 * and the event stream. `data` can be changed while the server is running.
 */
class MockServer {
	constructor() {
		this.data = {
			hubs: ["aabbccddeeff"],
			favorites: [],
			/** Name entered in the server */
			hubName: "Mock hub",
			/** Name in the hub */
			ownName: "Mock hub",
			activities: [{ activity_id: 101, name: "TV", active: false }],
			devices: [
				{ device_id: 1, name: "Screen", brand: "LG", device_class: "tv", power_state: 1, idle_behavior: 1 },
				{ device_id: 2, name: "Lamp", brand: null, device_class: null, power_state: null, idle_behavior: 0 },
			],
		};
		/** true: requests fail, but open event streams stay open without a close, like after a lost network */
		this.silent = false;
		/** Paths below the hub that answer with an error, e.g. "/devices" */
		this.failing = [];
		/** Milliseconds until a path below the hub answers, e.g. { "/devices": 2000 } */
		this.delays = {};
		/** Command paths below the hub that are executed, but answered with a timeout of the hub, e.g. "/send" */
		this.timeouts = [];
		/** Activity id and name, or null */
		this.running = null;
		/** Overrides fields of the hub status */
		this.view = {};
		this.requests = [];
		/** Power states in the hub by device id; the device list shows them after a read with refresh=true */
		this.hubPower = {};
		/** Milliseconds until the hub confirms the start of an activity, null: never */
		this.startTime = null;
		/** Reading the hub again needs a token */
		this.claimed = false;
		/** Called when the hub is read again, can change `data` */
		this.onRefresh = () => undefined;
		/** Most POST requests that were open at the same time */
		this.parallel = 0;
		this.open = 0;
		this.sent = [];
		this.sockets = new Set();
		this.streams = new Set();
		this.streamCount = 0;
		this.server = http.createServer((req, res) => this.onRequest(req, res));
		this.server.on("connection", socket => {
			this.sockets.add(socket);
			socket.on("error", () => undefined);
			socket.on("close", () => this.sockets.delete(socket));
		});
		this.server.on("upgrade", (req, socket) => this.onUpgrade(req, socket));
	}

	async start(port = 0) {
		await new Promise(resolve => this.server.listen(port, "127.0.0.1", resolve));
		return `http://127.0.0.1:${this.server.address().port}`;
	}

	async stop() {
		const closed = new Promise(resolve => this.server.close(resolve));
		this.sockets.forEach(socket => socket.destroy());
		await closed;
	}

	status(hubId) {
		return {
			hub_id: hubId,
			enabled: true,
			status: {
				hub_connected: true,
				app_connected: false,
				controllable: true,
				mode: "control",
				hub_version: "X1S",
				catalog_ready: true,
				running_activity: this.running,
				...this.view,
			},
		};
	}

	reply(method, path) {
		const { hubs, activities, devices } = this.data;
		if (path === "/server") {
			return { name: "mock", version: "0.3.0", api_version: "1", api_path: "/api/v1", instance_id: "mock" };
		}
		if (path === "/hubs") {
			return hubs.map(id => ({ ...this.status(id), hub_name: "Mock", config: { name: this.data.hubName } }));
		}
		const match = /^\/hubs\/([^/]+)(\/.*)$/.exec(path);
		if (!match) {
			return undefined;
		}
		const sub = match[2];
		if (method === "POST") {
			const id = Number(/^\/activities\/(\d+)\/start$/.exec(sub)?.[1]);
			if (id && this.startTime !== null) {
				setTimeout(() => this.onStarted?.(id), this.startTime);
			}
			return { accepted: true, mode: "control" };
		}
		if (this.failing.includes(sub)) {
			return undefined;
		}
		if (sub === "/status") {
			return this.status(match[1]);
		}
		if (sub === "/info") {
			return { known: true, model: "X1S", name: this.data.ownName, mac: null, firmware_version: 1 };
		}
		if (sub === "/activities") {
			return activities;
		}
		if (sub === "/devices") {
			return devices;
		}
		if (/^\/devices\/\d+\/commands$/.test(sub)) {
			return [{ command_id: 1, label: "Power" }];
		}
		if (/^\/activities\/\d+\/favorites$/.test(sub)) {
			return this.data.favorites;
		}
		if (/^\/(activities\/\d+\/macros|entities\/\d+\/buttons)$/.test(sub)) {
			return [];
		}
		return undefined;
	}

	onRequest(req, res) {
		let body = "";
		req.on("data", chunk => (body += chunk));
		req.on("end", () => {
			if (this.silent) {
				req.socket.destroy();
				return;
			}
			const url = new URL(req.url, "http://localhost");
			if (url.searchParams.get("refresh") === "true") {
				this.data.devices = this.data.devices.map(device => ({
					...device,
					power_state: this.hubPower[device.device_id] ?? device.power_state,
				}));
			}
			const path = url.pathname.replace(/^\/api\/v1/, "");
			const refresh = path.endsWith("/snapshot/refresh");
			if (refresh && this.claimed) {
				this.requests.push(path);
				res.writeHead(401, { "content-type": "application/json" });
				res.end(JSON.stringify({ type: "auth_required", title: "Sign in", status: 401 }));
				return;
			}
			if (refresh) {
				setTimeout(() => {
					this.onRefresh();
					const job = { job_id: "1", kind: "refresh", status: "done", error: null };
					this.push({ type: "job_event", hub_id: path.split("/")[2], job });
				}, 100);
			} else if (req.method === "POST") {
				this.parallel = Math.max(this.parallel, ++this.open);
				res.on("close", () => this.open--);
				this.sent.push({ path, body: body ? JSON.parse(body) : null, at: Date.now() });
			}
			if (req.method === "POST" && this.timeouts.includes(path.replace(/^\/hubs\/[^/]+/, ""))) {
				this.requests.push(path);
				res.writeHead(504, { "content-type": "application/json" });
				res.end(JSON.stringify({ type: "hub_timeout", title: "Hub timeout", status: 504 }));
				return;
			}
			const answer = this.reply(req.method, path);
			const text = JSON.stringify(answer ?? { type: "not_found", title: "Not found", status: 404 });
			setTimeout(
				() => {
					res.writeHead(answer === undefined ? 404 : 200, { "content-type": "application/json" });
					res.end(text);
				},
				this.delays[path.replace(/^\/hubs\/[^/]+/, "")] ?? 0,
			);
			this.requests.push(path);
		});
	}

	onUpgrade(req, socket) {
		if (this.silent) {
			socket.destroy();
			return;
		}
		const accept = crypto
			.createHash("sha1")
			.update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
			.digest("base64");
		socket.write(
			`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
		);
		this.streamCount++;
		this.streams.add(socket);
		// The adapter only sends a close frame; answer it by closing, unless it plays dead.
		socket.on("data", () => !this.silent && socket.end());
		socket.on("close", () => this.streams.delete(socket));
		this.push({ type: "hello", server_version: "0.3.0", api_version: "1", instance_id: "mock", hubs: [] });
	}

	push(message) {
		const payload = Buffer.from(JSON.stringify(message));
		const header =
			payload.length < 126
				? Buffer.from([0x81, payload.length])
				: Buffer.from([0x81, 126, payload.length >> 8, payload.length & 0xff]);
		this.streams.forEach(socket => socket.write(Buffer.concat([header, payload])));
	}
}

module.exports = { MockServer };
