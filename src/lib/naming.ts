/**
 * Object ID helpers: readable, stable IDs from hub names.
 */

const TRANSLITERATION: Record<string, string> = {
	ä: "ae",
	ö: "oe",
	ü: "ue",
	Ä: "Ae",
	Ö: "Oe",
	Ü: "Ue",
	ß: "ss",
	"+": "plus",
	"&": "and",
	"#": "nr",
	"%": "pct",
};

/**
 * Turn a display name into an ID segment: transliterated, only [A-Za-z0-9_-],
 * no leading/trailing underscores. Empty names become `fallback`.
 *
 * @param name - display name from the hub
 * @param fallback - used when nothing is left of the name
 */
export function toIdSegment(name: string | null | undefined, fallback: string): string {
	let text = String(name ?? "");
	text = text.replace(/[äöüÄÖÜß+&#%]/g, ch => TRANSLITERATION[ch] ?? "_");
	text = text.normalize("NFKD").replace(/[̀-ͯ]/g, "");
	text = text.replace(/[^A-Za-z0-9_-]+/g, "_");
	text = text.replace(/_+/g, "_").replace(/^[_-]+|[_-]+$/g, "");
	return text || fallback;
}

/**
 * Assign each item a unique ID segment. Duplicates get the numeric id
 * appended, so the same hub content always yields the same IDs.
 *
 * @param items - items with a name and a numeric id
 * @param nameOf - display name of an item
 * @param idOf - numeric or string id of an item
 * @param prefix - fallback prefix for unnamed items
 */
export function uniqueSegments<T>(
	items: T[],
	nameOf: (item: T) => string | null | undefined,
	idOf: (item: T) => number | string,
	prefix: string,
): Map<T, string> {
	const base = items.map(item => toIdSegment(nameOf(item), `${prefix}${idOf(item)}`));
	const counts = new Map<string, number>();
	for (const segment of base) {
		const key = segment.toLowerCase();
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const result = new Map<T, string>();
	const used = new Set<string>();
	items.forEach((item, index) => {
		let segment = base[index];
		if ((counts.get(segment.toLowerCase()) ?? 0) > 1) {
			segment = `${segment}_${idOf(item)}`;
		}
		let candidate = segment;
		let n = 2;
		while (used.has(candidate.toLowerCase())) {
			candidate = `${segment}_${n++}`;
		}
		used.add(candidate.toLowerCase());
		result.set(item, candidate);
	});
	return result;
}

/**
 * ID segment for a hub: its registered id (MAC hex) is stable across renames.
 *
 * @param hubId - registered hub id
 */
export function hubSegment(hubId: string): string {
	return toIdSegment(hubId, "hub");
}
