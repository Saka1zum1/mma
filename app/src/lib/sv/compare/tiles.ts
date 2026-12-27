import { panoTileLayout, panoTileUrl } from "@/lib/sv/panoDownload";
import { fetchPanoData } from "@/lib/sv/lookup";
import { fetchSvMetadata } from "@/lib/sv/svMeta";
import { fetchBaiduMeta } from "@/lib/sv/baidu/api";
import { isBaiduPanoId, prefixBaidu, stripBaidu } from "@/lib/sv/baidu/prefix";
import { buildExpandedZoom0, baiduTileUrlAtZoom, rememberBaiduMeta } from "@/lib/sv/baidu/service";
import { loadBaiduDateEntries } from "@/lib/sv/baidu/session";
import { fetchTencentMeta } from "@/lib/sv/tencent/api";
import { isTencentPanoId, prefixTencent, stripTencent } from "@/lib/sv/tencent/prefix";
import { tencentTileUrlAtGoogleZoom } from "@/lib/sv/tencent/service";
import { loadTencentDateEntries } from "@/lib/sv/tencent/session";
import { dateFmt } from "@/lib/util/format";
import { compareProviderOf } from "./support";
import type { CompareDate, ComparePanoInfo, CompareProvider } from "./types";

export const COMPARE_TILE = 512;

const BAIDU_WORLD = { width: 4096, height: 2048 };
const TENCENT_WORLD = { width: 16384, height: 8192 };

export function compareZoomMax(world: { width: number; height: number }): number {
	const width = world.width > 0 ? world.width : 16384;
	return Math.max(
		0,
		Math.min(5, Math.ceil(Math.log2(Math.max(width, COMPARE_TILE) / COMPARE_TILE))),
	);
}

export function compareGrid(
	world: { width: number; height: number },
	zmax: number,
	zoom: number,
): { zoom: number; width: number; height: number; cols: number; rows: number } {
	const layout = panoTileLayout(zoom, world as google.maps.Size);
	// panoTileLayout clamps to maxZoom derived from world width; keep caller zoom if already valid.
	void zmax;
	return layout;
}

function labelOf(date: Date): string {
	return dateFmt.format(date);
}

function datesFromRefs(refs: { pano: string; date: Date }[]): CompareDate[] {
	const byId = new Map<string, CompareDate>();
	for (const ref of refs) {
		if (!ref.pano || !(ref.date instanceof Date) || Number.isNaN(ref.date.getTime())) continue;
		byId.set(ref.pano, { panoId: ref.pano, date: ref.date, label: labelOf(ref.date) });
	}
	return [...byId.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

function googleTimes(
	data: google.maps.StreetViewPanoramaData | null,
): { pano: string; date: Date }[] {
	const raw =
		(data as unknown as { time?: { pano: string; date?: Date; AA?: Date }[] } | null)?.time ?? [];
	return raw.flatMap((entry) => {
		const date = entry.date instanceof Date ? entry.date : entry.AA;
		return entry.pano && date instanceof Date ? [{ pano: entry.pano, date }] : [];
	});
}

async function describeGoogle(panoId: string): Promise<ComparePanoInfo | null> {
	const live = await fetchPanoData({ pano: panoId });
	const [meta] = live ? [null] : await fetchSvMetadata([panoId]);
	const world = live?.tiles?.worldSize ?? meta?.tiles?.worldSize;
	const heading =
		live?.tiles?.centerHeading ?? live?.tiles?.originHeading ?? meta?.extra?.drivingDirection ?? 0;
	const dates = datesFromRefs(
		[...googleTimes(live), ...(meta?.time ?? [])].flatMap((entry) =>
			entry.pano && entry.date instanceof Date && compareProviderOf(entry.pano) === "google"
				? [{ pano: entry.pano, date: entry.date }]
				: [],
		),
	);
	if (!live && !meta) return null;
	return {
		panoId: live?.location?.pano ?? panoId,
		heading: Number.isFinite(heading) ? heading : 0,
		world: {
			width: world?.width || 16384,
			height: world?.height || 8192,
		},
		provider: "google",
		dates,
	};
}

async function describeBaidu(panoId: string): Promise<ComparePanoInfo | null> {
	const { entries, meta } = await loadBaiduDateEntries(panoId);
	if (!meta) return null;
	rememberBaiduMeta(meta);
	return {
		panoId: prefixBaidu(meta.id),
		heading: meta.heading,
		world: BAIDU_WORLD,
		provider: "baidu",
		dates: datesFromRefs(entries.map((e) => ({ pano: e.pano, date: new Date(e.timestamp) }))),
	};
}

async function describeTencent(panoId: string): Promise<ComparePanoInfo | null> {
	const { entries, meta } = await loadTencentDateEntries(panoId);
	if (!meta) return null;
	return {
		panoId: prefixTencent(meta.id),
		heading: meta.heading,
		world: TENCENT_WORLD,
		provider: "tencent",
		dates: datesFromRefs(entries.map((e) => ({ pano: e.pano, date: new Date(e.timestamp) }))),
	};
}

export async function describeComparePano(panoId: string): Promise<ComparePanoInfo | null> {
	const provider = compareProviderOf(panoId);
	if (provider === "baidu") return describeBaidu(panoId);
	if (provider === "tencent") return describeTencent(panoId);
	if (provider === "google") return describeGoogle(panoId);
	return null;
}

export async function resolveCompareTileUrl(
	provider: CompareProvider,
	panoId: string,
	zoom: number,
	x: number,
	y: number,
): Promise<string | null> {
	if (provider === "google") return panoTileUrl(panoId, x, y, zoom);
	if (provider === "baidu") {
		const sid = stripBaidu(panoId);
		if (zoom <= 0) return buildExpandedZoom0(sid);
		return baiduTileUrlAtZoom(sid, zoom, x, y);
	}
	const url = tencentTileUrlAtGoogleZoom(stripTencent(panoId), zoom, x, y);
	return typeof url === "string" ? url : await url;
}

export async function fetchCompareTileBitmap(
	provider: CompareProvider,
	panoId: string,
	zoom: number,
	x: number,
	y: number,
): Promise<ImageBitmap | null> {
	const url = await resolveCompareTileUrl(provider, panoId, zoom, x, y);
	if (!url) return null;
	const resp = await fetch(url);
	if (!resp.ok) return null;
	const raw = await resp.arrayBuffer();
	const type =
		provider === "google" ? resp.headers.get("content-type") || "image/jpeg" : "image/jpeg";
	const bitmap = await createImageBitmap(new Blob([raw], { type }));
	if (provider === "baidu" && bitmap.height > 0 && bitmap.height * 2 === bitmap.width) {
		const canvas = document.createElement("canvas");
		canvas.width = COMPARE_TILE;
		canvas.height = COMPARE_TILE;
		const ctx = canvas.getContext("2d");
		if (!ctx) {
			bitmap.close();
			return null;
		}
		ctx.drawImage(bitmap, 0, 0, COMPARE_TILE, COMPARE_TILE);
		bitmap.close();
		return createImageBitmap(canvas);
	}
	return bitmap;
}

/** Warm inject metadata so later tile rewrites hit the cache. */
export async function warmCompareMeta(panoId: string): Promise<void> {
	if (isBaiduPanoId(panoId)) {
		const meta = await fetchBaiduMeta(panoId);
		if (meta) rememberBaiduMeta(meta);
		return;
	}
	if (isTencentPanoId(panoId)) await fetchTencentMeta(panoId);
}
