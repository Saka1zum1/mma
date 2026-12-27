import { getPanorama } from "@/lib/sv/panoSingleton";
import { google } from "@/lib/sv/opensv";
import { t } from "@/lib/i18n";
import { createSyncStore } from "@/lib/util/syncStore";
import { CompareRenderer } from "./renderer";
import { poseFromPanorama, poseKey } from "./pose";
import { canComparePano, closestCompareDate } from "./support";
import { describeComparePano, warmCompareMeta } from "./tiles";
import type {
	CompareDate,
	CompareMode,
	ComparePanoInfo,
	CompareSide,
	CompareSnapshot,
} from "./types";

const store = createSyncStore();

let on = false;
let exiting = false;
let exitRaf = 0;
let mode: CompareMode = "overlap";
let ratio = 0.5;
let left: ComparePanoInfo | null = null;
let right: ComparePanoInfo | null = null;
let live: ComparePanoInfo | null = null;
let target: Date | null = null;
let dates: CompareDate[] = [];
let status = "";
let menu: CompareSide | "" = "";
let renderer: CompareRenderer | null = null;
let host: HTMLElement | null = null;
let raf = 0;
let followAt = 0;
let resolving = "";
let rev = 0;
let poseStamp = "";
let panoListener: google.maps.MapsEventListener | null = null;
let povListener: google.maps.MapsEventListener | null = null;
let zoomListener: google.maps.MapsEventListener | null = null;
let watchListener: google.maps.MapsEventListener | null = null;
let watchPanoId = "";
let watchDates: CompareDate[] = [];

function dateOf(info: ComparePanoInfo | null): CompareDate | null {
	if (!info) return null;
	return (
		info.dates.find((d) => d.panoId === info.panoId) ?? {
			panoId: info.panoId,
			date: new Date(0),
			label: info.panoId,
		}
	);
}

function snapshot(): CompareSnapshot {
	const pano = getPanorama();
	const liveId = pano?.getPano() ?? live?.panoId ?? null;
	const dateCount = on ? dates.length : watchDates.length;
	return {
		on,
		exiting,
		available: canComparePano(liveId) && dateCount >= 2,
		mode,
		ratio,
		left: dateOf(left),
		right: dateOf(right),
		livePanoId: liveId,
		dates: on ? dates : watchDates,
		status,
		menu,
	};
}

async function refreshWatch(): Promise<void> {
	const id = getPanorama()?.getPano() ?? "";
	if (!id || id === watchPanoId) return;
	watchPanoId = id;
	if (!canComparePano(id)) {
		watchDates = [];
		notify();
		return;
	}
	const info = await describeComparePano(id);
	if (watchPanoId !== id) return;
	watchDates = info?.dates ?? [];
	if (!info) watchPanoId = "";
	notify();
}

let watchRetry = 0;

export function startCompareWatch(): void {
	const pano = getPanorama();
	if (!pano || !google?.maps?.event) {
		if (!watchRetry) {
			watchRetry = window.setTimeout(() => {
				watchRetry = 0;
				startCompareWatch();
			}, 200);
		}
		return;
	}
	if (watchRetry) {
		clearTimeout(watchRetry);
		watchRetry = 0;
	}
	if (!watchListener) {
		watchListener = pano.addListener("pano_changed", () => {
			watchPanoId = "";
			void refreshWatch();
		});
	}
	void refreshWatch();
}

export function stopCompareWatch(): void {
	if (watchRetry) {
		clearTimeout(watchRetry);
		watchRetry = 0;
	}
	if (watchListener && google?.maps?.event) google.maps.event.removeListener(watchListener);
	watchListener = null;
	watchPanoId = "";
	watchDates = [];
}

let cached = snapshot();

function notify(): void {
	cached = snapshot();
	store.notify();
}

export function subscribeCompare(cb: () => void): () => void {
	return store.subscribe(cb);
}

export function getCompareSnapshot(): CompareSnapshot {
	return cached;
}

function setStatus(next: string): void {
	if (status === next) return;
	status = next;
	notify();
}

