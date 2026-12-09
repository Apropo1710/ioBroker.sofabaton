import { expect } from "chai";
import { urlFromRecord } from "./discovery";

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
});
