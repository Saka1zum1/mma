/** Nearby Street View peek for Pegman hover, without adding a map location. */

import { clickSearchRadius, lookupStreetView, svThumbnailUrl } from "@/lib/sv/lookup";
import { getEnabledAltProviders, getProviderSettings } from "@/lib/sv/providers/settings";
import { isInjectProviderId, raceInjectProvidersNear } from "@/lib/sv/providers/race";
import { getClosestPano } from "@/lib/sv/lookaround/tile";
import { META_OPEN } from "@/lib/sv/lookaround/api";
import { headingPitchDeg } from "@/lib/sv/lookaround/panoExtra";
import { resolveYandexNear } from "@/lib/sv/yandex/api";
import { getMapState } from "@/store/useMapStore";
import type { LatLng } from "@/types";

export interface PegmanCoverageHit {
	lat: number;
	lng: number;
	heading: number;
	panoId: string | null;
	provider: string;
	thumbnailUrl: string | null;
}

export async function peekCoverageAtLatLng(
	lat: number,
	lng: number,
	zoom: number,
): Promise<PegmanCoverageHit | null> {
	const ms = getMapState().map?.meta.settings;
	const radiusM = clickSearchRadius(lat, zoom, ms?.searchRadius ?? undefined);
	const alts = getEnabledAltProviders();
	let fallbackToGoogle = false;
	let triedInjectRace = false;

	for (const provider of alts) {
		if (getProviderSettings(provider.id).fallbackToGoogle) fallbackToGoogle = true;
		if (isInjectProviderId(provider.id)) {
			if (triedInjectRace) continue;
			triedInjectRace = true;
			const hit = await raceInjectProvidersNear(lat, lng, radiusM);
			if (hit) {
				const loc = hit.toLocation();
				return {
					lat: loc.lat,
					lng: loc.lng,
					heading: loc.heading,
					panoId: loc.panoId,
					provider: hit.provider,
					thumbnailUrl: null,
				};
			}
			continue;
		}
		if (provider.id === "apple") {
			try {
				const pano = await getClosestPano(lat, lng, META_OPEN);
				if (pano) {
					const { heading } = headingPitchDeg(pano);
					return {
						lat: pano.lat,
						lng: pano.lon,
						heading,
						panoId: pano.panoid,
						provider: "apple",
						thumbnailUrl: null,
					};
				}
			} catch {
				// try the next provider
			}
			continue;
		}
		if (provider.id === "yandex") {
			try {
				const meta = await resolveYandexNear(lat, lng, radiusM);
				if (meta) {
					return {
						lat: meta.lat,
						lng: meta.lng,
						heading: meta.heading,
						panoId: meta.id,
						provider: "yandex",
						thumbnailUrl: null,
					};
				}
			} catch {
				// try the next provider
			}
		}
	}

	if (alts.length > 0 && !fallbackToGoogle) return null;

	const loc = await lookupStreetView(lat, lng, zoom, {
		preferOfficial: ms?.preferOfficial,
		onlyOfficial: ms?.onlyOfficial,
		pointAlongRoad: ms?.pointAlongRoad,
		preferDirection: ms?.preferDirection,
		defaultPanoId: ms?.defaultPanoId,
		preferHigherQuality: ms?.preferHigherQuality,
		minRadius: ms?.searchRadius ?? undefined,
	});
	if (!loc) return null;
	return {
		lat: loc.lat,
		lng: loc.lng,
		heading: loc.heading,
		panoId: loc.panoId,
		provider: loc.provider ?? "google",
		thumbnailUrl: loc.panoId ? svThumbnailUrl(loc.panoId, loc.heading, 203, 100) : null,
	};
}

export function clientPointToLatLng(
	host: { container: HTMLElement; containerPxToLatLng(x: number, y: number): LatLng | null },
	clientX: number,
	clientY: number,
): LatLng | null {
	const rect = host.container.getBoundingClientRect();
	if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
		return null;
	}
	return host.containerPxToLatLng(clientX - rect.left, clientY - rect.top);
}
