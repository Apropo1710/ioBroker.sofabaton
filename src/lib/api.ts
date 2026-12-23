/**
 * Minimal REST client for the Sofabaton X Server API (api generation 1).
 *
 * Only reads and control calls are used. They need no token, but a token is
 * sent when configured so a claimed server never refuses the adapter.
 */

/** Error body returned by the server (RFC 7807 style). */
export interface Problem {
	type: string;
	title: string;
	status: number;
	detail?: string | null;
	hub_id?: string | null;
	mode?: string | null;
}

/** HTTP error carrying the server's problem body when there is one. */
export class ApiError extends Error {
	public readonly status: number;
	public readonly problem: Problem | null;

	/**
	 * @param message - error text
	 * @param status - HTTP status (0 for network errors)
	 * @param problem - parsed problem body
	 */
	public constructor(message: string, status: number, problem: Problem | null) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.problem = problem;
	}

	/** The request was sent, but there was no answer at all. */
	public get unanswered(): boolean {
		return this.status === 0 && this.type !== "invalid_token";
	}

	/** The problem type, for example `send_refused` or `hub_not_connected`. */
	public get type(): string {
		return this.problem?.type ?? (this.status === 0 ? "network_error" : `http_${this.status}`);
	}
}

export interface ServerInfo {
	name: string;
	version: string;
	api_version: string;
	api_path: string;
	instance_id?: string;
	auth?: { claimed: boolean } | null;
}

export interface RunningActivity {
	activity_id: number;
	name: string | null;
}

export interface HubStatus {
	hub_connected: boolean;
	app_connected: boolean;
	controllable: boolean;
	mode: "disconnected" | "observe" | "control";
	hub_version: string | null;
	catalog_ready?: boolean;
	running_activity: RunningActivity | null;
	firmware_version?: number | null;
	firmware_outdated?: boolean;
	firmware_unsupported?: boolean;
}

export interface HubView {
	hub_id: string;
	hub_name?: string | null;
	enabled: boolean;
	config: { name?: string | null; host?: string | null; [key: string]: unknown };
	status: HubStatus | null;
}

export interface HubStatusView {
	hub_id: string;
	enabled: boolean;
	status: HubStatus | null;
}

export interface HubInfo {
	known: boolean;
	model: string | null;
	name: string | null;
	mac: string | null;
	firmware_version: number | null;
}

export interface Activity {
	activity_id: number;
	name: string;
	active: boolean;
	sort?: number;
}

export interface Device {
	device_id: number;
	name: string;
	brand: string | null;
	device_class: string | null;
	power_state: number | null;
	idle_behavior: number | null;
	sort?: number;
}

export interface Command {
	command_id: number;
	label: string;
}

export interface Macro {
	command_id: number;
	label: string | null;
}

export interface Favorite {
	device_id: number;
	command_id: number;
	label: string | null;
}

export interface Accepted {
	accepted: boolean;
	mode: string;
}

/** Hub button codes of the power macros (ButtonName.POWER_ON / POWER_OFF). */
export const POWER_ON_KEY = 198;
export const POWER_OFF_KEY = 199;

/**
 * A device has hub power macros only when the app configured a power
 * behaviour for it (idle_behavior 1, 2 or 3); otherwise 198/199 do nothing.
 * The server reports idle_behavior only once it has read it from the hub
 * (null before), so an unknown value counts as controllable.
 *
 * @param device - device row
 */
export function hasPowerControl(device: Pick<Device, "idle_behavior">): boolean {
	const mode = device.idle_behavior;
	return mode === null || mode === undefined || mode === 1 || mode === 2 || mode === 3;
}

/** @param url - URL without an explicit port */
function defaultPort(url: URL): number {
	return url.protocol === "https:" ? 443 : 80;
}

/**
 * Normalise a user supplied server URL: add http://, drop a trailing slash
 * and a trailing /api/v1 or /ui (control panel) so the stored value is the server base URL. Without a port and
 * path, http:// uses the server's default port 8480. The result can be passed in again.
 *
 * @param input - URL as typed by the user
 */
