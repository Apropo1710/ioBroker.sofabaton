import type { Timers } from "./timers";

/**
 * WebSocket client for /api/v1/events with exponential reconnect backoff.
 *
 * Uses the WebSocket implementation built into Node.js 22.
 */

export interface HubEventMessage {
	type: "hub_event";
	hub_id: string;
	event: { seq: number; kind: string; payload?: Record<string, unknown> | null };
}

export interface ServerEventMessage {
	type: "server_event";
	hub_id: string;
	kind: string;
	[key: string]: unknown;
}

export interface PressMessage {
	type: "press";
	seq: number;
	hub_id: string;
	device_key?: string | null;
	device_id: number;
	command_id: number | null;
	slot: number | null;
	label: string | null;
	press_type: string;
	resolution: string;
	transport: string;
	source: string;
	received_at: string;
}

export interface HelloMessage {
	type: "hello";
	server_version: string;
	api_version: string;
	instance_id?: string;
	hubs: { hub_id: string; enabled: boolean }[];
}

export interface DroppedMessage {
	type: "dropped";
	count: number;
}

/** Progress of a longer operation of the server, for example reading the hub again. */
export interface JobMessage {
	type: "job_event";
	hub_id: string;
	job: { kind: string; status: string; error?: { title?: string } | null };
}

export type StreamMessage =
	HelloMessage | HubEventMessage | ServerEventMessage | PressMessage | DroppedMessage | JobMessage;

export interface EventStreamHandlers {
	onOpen: () => void;
	onClose: (reason: string) => void;
	onMessage: (message: StreamMessage) => void;
	onError: (message: string) => void;
}

/** Minimal WebSocket surface used here, so tests can inject a fake. */
export interface WebSocketLike {
	onopen: ((event: unknown) => void) | null;
	onclose: ((event: { code?: number; reason?: string }) => void) | null;
	onerror: ((event: unknown) => void) | null;
	onmessage: ((event: { data: unknown }) => void) | null;
	close(): void;
}

export type WebSocketFactory = (url: string, headers: Record<string, string>) => WebSocketLike;

/**
 * Delay before reconnect attempt `attempt` (0-based): base * 2^attempt, capped.
 *
 * @param attempt - number of failed attempts so far
 * @param baseMs - first delay
 * @param maxMs - upper bound
 */
export function backoffDelay(attempt: number, baseMs: number, maxMs: number): number {
	const delay = baseMs * Math.pow(2, Math.max(0, Math.min(attempt, 20)));
	return Math.min(delay, maxMs);
}

const defaultFactory: WebSocketFactory = (url, headers) => {
	// Node's WebSocket (undici) accepts headers as a non-standard option.
	const Ctor = globalThis.WebSocket as unknown as new (
		url: string,
		options?: { headers?: Record<string, string> },
	) => WebSocketLike;
	return new Ctor(url, { headers });
};

/** A connection attempt that is not answered within this time has failed. */
export const OPEN_TIMEOUT_MS = 15000;

/** Keeps one event stream open until stopped. */
export class EventStream {
	private socket: WebSocketLike | null = null;
	private timer: unknown = null;
	private openTimer: unknown = null;
	private attempt = 0;
	private running = false;
	private generation = 0;

	/**
	 * @param url - ws(s)://.../api/v1/events
	 * @param headers - headers for the upgrade request (token)
	 * @param handlers - callbacks
	 * @param timers - timer functions
	 * @param baseDelayMs - first reconnect delay
	 * @param maxDelayMs - longest reconnect delay
	 * @param factory - WebSocket factory (tests)
	 * @param openTimeoutMs - longest time for one connection attempt
	 */
	public constructor(
		private readonly url: string,
		private readonly headers: Record<string, string>,
		private readonly handlers: EventStreamHandlers,
		private readonly timers: Timers,
		private readonly baseDelayMs = 5000,
		private readonly maxDelayMs = 300000,
		private readonly factory: WebSocketFactory = defaultFactory,
		private readonly openTimeoutMs = OPEN_TIMEOUT_MS,
	) {}