function syncRenderer(): void {
	renderer?.setScene({
		left,
		right,
		liveId: live?.panoId ?? null,
		mode,
		ratio,
	});
}

function assignSides(cur: ComparePanoInfo, other: ComparePanoInfo | null): void {
	if (!other) {
		left = cur;
		right = null;
		return;
	}
	const otherTime = other.dates.find((d) => d.panoId === other.panoId)?.date.getTime() ?? 0;
	const curTime = cur.dates.find((d) => d.panoId === cur.panoId)?.date.getTime() ?? 0;
	if (otherTime <= curTime) {
		left = other;
		right = cur;
	} else {
		left = cur;
		right = other;
	}
}

async function resolveOther(cur: ComparePanoInfo, token: number): Promise<void> {
	if (!target) {
		const fallback = closestCompareDate(
			cur.dates,
			cur.dates[cur.dates.length - 1]?.date ?? new Date(),
			cur.panoId,
		);
		if (!fallback) {
			assignSides(cur, null);
			setStatus(t("No other imagery at this spot"));
			syncRenderer();
			notify();
			return;
		}
		target = fallback.date;
	}
	const pick = closestCompareDate(cur.dates, target, cur.panoId);
	if (!pick) {
		assignSides(cur, null);
		setStatus(t("No other imagery at this spot"));
		syncRenderer();
		notify();
		return;
	}
	const info =
		pick.panoId === left?.panoId
			? left
			: pick.panoId === right?.panoId
				? right
				: await describeComparePano(pick.panoId);
	if (token !== rev || !on) return;
	if (!info) {
		setStatus(t("Could not load comparison imagery"));
		return;
	}
	assignSides(cur, info);
	void warmCompareMeta(info.panoId);
	setStatus("");
	syncRenderer();
	notify();
}

async function adoptLive(panoId: string): Promise<void> {
	if (!on || !panoId || resolving === panoId) return;
	if (!canComparePano(panoId)) {
		setStatus(t("Compare is available for Google, Baidu, and Tencent panoramas"));
		return;
	}
	resolving = panoId;
	const token = rev;
	const info = await describeComparePano(panoId);
	if (token !== rev || !on) return;
	resolving = "";
	if (!info) {
		setStatus(t("Could not load comparison imagery"));
		return;
	}
	live = info;
	dates = info.dates;
	await resolveOther(info, token);
}

function livePano(): google.maps.StreetViewPanorama | null {
	return getPanorama();
}

function frame(now: number): void {
	raf = 0;
	if (!on) return;
	const pano = livePano();
	if (pano && renderer) {
		const pose = poseFromPanorama(pano);
		if (pose) {
			const key = poseKey(pose);
			if (key !== poseStamp) {
				poseStamp = key;
				renderer.setPose(pose);
			}
		}
		if (now - followAt >= 80) {
			followAt = now;
			const id = pano.getPano();
			if (id && live?.panoId !== id) void adoptLive(id);
		}
		const overlayId = left && live && left.panoId !== live.panoId ? left.panoId : right?.panoId;
		const overlayStatus = overlayId ? renderer.statusOf(overlayId) : null;
		if (overlayStatus === "loading") setStatus(t("Loading"));
		else if (overlayStatus === "error") setStatus(t("Could not load comparison imagery"));
		else if (status === t("Loading")) setStatus("");
		renderer.tick();
	}
	raf = requestAnimationFrame(frame);
}

function bindPano(): void {
	const pano = livePano();
	if (!pano || !google?.maps?.event) return;
	panoListener = pano.addListener("pano_changed", () => {
		const id = pano.getPano();
		if (id) void adoptLive(id);
	});
	povListener = pano.addListener("pov_changed", () => {
		poseStamp = "";
	});
	zoomListener = pano.addListener("zoom_changed", () => {
		poseStamp = "";
	});
}

function unbindPano(): void {
	if (!google?.maps?.event) return;
	if (panoListener) google.maps.event.removeListener(panoListener);
	if (povListener) google.maps.event.removeListener(povListener);
	if (zoomListener) google.maps.event.removeListener(zoomListener);
	panoListener = povListener = zoomListener = null;
}