export function normalizeBaseUrl(input: string): string {
	let url = (input || "").trim();
	if (!url) {
		return "";
	}
	if (url.includes("@")) {
		throw new Error("a user name and password in the server URL are not supported");
	}
	if (!/^https?:\/\//i.test(url)) {
		if (/^https?:|:\/\//i.test(url)) {
			throw new Error("the server URL has to start with http:// or https://");
		}
		url = `http://${url}`;
	}
	// The control panel adds its current page: /ui/#/...
	url = url.replace(/[?#].*$/, "").replace(/^(https?:\/\/[^/]+.*?)((\/+(api\/v1|ui))*\/*)$/i, "$1");
	const parsed = new URL(url);
	// URL drops the default port, so look for a port in the text.
	const hasPort = /^https?:\/\/[^/]*:\d+(?=\/|$)/i.test(url);
	if (!hasPort && parsed.protocol === "http:" && !parsed.pathname.replace(/\/+$/, "")) {
		parsed.port = "8480";
	}
	const result = parsed.toString().replace(/\/+$/, "");
	return hasPort && !parsed.port ? result.replace(/^(https?:\/\/[^/]+)/, `$1:${defaultPort(parsed)}`) : result;
}

/**
 * WebSocket URL of the event stream for a server base URL.
 *
 * @param baseUrl - normalised server base URL
 */
export function eventsUrl(baseUrl: string): string {
	return `${baseUrl.replace(/^http/i, "ws")}/api/v1/events`;
}

export interface ApiOptions {
	baseUrl: string;
	token?: string;
	timeoutMs?: number;
	fetchImpl?: typeof fetch;
}

/** REST client bound to one server. */
export class SofabatonApi {
	private readonly baseUrl: string;
	private readonly token: string;
	private readonly timeoutMs: number;
	private readonly fetchImpl: typeof fetch;

	/**
	 * @param options - server base URL, optional token and timeout
	 */
	public constructor(options: ApiOptions) {
		this.baseUrl = normalizeBaseUrl(options.baseUrl);
		this.token = (options.token || "").trim();
		this.timeoutMs = options.timeoutMs ?? 15000;
		this.fetchImpl = options.fetchImpl ?? fetch;
	}

	/** Headers sent with every request. */
	public get headers(): Record<string, string> {
		const headers: Record<string, string> = { accept: "application/json" };
		if (this.token) {
			headers.authorization = `Bearer ${this.token}`;
		}
		return headers;
	}

	private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
		const url = `${this.baseUrl}/api/v1${path}`;
		const headers = this.headers;
		if (body !== undefined) {
			headers["content-type"] = "application/json";
		}
		if (/[^\x20-\x7e]/.test(this.token)) {
			// fetch would fail with a message that contains the token.
			throw new ApiError("The API token contains characters that are not allowed", 0, {
				type: "invalid_token",
				title: "Invalid token",
				status: 0,
			});
		}
		let response: Response;
		let text: string;
		try {
			response = await this.fetchImpl(url, {
				method,
				headers,
				body: body !== undefined ? JSON.stringify(body) : undefined,
				signal: AbortSignal.timeout(this.timeoutMs),
			});
			text = await response.text();
		} catch (error) {
			// After a timeout it is unknown whether the server has executed the request.
			const timeout = (error as Error).name === "TimeoutError";
			const code = ((error as Error).cause as { code?: string } | undefined)?.code;
			throw new ApiError(
				`${method} ${path} failed: ${(error as Error).message}${code ? ` (${code})` : ""}`,
				0,
				timeout ? { type: "timeout", title: "No answer", status: 0 } : null,
			);
		}
		let parsed: unknown = null;
		if (text) {
			try {
				parsed = JSON.parse(text);
			} catch {
				parsed = null;
			}
		}
		if (!response.ok) {
			const problem = parsed && typeof parsed === "object" && "type" in parsed ? (parsed as Problem) : null;
			const detail = problem
				? `${problem.type}${problem.detail ? `: ${problem.detail}` : ""}`
				: text.slice(0, 100);
			throw new ApiError(`${method} ${path} -> ${response.status} ${detail}`.trim(), response.status, problem);
		}
		return parsed as T;
	}

	private hub(hubId: string, path: string): string {
		return `/hubs/${encodeURIComponent(hubId)}${path}`;
	}

	/** GET /server */
	public async getServer(): Promise<ServerInfo> {
		const server = await this.request<ServerInfo | null>("GET", "/server");
		if (typeof server?.api_version !== "string") {
			throw new ApiError(`No Sofabaton X Server at ${this.baseUrl}`, 200, null);
		}
		return server;
	}

	/** GET /hubs: registered hubs */
	public listHubs(): Promise<HubView[]> {
		return this.request("GET", "/hubs");
	}

	/** @param hubId - hub */
	public getStatus(hubId: string): Promise<HubStatusView> {
		return this.request("GET", this.hub(hubId, "/status"));
	}

	/** @param hubId - hub */
	public getInfo(hubId: string): Promise<HubInfo> {
		return this.request("GET", this.hub(hubId, "/info"));
	}

	/** @param hubId - hub */
	public listActivities(hubId: string): Promise<Activity[]> {
		return this.request("GET", this.hub(hubId, "/activities"));
	}

	/**
	 * @param hubId - hub
	 * @param refresh - re-read the list from the hub (reads the power bytes)
	 */
	public listDevices(hubId: string, refresh = false): Promise<Device[]> {
		return this.request("GET", this.hub(hubId, `/devices${refresh ? "?refresh=true" : ""}`));
	}

	/**
	 * @param hubId - hub
	 * @param deviceId - device
	 */
	public listCommands(hubId: string, deviceId: number): Promise<Command[]> {
		return this.request("GET", this.hub(hubId, `/devices/${deviceId}/commands`));
	}

	/**
	 * @param hubId - hub
	 * @param activityId - activity
	 */
	public listMacros(hubId: string, activityId: number): Promise<Macro[]> {
		return this.request("GET", this.hub(hubId, `/activities/${activityId}/macros`));
	}

	/**
	 * @param hubId - hub
	 * @param activityId - activity
	 */
	public listButtons(hubId: string, activityId: number): Promise<unknown[]> {
		return this.request("GET", this.hub(hubId, `/entities/${activityId}/buttons`));
	}

	/**
	 * @param hubId - hub
	 * @param activityId - activity
	 */
	public listFavorites(hubId: string, activityId: number): Promise<Favorite[]> {
		return this.request("GET", this.hub(hubId, `/activities/${activityId}/favorites`));
	}

	/**
	 * @param hubId - hub
	 * @param activityId - activity
	 */
	public startActivity(hubId: string, activityId: number): Promise<Accepted> {
		return this.request("POST", this.hub(hubId, `/activities/${activityId}/start`));
	}

	/**
	 * @param hubId - hub
	 * @param activityId - activity
	 */
	public stopActivity(hubId: string, activityId: number): Promise<Accepted> {
		return this.request("POST", this.hub(hubId, `/activities/${activityId}/stop`));
	}

	/**
	 * Send a command, macro or button code to an activity or device.
	 *
	 * @param hubId - hub
	 * @param entityId - activity id (101+) or device id (1..100)
	 * @param commandId - command id, macro id or button code
	 */
	public send(hubId: string, entityId: number, commandId: number): Promise<Accepted> {
		return this.request("POST", this.hub(hubId, "/send"), { entity_id: entityId, command_id: commandId });
	}

	/**
	 * Let the server read the complete configuration from the hub again. Runs as a job that takes up to
	 * some minutes. Needs a token when the access to the server is protected.
	 *
	 * @param hubId - hub
	 */
	public async refreshSnapshot(hubId: string): Promise<void> {
		await this.request("POST", this.hub(hubId, "/snapshot/refresh"), {});
	}

	/** @param hubId - hub */
	public findRemote(hubId: string): Promise<Accepted> {
		return this.request("POST", this.hub(hubId, "/find-remote"));
	}
}
