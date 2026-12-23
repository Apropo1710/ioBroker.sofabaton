import { expect } from "chai";
import type { StreamMessage, WebSocketLike } from "./events";
import { setTimeout as delay } from "node:timers/promises";
import { EventStream, backoffDelay } from "./events";
import type { Timers } from "./timers";

const timers: Timers = {
	schedule: (callback, ms) => globalThis.setTimeout(callback, ms),
	cancel: handle => globalThis.clearTimeout(handle as NodeJS.Timeout),
};

class FakeSocket implements WebSocketLike {
	public onopen: ((event: unknown) => void) | null = null;
	public onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
	public onerror: ((event: unknown) => void) | null = null;
	public onmessage: ((event: { data: unknown }) => void) | null = null;
	public closed = false;
	public close(): void {
		this.closed = true;
		this.onclose?.({ code: 1000 });
	}
}

describe("events", () => {
	it("backs off exponentially up to the maximum", () => {
		expect(backoffDelay(0, 5000, 300000)).to.equal(5000);
		expect(backoffDelay(1, 5000, 300000)).to.equal(10000);
		expect(backoffDelay(3, 5000, 300000)).to.equal(40000);
		expect(backoffDelay(10, 5000, 300000)).to.equal(300000);
	});

	it("delivers messages and reconnects after a close", async () => {
		const sockets: FakeSocket[] = [];
		const messages: StreamMessage[] = [];
		let opens = 0;
		let closes = 0;
		const stream = new EventStream(
			"ws://nas:8480/api/v1/events",
			{},
			{
				onOpen: () => opens++,
				onClose: () => closes++,
				onMessage: m => messages.push(m),
				onError: () => undefined,
			},
			timers,
			5,
			20,
			() => {
				const socket = new FakeSocket();
				sockets.push(socket);
				return socket;
			},
		);
		stream.start();
		sockets[0].onopen?.({});
		sockets[0].onmessage?.({
			data: JSON.stringify({ type: "hub_event", hub_id: "h", event: { seq: 1, kind: "activity_changed" } }),
		});
		sockets[0].onmessage?.({ data: "not json" });
		sockets[0].onclose?.({ code: 1006 });
		await delay(30);
		expect(opens).to.equal(1);
		expect(closes).to.equal(1);
		expect(messages).to.have.length(1);
		expect(sockets).to.have.length(2);
		stream.stop();
		expect(sockets[1].closed).to.equal(true);
		await delay(30);
		expect(sockets).to.have.length(2);
	});

	it("reconnects after a restart even if the dead socket never reports its close", async () => {
		const sockets: FakeSocket[] = [];
		const reasons: string[] = [];
		const stream = new EventStream(
			"ws://nas:8480/api/v1/events",
			{},
			{
				onOpen: () => undefined,
				onClose: reason => reasons.push(reason),
				onMessage: () => undefined,
				onError: () => undefined,
			},
			timers,
			5,
			20,
			() => {
				const socket = new FakeSocket();
				if (!sockets.length) {
					socket.close = () => undefined;
				}
				sockets.push(socket);
				return socket;
			},
		);
		stream.restart("not started");
		expect(reasons).to.deep.equal([]);
		stream.start();
		sockets[0].onopen?.({});
		stream.restart("server does not answer");
		stream.restart("second call without a socket");
		expect(reasons).to.deep.equal(["server does not answer"]);
		await delay(30);
		expect(sockets).to.have.length(2);
		// A late close of the old socket must not disturb the new connection.
		sockets[0].onclose?.({ code: 1006 });
		expect(reasons).to.have.length(1);
		// A socket that closes at once is still reported only once.
		stream.restart("again");
		expect(reasons).to.deep.equal(["server does not answer", "again"]);
		stream.stop();
	});
});
