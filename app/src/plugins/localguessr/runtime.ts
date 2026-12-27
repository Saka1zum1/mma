import { useEffect, useState, type DependencyList } from "react";
import type { Location, Selector, Tag as TagRow } from "@/bindings.gen";
import { createLocation, LocationFlag } from "@/types";
import type { LatLng } from "@/types";
import {
	createTags,
	fetchBounds,
	fetchLocations,
	getMapState,
	getVisibleTags,
	previewVirtualLocation,
	sampleFrom,
	setActiveLocation,
	useMapState,
} from "@/store/useMapStore";
import { storage, usePluginState } from "@/plugins/pluginStorage";
import { createMapHost, hostInstance, hostKindForMapType } from "@/lib/map/host";
import { getSeenCount, getSeenEntries, seenPanoChanged } from "@/lib/seen/seen";
import { getPanoAtCoords } from "@/lib/sv/lookup";

export { LocationFlag };

export type StoreView = {
	map: { id: string; name: string } | null;
	locationCount: number;
	workArea: string;
};

let storeCache: StoreView | null = null;
let storeCacheKey = "";

function storeView(): StoreView {
	const state = getMapState();
	const key = `${state.mapId ?? ""}\0${state.map?.meta.name ?? ""}\0${state.locationCount}\0${state.workArea}`;
	if (storeCache && storeCacheKey === key) return storeCache;
	storeCacheKey = key;
	storeCache = {
		map: state.map && state.mapId ? { id: state.mapId, name: state.map.meta.name } : null,
		locationCount: state.locationCount,
		workArea: state.workArea,
	};
	return storeCache;
}

export const Store = {
	get: storeView,
	use<T>(select: (state: StoreView) => T): T {
		return useMapState(() => select(storeView()));
	},
};

export const Tag = {
	visible: () => getVisibleTags(),
	assign(selector: Selector, tags: { name: string }[]) {
		return createTags(
			tags.map((tag) => tag.name),
			selector,
		);
	},
};

export const Editor = {
	use<T>(select: (state: { workArea: string }) => T): T {
		return useMapState((state) => select({ workArea: state.workArea }));
	},
	async open(id: number, _inspect?: boolean) {
		const [loc] = await fetchLocations({ type: "Locations", locations: [id], name: null });
		if (loc) await setActiveLocation(loc, false);
	},
	preview(loc: Location) {
		previewVirtualLocation(loc);
	},
};

export async function sampleLocations(selector: Selector, n: number): Promise<Location[]> {
	const ids = await sampleFrom(selector, n);
	if (!ids.length) return [];
	return fetchLocations({ type: "Locations", locations: ids, name: null });
}

export async function sampleColumns(selector: Selector, n: number): Promise<[number[], number[]]> {
	const locs = await sampleLocations(selector, n);
	return [locs.map((loc) => loc.lng), locs.map((loc) => loc.lat)];
}

export { fetchBounds };

export function pluginSetting<T>(pluginId: string, key: string, fallback: T) {
	return {
		get(): T {
			return storage(pluginId).get(key, fallback);
		},
		set(value: T) {
			storage(pluginId).set(key, value);
		},
		use(): readonly [T, (value: T) => void] {
			return usePluginState(pluginId, key, fallback);
		},
	};
}

export const MapHost = {
	kindForMapType: hostKindForMapType,
	create: createMapHost,
	instance: hostInstance,
};

export const Account = {
	use: (): { avatarUrl: string | null } | null => null,
};

export function packedPositions(positions: Float32Array) {
	return {
		length: positions.length / 2,
		attributes: { getPosition: { value: positions, size: 2 } },
	};
}

export function panelSize(base: number, scale: number) {
	return `${Math.round(base * scale)}px`;
}

export const MAX_SCORE = 5000;

