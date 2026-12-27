import { fovForZoom } from "@/lib/sv/mapsLink";
import type { ComparePose } from "./types";

const DEG = Math.PI / 180;

/**
 * Convert the live StreetViewPanorama camera into the compare renderer's pose.
 *
 * Maps JS: heading 0 = north, pitch 0 = horizon, pitch > 0 = looking up.
 * Toolkit / Google Maps page internals: tilt 90 = horizon, tilt < 90 = looking down.
 * The overlay shader uses toolkit pitch = 90 - tilt = -mapsJsPitch.
 */
export function poseFromCamera(heading: number, pitch: number, zoom: number): ComparePose {
	const fovDeg = fovForZoom(zoom);
	return {
		heading,
		pitch,
		fovDeg,
		yaw: heading * DEG,
		pitchRad: -pitch * DEG,
		fov: fovDeg * DEG,
	};
}

export function poseFromPanorama(pano: google.maps.StreetViewPanorama): ComparePose | null {
	const pov = pano.getPov();
	if (!pov || !Number.isFinite(pov.heading) || !Number.isFinite(pov.pitch)) return null;
	const zoom = pano.getZoom();
	if (!Number.isFinite(zoom)) return null;
	return poseFromCamera(pov.heading, pov.pitch, zoom);
}

export function poseKey(pose: ComparePose): string {
	return `${pose.heading.toFixed(4)}|${pose.pitch.toFixed(4)}|${pose.fovDeg.toFixed(4)}`;
}
