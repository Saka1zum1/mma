/** Nearby Street View peek for Pegman hover, without adding a map location. */

import { baiduPr3dThumbUrl } from "@/lib/sv/baidu/endpoints";
import { stripBaidu } from "@/lib/sv/baidu/prefix";
import { clickSearchRadius, lookupStreetView, svThumbnailUrl } from "@/lib/sv/lookup";
import { getEnabledAltProviders, getProviderSettings } from "@/lib/sv/providers/settings";
import { isInjectProviderId, raceInjectProvidersNear } from "@/lib/sv/providers/race";
import { tencentThumbUrl } from "@/lib/sv/tencent/endpoints";
import { stripTencent } from "@/lib/sv/tencent/prefix";
import { getMapState } from "@/store/useMapStore";
import type { LatLng } from "@/types";

/** Hover / map-preview thumb URLs (not full download resolution). */
export function coveragePreviewThumbnailUrl(
	provider: string,
	panoId: string | null,
	heading: number,
): string | null {
	if (!panoId) return null;
	if (provider === "google") return svThumbnailUrl(panoId, heading, 203, 100);
	if (provider === "baidu") {
		return baiduPr3dThumbUrl(stripBaidu(panoId), {
			heading,
			pitch: 0,
			width: 198,
			height: 108,
			fovy: 90,
			quality: 90,
			from: "PC",
		});
	}
	if (provider === "tencent") return tencentThumbUrl(stripTencent(panoId));
	return null;
}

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
					thumbnailUrl: coveragePreviewThumbnailUrl(
						hit.provider,
						loc.panoId,
						loc.heading,
					),
				};
			}
			continue;
		}
		// Apple / Yandex: coverage exists but hover previews are not wired yet.
		if (provider.id === "apple" || provider.id === "yandex") continue;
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
		thumbnailUrl: coveragePreviewThumbnailUrl(loc.provider ?? "google", loc.panoId, loc.heading),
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
