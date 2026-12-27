import { useEffect, useRef } from "react";
import { hostInstance, type MapHost } from "@/lib/map/host";
import { headingFrame } from "@/lib/map/pegman/physics";
import { resolveSprite, rotateMetrics, spriteUrl } from "@/lib/map/pegman/sprites";
import { google } from "@/lib/sv/opensv";
import { singletonPano } from "@/lib/sv/panoSingleton";
import { getTrail, getTrailHeading } from "@/lib/sv/svTrail";
import { subscribe } from "@/lib/events";
import { useSetting } from "@/store/settings";
import { usePanoViewer } from "./PanoViewerContext";

function liveHeading(): number {
	const pov = singletonPano?.getPov();
	if (pov?.heading != null && Number.isFinite(pov.heading)) return pov.heading;
	return getTrailHeading();
}

/** Live viewer position: trail tip after walking, otherwise the open panorama. */
function livePosition(lat: number, lng: number): { lat: number; lng: number } {
	const trail = getTrail();
	const tip = trail[trail.length - 1];
	if (tip) return { lng: tip[0], lat: tip[1] };
	return { lat, lng };
}

function paintSprite(node: HTMLDivElement, url: string, frame: number) {
	const metrics = rotateMetrics(url);
	const w = 49;
	const h = 52;
	node.style.width = `${w}px`;
	node.style.height = `${h}px`;
	node.style.backgroundImage = `url("${url}")`;
	node.style.backgroundSize = `${w}px ${h * metrics.frames}px`;
	node.style.backgroundPosition = `0 ${-frame * h}px`;
	node.classList.toggle("is-v2", metrics.v2);
}

/**
 * Minimap Pegman — rotating sprite glued to the live viewer pose.
 *
 * Google Maps: same path as the map-making helper. The node lives in
 * OverlayView's floatPane, and position is written in `draw()` so it uses the
 * projection Google Maps just committed for this frame. Listening to
 * `bounds_changed` and reading a projector OverlayView is one frame late, and
 * after zoom/drag the last event can leave the sprite parked at a stale pixel.
 *
 * MapLibre: `render` fires after each painted frame, which is the equivalent
 * sync point. `move` alone can miss the last frame of an ease.
 */
export function MinimapPegman({ host }: { host: MapHost }) {
	const enabled = useSetting("showPegman");
	const hidePanoUI = useSetting("hidePanoUI");
	const skin = useSetting("pegmanStyle");
	const active = enabled && !hidePanoUI;
	const { lat, lng } = usePanoViewer();
	const poseRef = useRef({ lat, lng });
	poseRef.current = { lat, lng };
	const redrawRef = useRef<() => void>(() => {});

	useEffect(() => {
		redrawRef.current();
	}, [lat, lng]);

	useEffect(() => {
		if (!active) return;

		const node = document.createElement("div");
		node.className = "minimap-pegman";
		node.setAttribute("aria-hidden", "true");

		let cancelled = false;

		const paint = () => {
			paintSprite(node, spriteUrl("rotating", skin), headingFrame(liveHeading()));
		};

		void resolveSprite("rotating", skin).then(() => {
			if (cancelled) return;
			paint();
			redrawRef.current();
		});
		paint();

		const pose = () => livePosition(poseRef.current.lat, poseRef.current.lng);

		if (host.kind === "google") {
			const map = hostInstance(host, "google");
			if (!map || !google?.maps?.OverlayView) return;

			const overlay = new google.maps.OverlayView();
			overlay.onAdd = () => {
				overlay.getPanes()?.floatPane.appendChild(node);
				paint();
			};
			overlay.draw = () => {
				const projection = overlay.getProjection();
				const { lat: pLat, lng: pLng } = pose();
				if (!projection) return;
				const point = projection.fromLatLngToDivPixel(new google.maps.LatLng(pLat, pLng));
				if (!point) {
					node.style.visibility = "hidden";
					return;
				}
				node.style.visibility = "visible";
				node.style.left = `${point.x}px`;
				node.style.top = `${point.y}px`;
				paint();
			};
			overlay.onRemove = () => {
				node.remove();
			};
			overlay.setMap(map);

			const redraw = () => {
				if (!cancelled) overlay.draw();
			};
			redrawRef.current = redraw;
			const offTrail = subscribe("trail:changed", redraw);
			const povListener = singletonPano?.addListener("pov_changed", redraw);
			const posListener = singletonPano?.addListener("position_changed", redraw);

			return () => {
				cancelled = true;
				redrawRef.current = () => {};
				offTrail();
				povListener?.remove();
				posListener?.remove();
				overlay.setMap(null);
			};
		}

		const map = hostInstance(host, "maplibre");
		if (!map) return;

		const container = host.container;
		const prevPosition = container.style.position;
		if (!container.style.position || container.style.position === "static") {
			container.style.position = "relative";
		}
		container.appendChild(node);

		const place = () => {
			if (cancelled) return;
			const px = host.latLngToContainerPx(pose());
			if (!px) {
				node.style.visibility = "hidden";
				return;
			}
			node.style.visibility = "visible";
			node.style.left = `${px.x}px`;
			node.style.top = `${px.y}px`;
			paint();
		};

		place();
		redrawRef.current = place;
		map.on("render", place);
		const offTrail = subscribe("trail:changed", place);
		const povListener = singletonPano?.addListener("pov_changed", place);
		const posListener = singletonPano?.addListener("position_changed", place);

		return () => {
			cancelled = true;
			redrawRef.current = () => {};
			map.off("render", place);
			offTrail();
			povListener?.remove();
			posListener?.remove();
			node.remove();
			if (!prevPosition) container.style.position = "";
		};
	}, [active, host, skin]);

	return null;
}