export const Seen = {
	async record(
		entry: {
			locationId: number;
			panoId: string;
			lat: number;
			lng: number;
			heading: number;
			pitch: number;
			zoom: number;
		},
		pano: { pov: () => { heading: number; pitch: number } },
	) {
		seenPanoChanged(
			{
				locationId: entry.locationId,
				panoId: entry.panoId,
				lat: entry.lat,
				lng: entry.lng,
			},
			null,
			() => ({ ...pano.pov(), zoom: entry.zoom }),
		);
	},
	async loadPano(
		entry: {
			locationId: number;
			panoId: string | null;
			lat: number;
			lng: number;
			heading: number;
			pitch: number;
			zoom: number;
			countryCode?: string | null;
		},
		_pano?: unknown,
	) {
		if (entry.locationId > 0) {
			await Editor.open(entry.locationId);
			return;
		}
		previewVirtualLocation(
			createLocation({
				lat: entry.lat,
				lng: entry.lng,
				heading: entry.heading,
				pitch: entry.pitch,
				zoom: entry.zoom,
				panoId: entry.panoId,
				flags: entry.panoId ? LocationFlag.LoadAsPanoId : LocationFlag.None,
			}),
		);
	},
	async list(
		limit: number,
		offset: number,
		filter?: { mapId?: string; since?: number; locationIds?: number[] },
	) {
		if (!limit) {
			const total = await getSeenCount(filter?.mapId ? { mapId: filter.mapId } : undefined);
			return {
				total,
				entries: [] as { locationId: number | null; enteredAt: number; thumbnail: string | null }[],
			};
		}
		const entries = await getSeenEntries(
			limit,
			offset,
			filter?.mapId ? { mapId: filter.mapId } : undefined,
		);
		const matched = entries.filter((entry) => {
			if (filter?.since != null && entry.enteredAt < filter.since) return false;
			if (
				filter?.locationIds &&
				(entry.locationId == null || !filter.locationIds.includes(entry.locationId))
			)
				return false;
			return true;
		});
		return { total: matched.length, entries: matched };
	},
};

export const StreetView = {
	async panosAt(points: LatLng[], opts?: { radius?: number }) {
		const found = [];
		for (const point of points) {
			const id = await getPanoAtCoords(point.lat, point.lng, opts?.radius);
			if (id) found.push({ id, lat: point.lat, lng: point.lng });
		}
		return found;
	},
	initialHeading(_pano?: unknown, _opts?: unknown) {
		return 0;
	},
};

type AsyncStatus = "idle" | "loading" | "ok" | "error";

export function useAsync<T>(
	fn: () => T | Promise<T>,
	deps: DependencyList,
	opts?: { discard?: (value: T) => void },
) {
	const [data, setData] = useState<T | null>(null);
	const [status, setStatus] = useState<AsyncStatus>("loading");
	const [tick, setTick] = useState(0);
	useEffect(() => {
		let live = true;
		let settled: T | null = null;
		setStatus("loading");
		Promise.resolve()
			.then(fn)
			.then((value) => {
				settled = value;
				if (!live) {
					opts?.discard?.(value);
					return;
				}
				setData(value);
				setStatus("ok");
			})
			.catch(() => {
				if (live) setStatus("error");
			});
		return () => {
			live = false;
			if (settled != null) opts?.discard?.(settled);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [...deps, tick]);
	return {
		status,
		ok: () => data,
		rerun: () => {
			setTick((n) => n + 1);
			return Promise.resolve();
		},
	};
}

export function useJob<T>() {
	const [status, setStatus] = useState<AsyncStatus>("idle");
	const [value, setValue] = useState<T | null>(null);
	const [error, setError] = useState<unknown>(null);
	return {
		status,
		ok: () => value,
		run: async (fn: () => Promise<T>) => {
			setStatus("loading");
			try {
				const next = await fn();
				setValue(next);
				setStatus("ok");
				return { status: "ok" as const, value: next };
			} catch (err) {
				setError(err);
				setStatus("error");
				return { status: "error" as const, error: err };
			}
		},
		error,
	};
}

export type Tag = TagRow;
