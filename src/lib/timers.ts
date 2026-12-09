/**
 * Timer functions injected into the library modules, so the adapter can pass
 * its own managed timers (adapter.setTimeout / clearTimeout), which are
 * cleared automatically when the adapter stops.
 */
export interface Timers {
	/** Run `callback` once after `ms` milliseconds. */
	schedule: (callback: () => void, ms: number) => unknown;
	/** Cancel a handle returned by `schedule`. */
	cancel: (handle: unknown) => void;
}
