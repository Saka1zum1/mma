import { isOfficialPano } from "@/lib/sv/panoId";
import { isBaiduPanoId } from "@/lib/sv/baidu/prefix";
import { isTencentPanoId } from "@/lib/sv/tencent/prefix";
import type { CompareProvider } from "./types";

export const COMPARE_PLUGIN_ID = "svCompare";

/** First-version compare covers Google official panos and Baidu/Tencent inject panos. */
export function compareProviderOf(panoId: string | null | undefined): CompareProvider | null {
	if (!panoId) return null;
	if (isBaiduPanoId(panoId)) return "baidu";
	if (isTencentPanoId(panoId)) return "tencent";
	if (isOfficialPano(panoId)) return "google";
	return null;
}

export function canComparePano(panoId: string | null | undefined): boolean {
	return compareProviderOf(panoId) != null;
}

export function monthKey(date: Date): number {
	return date.getFullYear() * 12 + date.getMonth();
}

/** Closest capture to `goal`, skipping `exceptPanoId`. */
export function closestCompareDate<T extends { panoId: string; date: Date }>(
	dates: readonly T[],
	goal: Date,
	exceptPanoId?: string | null,
): T | null {
	const target = monthKey(goal);
	let best: T | null = null;
	let bestDist = Infinity;
	for (const entry of dates) {
		if (exceptPanoId && entry.panoId === exceptPanoId) continue;
		const dist = Math.abs(monthKey(entry.date) - target);
		if (dist < bestDist) {
			best = entry;
			bestDist = dist;
		}
	}
	return best;
}
