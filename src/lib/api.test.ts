import { expect } from "chai";
import { ApiError, SofabatonApi, eventsUrl, hasPowerControl, normalizeBaseUrl } from "./api";

function fakeFetch(status: number, body: unknown, calls: { url: string; init?: RequestInit }[]): typeof fetch {
	return (url: string | URL | Request, init?: RequestInit) => {
		calls.push({ url: url instanceof Request ? url.url : url.toString(), init });
		return Promise.resolve(new Response(body === undefined ? "" : JSON.stringify(body), { status }));
	};
}

describe("api", () => {
	it("normalises server URLs", () => {
		expect(normalizeBaseUrl("192.168.1.10")).to.equal("http://192.168.1.10:8480");
		expect(normalizeBaseUrl("http://nas:8480/")).to.equal("http://nas:8480");
		expect(normalizeBaseUrl("http://nas:8480/ui/")).to.equal("http://nas:8480");
		expect(normalizeBaseUrl("http://nas:8480/api/v1")).to.equal("http://nas:8480");
		expect(normalizeBaseUrl("https://home.example/sofabaton/")).to.equal("https://home.example/sofabaton");
		expect(normalizeBaseUrl("http://nas:8480/?a=b#c")).to.equal("http://nas:8480");
		expect(normalizeBaseUrl("  ")).to.equal("");
		expect(normalizeBaseUrl("[::1]")).to.equal("http://[::1]:8480");
	});

	it("accepts the address of the control panel and does not change a result any more", () => {
		for (const input of [
			"http://nas:8480/ui/#/e26a44861b45/hub/activities",
			"http://nas:8480/ui/?a=b",
			"http://nas:8480/ui/api/v1",
			"http://nas:8480/ui//",
			"nas/ui/#/",
			"nas",
		]) {
			expect(normalizeBaseUrl(input)).to.equal("http://nas:8480");
		}
		const proxy = normalizeBaseUrl("https://home.example/sofabaton/ui/#/");
		expect(proxy).to.equal("https://home.example/sofabaton");
		expect(normalizeBaseUrl(proxy)).to.equal(proxy);
		expect(normalizeBaseUrl("http://ui:8480")).to.equal("http://ui:8480");
		expect(normalizeBaseUrl("http://ui")).to.equal("http://ui:8480");
		expect(normalizeBaseUrl(`http://nas:8480${"/".repeat(1000)}x`)).to.match(/x$/);
	});

	it("rejects a URL with a password without showing it", () => {
		expect(() => normalizeBaseUrl("http://user:geheim@nas:8480"))
			.to.throw("not supported")
			.with.property("message")
			.that.does.not.contain("geheim");
		for (const url of ["ws://user:geheim@nas", "http:/user:geheim@nas", "user:geheim@nas"]) {
			expect(() => normalizeBaseUrl(url)).to.throw("not supported");
		}
		expect(() => normalizeBaseUrl("ws://nas:8480")).to.throw("http://");
		expect(() => normalizeBaseUrl("http:/nas:8480")).to.throw("http://");
	});

	it("keeps an explicit default port, also when normalised twice", () => {
		for (const url of ["http://nas:80", "http://[::1]:80", "https://nas:443", "http://nas:80/sb"]) {
			expect(normalizeBaseUrl(`${url}/`)).to.equal(url);
			expect(normalizeBaseUrl(normalizeBaseUrl(url))).to.equal(url);
		}
		expect(normalizeBaseUrl("nas:80")).to.equal("http://nas:80");
	});

	it("derives the event stream URL", () => {
		expect(eventsUrl("http://nas:8480")).to.equal("ws://nas:8480/api/v1/events");
		expect(eventsUrl("https://home.example/sb")).to.equal("wss://home.example/sb/api/v1/events");
	});

	it("knows which devices have power macros", () => {
		expect(hasPowerControl({ idle_behavior: 1 })).to.equal(true);
		expect(hasPowerControl({ idle_behavior: 3 })).to.equal(true);
		expect(hasPowerControl({ idle_behavior: 0 })).to.equal(false);
		expect(hasPowerControl({ idle_behavior: null })).to.equal(true);
	});

	it("sends commands with the token", async () => {
		const calls: { url: string; init?: RequestInit }[] = [];
		const api = new SofabatonApi({
			baseUrl: "http://nas:8480",
			token: "sbx_test",
			fetchImpl: fakeFetch(202, { accepted: true, mode: "control" }, calls),
		});
		const result = await api.send("e26a44861b45", 7, 3);
		expect(result.accepted).to.equal(true);
		expect(calls[0].url).to.equal("http://nas:8480/api/v1/hubs/e26a44861b45/send");
		expect(calls[0].init?.method).to.equal("POST");
		expect(JSON.parse(calls[0].init?.body as string)).to.deep.equal({ entity_id: 7, command_id: 3 });
		expect((calls[0].init?.headers as Record<string, string>).authorization).to.equal("Bearer sbx_test");
	});

	it("turns problem bodies into ApiError", async () => {
		const api = new SofabatonApi({
			baseUrl: "http://nas:8480",
			fetchImpl: fakeFetch(409, { type: "send_refused", title: "Refused", status: 409, mode: "observe" }, []),
		});
		try {
			await api.startActivity("hub", 101);
			expect.fail("should throw");
		} catch (error) {
			expect(error).to.be.instanceOf(ApiError);
			expect((error as ApiError).type).to.equal("send_refused");
			expect((error as ApiError).status).to.equal(409);
		}
	});

	it("does not show a token that cannot be sent", async () => {
		for (const token of ["sbx_ab\u2026c", "sbx_a\nb"]) {
			const calls: { url: string }[] = [];
			const api = new SofabatonApi({ baseUrl: "nas", token, fetchImpl: fakeFetch(200, {}, calls) });
			const error = await api.getServer().catch((e: unknown) => e as Error);
			expect(error).to.be.instanceOf(ApiError);
			expect((error as Error).message)
				.to.contain("token")
				.and.not.contain("sbx_a");
			expect(calls).to.have.length(0);
		}
	});

	it("reports network errors as status 0", async () => {
		const api = new SofabatonApi({
			baseUrl: "http://nas:8480",
			fetchImpl: () => Promise.reject(new Error("ECONNREFUSED")),
		});
		try {
			await api.getServer();
			expect.fail("should throw");
		} catch (error) {
			expect((error as ApiError).type).to.equal("network_error");
		}
	});

	it("rejects an address where another web server answers", async () => {
		for (const body of [undefined, null, {}, "text"]) {
			const api = new SofabatonApi({ baseUrl: "http://nas:8480", fetchImpl: fakeFetch(200, body, []) });
			const error = await api.getServer().catch((e: unknown) => e);
			expect((error as ApiError).message).to.equal("No Sofabaton X Server at http://nas:8480");
		}
	});

	it("tells a timeout from a server that cannot be reached", async () => {
		const failing = (name: string): typeof fetch => {
			const error = new Error("x");
			error.name = name;
			return () => Promise.reject(error);
		};
		for (const [name, type] of [
			["TimeoutError", "timeout"],
			["TypeError", "network_error"],
		]) {
			const api = new SofabatonApi({ baseUrl: "http://nas:8480", fetchImpl: failing(name) });
			const error = (await api.listHubs().catch((e: unknown) => e)) as ApiError;
			expect(error.type).to.equal(type);
			expect(error.unanswered).to.equal(true);
		}
	});
});
