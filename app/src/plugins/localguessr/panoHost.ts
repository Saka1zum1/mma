import { createLocation, LocationFlag } from "@/types";
import type { Location } from "@/bindings.gen";
import {
	getPanorama,
	retriggerPanoResize,
	singletonDiv,
	applyResolved,
} from "@/lib/sv/panoSingleton";
import { loadOpenSV, google } from "@/lib/sv/opensv";
import { resolvePano } from "@/lib/sv/lookup";
import {
	findPanoProvider,
	setActivePanoViewport,
	type PanoProviderSession,
} from "@/lib/sv/panoProvider";
import { getLocationProvider } from "@/lib/sv/providers/types";
import { prefixBaidu } from "@/lib/sv/baidu/prefix";
import { prefixTencent } from "@/lib/sv/tencent/prefix";
import { ensureProviderEnabled } from "@/lib/sv/providers/settings";
import { installGoogleInjectBridge } from "@/lib/sv/providers/googleInject";
import { viewportZoomMin } from "@/lib/sv/constants";
import { pointNorthFrame, tweenPov } from "@/lib/sv/tweenPov";
import type { MovementMode, RoundLocation } from "./game";

type Pano = google.maps.StreetViewPanorama;

let hostEl: HTMLElement | null = null;
let session: PanoProviderSession | null = null;
let mode: MovementMode = "moving";
let cancelPointNorth: (() => void) | null = null;
const listeners = new Set<() => void>();

function active(): Pano | null {
	return session?.panorama ?? getPanorama();
}

function notify() {
	for (const listener of listeners) listener();
}

function toLocation(round: RoundLocation): Location {
	return createLocation({
		id: round.id,
		lat: round.lat,
		lng: round.lng,
		heading: round.heading,
		pitch: round.pitch,
		zoom: round.zoom,
		panoId: round.panoId,
		provider: round.provider,
		flags: round.panoId ? LocationFlag.LoadAsPanoId : LocationFlag.None,
	});
}

function applyMovement(pano: Pano | null) {
	if (!pano) return;
	const moving = mode === "moving";
	pano.setOptions({
		linksControl: moving,
		clickToGo: moving,
		scrollwheel: mode !== "nmpz",
		addressControl: false,
		zoomControl: false,
		fullscreenControl: false,
		showRoadLabels: false,
		enableCloseButton: false,
	});
	session?.setMovementMode?.(mode === "noMove" ? "no-move" : mode);
}

const pano = {
	/** Live panorama for the game host (provider session or OpenSV singleton). */
	panorama: () => active(),
	panoId: () => active()?.getPano() ?? null,
	pov: () => {
		const view = active()?.getPov();
		return { heading: view?.heading ?? 0, pitch: view?.pitch ?? 0 };
	},
	/** Same tweened point-north as the editor hotkey / compass control. */
	pointNorth: () => {
		const view = active();
		if (!view) return;
		cancelPointNorth?.();
		const live = view.getPov();
		const next = pointNorthFrame(live.heading, live.pitch);
		if (next.lookDown) {
			const div = hostEl ?? undefined;
			view.setZoom(viewportZoomMin(div?.clientWidth ?? 0, div?.clientHeight ?? 0));
		}
		cancelPointNorth = tweenPov(view, next, () => {
			cancelPointNorth = null;
		});
	},
	mount(host: HTMLElement) {
		hostEl = host;
		return () => {
			if (hostEl !== host) return;
			hostEl = null;
			session?.destroy();
			session = null;
			setActivePanoViewport(null);
		};
	},
	on(_event: "pano_changed", cb: () => void) {
		listeners.add(cb);
		const view = active();
		const listener = view?.addListener("pano_changed", cb);
		return () => {
			listeners.delete(cb);
			listener?.remove();
		};
	},
	configure(options: { linksControl?: boolean; scrollwheel?: boolean } | object) {
		const opts = options as { linksControl?: boolean; scrollwheel?: boolean };
		mode = opts.linksControl ? "moving" : opts.scrollwheel === false ? "nmpz" : "noMove";
		applyMovement(active());
	},
	jump(target: string | { lat: number; lng: number }, frame?: { heading: number; pitch: number }) {
		const view = active();
		if (!view) return;
		if (typeof target === "string") {
			const current = view.getPano() ?? "";
			let id = target;
			if (current.startsWith("BAIDU:")) id = prefixBaidu(target);
			else if (current.startsWith("TENCENT:")) id = prefixTencent(target);
			view.setPano(id);
		} else view.setPosition(target);
		if (frame) view.setPov(frame);
		notify();
	},
	async show(round: RoundLocation, _opts?: { concealUntilReady?: boolean }) {
		const loc = toLocation(round);
		const host = hostEl;
		if (!host) return { status: "cancelled" as const, value: false };
		const provider = findPanoProvider(loc);
		ensureProviderEnabled(getLocationProvider(loc));
		if (provider) {
			if (host.contains(singletonDiv)) singletonDiv.remove();
			host.replaceChildren();
			session?.destroy();
			session = await provider.open(host, loc);
			setActivePanoViewport(session.viewport ?? host, session.resize ?? null);
			applyMovement(session.panorama);
			retriggerPanoResize(session.panorama);
			notify();
			return { status: "ok" as const, value: true };
		}
		await loadOpenSV();
		if (!google?.maps) return { status: "ok" as const, value: false };
		const inject = getLocationProvider(loc);
		if (inject === "baidu" || inject === "tencent") await installGoogleInjectBridge();
		if (!host.contains(singletonDiv)) {
			host.replaceChildren();
			host.appendChild(singletonDiv);
		}
		const view = getPanorama();
		if (!view) return { status: "ok" as const, value: false };
		view.setVisible(true);
		const resolved = await resolvePano(loc);
		if (!resolved.pano) return { status: "ok" as const, value: false };
		applyResolved(view, resolved, loc);
		applyMovement(view);
		retriggerPanoResize(view);
		notify();
		return { status: "ok" as const, value: true };
	},
	async preload(_round: RoundLocation) {},
};

export function usePano() {
	return pano;
}