	/** Open the stream and keep it open. */
	public start(): void {
		this.running = true;
		this.connect();
	}

	/** Close the stream and stop reconnecting. */
	public stop(): void {
		this.running = false;
		this.generation++;
		if (this.timer) {
			this.timers.cancel(this.timer);
			this.timer = null;
		}
		this.cancelOpenTimer();
		const socket = this.socket;
		this.socket = null;
		if (socket) {
			try {
				socket.close();
			} catch {
				// ignore
			}
		}
	}

	/**
	 * Give up the current connection and reconnect. Reports the close itself, because a
	 * socket whose peer is gone may never deliver its close event.
	 *
	 * @param reason - reason passed to `onClose`
	 */
	public restart(reason: string): void {
		const socket = this.socket;
		if (!this.running || !socket) {
			return;
		}
		this.generation++;
		this.cancelOpenTimer();
		this.socket = null;
		try {
			socket.close();
		} catch {
			// ignore
		}
		this.handlers.onClose(reason);
		this.scheduleReconnect();
	}

	private connect(): void {
		if (!this.running) {
			return;
		}
		const generation = ++this.generation;
		let socket: WebSocketLike;
		try {
			socket = this.factory(this.url, this.headers);
		} catch {
			// The message of the error may contain the token, so it is not passed on.
			this.handlers.onClose("the connection cannot be opened, check the server URL and the API token");
			this.scheduleReconnect();
			return;
		}
		this.socket = socket;
		let opened = false;
		const ended = (reason: string): void => {
			if (generation !== this.generation) {
				return;
			}
			// Ignore further events of this socket, so only one reconnect is scheduled.
			this.generation++;
			this.cancelOpenTimer();
			this.socket = null;
			this.handlers.onClose(reason);
			this.scheduleReconnect();
		};
		// A host that accepts the connection but never answers would block the reconnect for minutes.
		this.openTimer = this.timers.schedule(() => {
			this.openTimer = null;
			ended("no answer");
			try {
				socket.close();
			} catch {
				// ignore
			}
		}, this.openTimeoutMs);
		socket.onopen = () => {
			if (generation !== this.generation) {
				return;
			}
			this.cancelOpenTimer();
			opened = true;
			this.attempt = 0;
			this.handlers.onOpen();
		};
		socket.onmessage = event => {
			if (generation !== this.generation) {
				return;
			}
			const raw = typeof event.data === "string" ? event.data : String(event.data);
			let message: unknown;
			try {
				message = JSON.parse(raw);
			} catch {
				this.handlers.onError("ignored a non-JSON event");
				return;
			}
			if (message && typeof message === "object" && "type" in message) {
				try {
					this.handlers.onMessage(message as StreamMessage);
				} catch (error) {
					// An event of another server version must not end the process.
					this.handlers.onError(`ignored an unexpected event: ${(error as Error).message}`);
				}
			}
		};
		socket.onerror = () => {
			// Node.js 22 fires no close event when the connection attempt fails, newer versions fire both.
			// After the connection was open, onclose always follows and knows the reason.
			if (!opened) {
				ended("connection failed");
			}
		};
		socket.onclose = event => {
			ended(
				opened
					? `closed (${event?.code ?? "?"}${event?.reason ? ` ${event.reason}` : ""})`
					: "connection failed",
			);
		};
	}

	private cancelOpenTimer(): void {
		if (this.openTimer) {
			this.timers.cancel(this.openTimer);
			this.openTimer = null;
		}
	}

	private scheduleReconnect(): void {
		if (!this.running || this.timer) {
			return;
		}
		const delay = backoffDelay(this.attempt++, this.baseDelayMs, this.maxDelayMs);
		this.timer = this.timers.schedule(() => {
			this.timer = null;
			this.connect();
		}, delay);
	}
}
