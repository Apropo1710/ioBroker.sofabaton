import { expect } from "chai";
import { createSocket } from "node:dgram";
import { discoverServers, urlFromRecord } from "./discovery";

describe("discovery", () => {
	it("prefers TXT base_url", () => {
		expect(
			urlFromRecord({ port: 8480, addresses: ["10.0.0.2"], txt: { base_url: "https://sb.example/" } }),
		).to.equal("https://sb.example");
	});

	it("uses the IPv4 address and port", () => {
		expect(urlFromRecord({ port: 8480, addresses: ["fe80::1", "192.168.1.10"], host: "nas.local" })).to.equal(
			"http://192.168.1.10:8480",
		);
	});

	it("falls back to the host name", () => {
		expect(urlFromRecord({ port: 8480, host: "nas.local." })).to.equal("http://nas.local:8480");
		expect(urlFromRecord({ port: 0, host: "nas.local" })).to.equal(null);
	});

	it("survives an mDNS port that another program uses exclusively", async () => {
		const blocker = createSocket("udp4");
		await new Promise<void>(resolve => blocker.bind(0, resolve));
		try {
			const timers = {
				schedule: (callback: () => void, ms: number) => setTimeout(callback, ms),
				cancel: () => undefined,
			};
			expect(
				await discoverServers(timers, new AbortController().signal, 500, blocker.address().port),
			).to.deep.equal([]);
		} finally {
			blocker.close();
		}
	});

	it("ends the search when the adapter stops", async () => {
		const stopping = new AbortController();
		const timers = { schedule: () => undefined, cancel: () => undefined };
		const search = discoverServers(timers, stopping.signal, 60000, 0);
		stopping.abort();
		expect(await search).to.deep.equal([]);
	});
});
