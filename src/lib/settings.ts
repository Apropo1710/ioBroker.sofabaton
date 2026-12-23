/**
 * Bring a numeric instance setting into its valid range. The admin UI limits the
 * input too, but the stored value can also be changed elsewhere.
 *
 * @param value - configured value
 * @param fallback - used when nothing or no number is configured
 * @param min - smallest valid value
 * @param max - largest valid value
 */
export function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
	const number = value === "" || value === null || value === undefined ? NaN : Number(value);
	return Math.min(max, Math.max(min, Number.isFinite(number) ? number : fallback));
}

/**
 * Number written to a state by a user or script.
 *
 * @param value - written value
 * @returns the number, or NaN for anything that is not a number (text, empty, null, boolean)
 */
export function writtenNumber(value: unknown): number {
	if (typeof value === "string" && value.trim()) {
		return Number(value);
	}
	return typeof value === "number" ? value : NaN;
}

/**
 * Boolean written to a state by a user or script. Scripts also write texts and numbers.
 *
 * @param value - written value
 */
export function writtenBoolean(value: unknown): boolean {
	return typeof value === "string" ? !["", "0", "false", "off"].includes(value.trim().toLowerCase()) : !!value;
}

/**
 * Interval for reading the device power states in seconds, 0 = off.
 *
 * @param value - configured value
 */
export function powerPollSeconds(value: unknown): number {
	const seconds = boundedNumber(value, 300, 0, 3600);
	return seconds > 0 ? Math.max(30, seconds) : 0;
}
