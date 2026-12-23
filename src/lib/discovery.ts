/**
 * Finds Sofabaton X Servers on the LAN over mDNS (_sofabaton-x._tcp).
 */

import { Bonjour } from "bonjour-service";
import type { EventEmitter } from "node:events";
import type { Timers } from "./timers";

export interface FoundServer {
	name: string;
	url: string;
	version: string;
}

/**
 * Server base URL from an mDNS record, following the server's rules:
 * TXT base_url wins, otherwise http://<address>:<port>.
 *
 * @param record - resolved service
 * @param record.addresses - IP addresses
 * @param record.host - host name
 * @param record.port - port
 * @param record.txt - TXT record
 */
export function urlFromRecord(record: {
	addresses?: string[];
	host?: string;
	port: number;
	txt?: Record<string, unknown>;
}): string | null {
	const baseUrl = record.txt?.base_url;
	if (typeof baseUrl === "string" && baseUrl) {
		return baseUrl.replace(/\/+$/, "");
	}
	const ipv4 = (record.addresses ?? []).find(address => /^\d+\.\d+\.\d+\.\d+$/.test(address));
	const host = ipv4 ?? record.host?.replace(/\.$/, "");
	if (!host || !record.port) {
		return null;
	}
	return `http://${host}:${record.port}`;
}

/**
 * Browse for servers for `timeoutMs` and return what answered.
 *
 * @param timers - timer functions
 * @param signal - ends the search early and closes the socket (adapter stops)
 * @param timeoutMs - how long to listen
 * @param port - mDNS port (tests)
 */
export function discoverServers(
	timers: Timers,
	signal: AbortSignal,
	timeoutMs = 4000,
	port = 5353,
): Promise<FoundServer[]> {
	return new Promise(resolve => {
		const found = new Map<string, FoundServer>();
		let bonjour: Bonjour | null = null;
		let done = false;
		const finish = (): void => {
			if (done) {
				return;
			}
			done = true;
			signal.removeEventListener("abort", finish);
			try {
				bonjour?.destroy();
			} catch {
				// ignore
			}
			resolve([...found.values()]);
		};
		try {
			bonjour = new Bonjour({ port }, finish);
			// The socket is bound asynchronously. bonjour-service does not handle a failure (port used
			// exclusively by another program), and an unhandled "error" event would end the process.
			(bonjour as unknown as { server: { mdns: EventEmitter } }).server.mdns.on("error", finish);
			const browser = bonjour.find({ type: "sofabaton-x", protocol: "tcp" });
			browser.on("up", service => {
				const txt = (service.txt ?? {}) as Record<string, unknown>;
				const url = urlFromRecord({
					addresses: service.addresses,
					host: service.host,
					port: service.port,
					txt,
				});
				if (!url) {
					return;
				}
				found.set(url, {
					name: service.name,
					url,
					version: typeof txt.version === "string" ? txt.version : "",
				});
			});
		} catch {
			finish();
			return;
		}
		signal.addEventListener("abort", finish);
		timers.schedule(finish, timeoutMs);
	});
}