function ensureRenderer(): boolean {
	if (!on || !host) return false;
	if (renderer?.ok) return true;
	renderer?.dispose();
	renderer = new CompareRenderer(host);
	if (!renderer.ok) {
		renderer.dispose();
		renderer = null;
		setStatus(t("This view cannot show the comparison"));
		return false;
	}
	syncRenderer();
	return true;
}

export function attachCompareHost(el: HTMLElement | null): void {
	host = el;
	if (!el) return;
	ensureRenderer();
}

export async function startCompare(): Promise<boolean> {
	const pano = livePano();
	const id = pano?.getPano();
	if (!pano || !id || !canComparePano(id)) {
		setStatus(t("Compare is available for Google, Baidu, and Tencent panoramas"));
		notify();
		return false;
	}
	if (on) return true;
	on = true;
	exiting = false;
	rev++;
	mode = "overlap";
	ratio = 0.5;
	left = right = live = null;
	target = null;
	dates = [];
	menu = "";
	status = t("Loading");
	poseStamp = "";
	notify();
	if (host && !ensureRenderer()) {
		on = false;
		return false;
	}
	bindPano();
	if (!raf) raf = requestAnimationFrame(frame);
	await adoptLive(id);
	if (dates.length < 2) {
		setStatus(t("No other imagery at this spot"));
	}
	return true;
}

function finishStopCompare(): void {
	on = false;
	exiting = false;
	rev++;
	if (raf) cancelAnimationFrame(raf);
	raf = 0;
	if (exitRaf) cancelAnimationFrame(exitRaf);
	exitRaf = 0;
	unbindPano();
	renderer?.dispose();
	renderer = null;
	left = right = live = null;
	target = null;
	dates = [];
	menu = "";
	status = "";
	resolving = "";
	notify();
}

export function stopCompare(opts?: { immediate?: boolean }): void {
	if (!on) return;
	if (opts?.immediate || !renderer) {
		finishStopCompare();
		return;
	}
	if (exiting) return;
	exiting = true;
	menu = "";
	const liveOnLeft = !!(left && live && left.panoId === live.panoId);
	const start = mode === "split" ? 0.5 : ratio;
	const targetRatio = liveOnLeft ? 1 : 0;
	mode = "overlap";
	ratio = start;
	syncRenderer();
	notify();
	const began = performance.now();
	const tick = (now: number) => {
		exitRaf = 0;
		if (!exiting) return;
		const t = Math.min(1, (now - began) / 280);
		const eased = 1 - (1 - t) ** 3;
		ratio = start + (targetRatio - start) * eased;
		syncRenderer();
		notify();
		if (t < 1) exitRaf = requestAnimationFrame(tick);
		else finishStopCompare();
	};
	exitRaf = requestAnimationFrame(tick);
}

export function setCompareMode(next: CompareMode): void {
	mode = next;
	menu = "";
	syncRenderer();
	notify();
}

export function setCompareRatio(next: number): void {
	ratio = Math.min(1, Math.max(0, next));
	syncRenderer();
	notify();
}

export function setCompareMenu(side: CompareSide | ""): void {
	menu = menu === side ? "" : side;
	notify();
}

export async function pickCompareDate(side: CompareSide, panoId: string): Promise<void> {
	if (!on || !panoId) return;
	const current = side === "left" ? left : right;
	const other = side === "left" ? right : left;
	if (current?.panoId === panoId || other?.panoId === panoId) {
		menu = "";
		notify();
		return;
	}
	const token = rev;
	const info = await describeComparePano(panoId);
	if (!info || token !== rev || !on) return;
	const picked = info.dates.find((d) => d.panoId === panoId);
	if (picked) target = picked.date;
	const liveSide = live && current?.panoId === live.panoId;
	if (side === "left") left = info;
	else right = info;
	menu = "";
	if (liveSide && live?.panoId !== panoId) {
		livePano()?.setPano(panoId);
	} else {
		syncRenderer();
		notify();
	}
}

export function toggleCompare(): void {
	if (on) stopCompare();
	else void startCompare();
}
