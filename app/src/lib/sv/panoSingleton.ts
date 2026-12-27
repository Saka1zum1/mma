import type { Location, SeenEntry } from "@/bindings.gen";
import { createLocation } from "@/types";
import { getMapState, setActiveLocation, addLocations, fetchLocations } from "@/store/useMapStore";
import { getSettings, panoDisplayOptions } from "@/store/settings";
import { google } from "@/lib/sv/opensv";
import { patchOpenSV, setPanoHovered } from "@/lib/sv/opensvPatch";
import { seenSkipNext } from "@/lib/seen/seen";
import type { ResolvedPano } from "@/lib/sv/lookup";
import type { LocationPOV, PanoCapture } from "@/types";
import { displayZoom, storedZoom, PANO_PITCH, viewportZoomMin } from "@/lib/sv/constants";
import { clamp } from "@/types/util";

export let singletonPano: google.maps.StreetViewPanorama | null = null;

export const singletonDiv = (() => {
	const el = document.createElement("div");
	Object.assign(el.style, { width: "100%", height: "100%" });
	el.addEventListener("pointerenter", () => setPanoHovered(true));
	el.addEventListener("pointerleave", () => setPanoHovered(false));
	const BLOCKED = new Set([
		"arrowleft",
		"arrowright",
		"arrowup",
		"arrowdown",
		"w",
		"a",
		"s",
		"d",
		"+",
		"-",
		"=",
	]);
	el.addEventListener(
		"keydown",
		(e) => {
			if (BLOCKED.has(e.key.toLowerCase())) e.stopPropagation();
		},
		true,
	);
	el.addEventListener(
		"keyup",
		(e) => {
			if (BLOCKED.has(e.key.toLowerCase())) e.stopPropagation();
		},
		true,
	);
	return el;
})();

/** Widest zoom this viewer can show, from its current panel size. */
export function panoZoomMin(
	pano: google.maps.StreetViewPanorama | null = singletonPano,
): number {
	const div =
		(pano as unknown as { getDiv?: () => HTMLElement } | null)?.getDiv?.() ?? singletonDiv;
	return viewportZoomMin(div.clientWidth, div.clientHeight);
}

/** The viewer snapshots its container once per trigger, so a mid-layout read needs the next frame too. */
export function retriggerPanoResize(pano: google.maps.StreetViewPanorama | null | undefined): void {
	if (!pano || !google?.maps) return;
	google.maps.event.trigger(pano, "resize");
	requestAnimationFrame(() => {
		if (google?.maps) google.maps.event.trigger(pano, "resize");
	});
}

export function getPanorama(): google.maps.StreetViewPanorama | null {
	if (singletonPano) return singletonPano;
	if (!google?.maps) return null;
	singletonPano = new google.maps.StreetViewPanorama(singletonDiv, {
		disableDefaultUI: true,
		...panoDisplayOptions(getSettings()),
		motionTracking: false,
		visible: false,
	});
	patchOpenSV(singletonPano);
	singletonPano.addListener("pov_changed", () => {
		const pano = singletonPano;
		if (!pano) return;
		const pov = pano.getPov();
		const pitch = clamp(pov.pitch, PANO_PITCH);
		if (pitch !== pov.pitch) pano.setPov({ heading: pov.heading, pitch });
	});
	const root = Object.values(singletonPano).find((v) => v instanceof HTMLElement) as
		| HTMLElement
		| undefined;
	if (root) root.style.backgroundColor = "#000";
	return singletonPano;
}

/** The live viewer's camera in the stored zoom domain. Zeroed if there is no viewer. */
export function capturePov(
	pano: google.maps.StreetViewPanorama | null = singletonPano,
): LocationPOV {
	const pov = pano?.getPov();
	return {
		heading: pov?.heading ?? 0,
		pitch: pov?.pitch ?? 0,
		zoom: storedZoom(pano?.getZoom() ?? panoZoomMin(pano), panoZoomMin(pano)),
	};
}

/** Read the live viewer back into Location fields, the inverse of {@link applyResolved}.
 *  Null until the viewer has a position. Accepts an alt-provider panorama. */
export function capturePano(
	pano: google.maps.StreetViewPanorama | null = singletonPano,
): PanoCapture | null {
	const pos = pano?.getPosition();
	if (!pos) return null;
	return {
		...capturePov(pano),
		lat: pos.lat(),
		lng: pos.lng(),
		panoId: pano?.getPano() || null,
	};
}

export function clearSingletonPano() {
	if (singletonPano) singletonPano.setVisible(false);
	singletonPano = null;
}

export function applyResolved(
	sv: google.maps.StreetViewPanorama,
	result: ResolvedPano,
	loc: Location,
) {
	if (result.keepPanoId) {
		sv.setPano(result.keepPanoId);
	} else if (result.pano?.location?.pano) {
		sv.setPano(result.pano.location.pano);
	} else {
		sv.setPosition({ lat: loc.lat, lng: loc.lng });
	}
	sv.setZoom(displayZoom(loc.zoom, panoZoomMin(sv)));
	sv.setPov({ heading: loc.heading, pitch: loc.pitch });
	sv.setVisible(true);
	sv.focus();
}

/** Open a seen entry's panorama in the Street View viewer. */
export async function loadSeenPano(entry: SeenEntry) {
	seenSkipNext(entry.panoId);

	const [fetched] =
		entry.locationId != null
			? await fetchLocations({ type: "Locations", locations: [entry.locationId], name: null })
			: [];
	const existing = fetched && fetched.panoId === entry.panoId ? fetched : null;

	if (existing) {
		const active = getMapState().activeLocation;
		if (active?.id !== existing.id) {
			setActiveLocation(existing.id);
			return;
		}
	} else {
		const loc = createLocation({
			lat: entry.lat,
			lng: entry.lng,
			heading: entry.heading,
			pitch: entry.pitch,
			zoom: entry.zoom,
			panoId: entry.panoId,
			extra: entry.countryCode ? { countryCode: entry.countryCode } : undefined,
		});
		await addLocations([loc]);
		await setActiveLocation(loc.id, false);
		return;
	}

	if (!singletonPano) return;
	singletonPano.setPano(entry.panoId);
	singletonPano.setPov({ heading: entry.heading, pitch: entry.pitch });
	singletonPano.setZoom(displayZoom(entry.zoom, panoZoomMin(singletonPano)));
}
