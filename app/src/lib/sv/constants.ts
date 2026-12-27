import { range } from "@/types/util";

export const SV_SEARCH_RADIUS = 50;
export const SV_OFFICIAL_FALLBACK_RADIUS = 25;
export const SV_CONCURRENCY = 128;
/** GetMetadata requests a procedure may keep in flight, at up to 200 panos each. Tuned
 *  against the engine's connection pool: wider stopped helping at 50k rows. */
export const GET_METADATA_INFLIGHT = 192;
/** SingleImageSearch location lookups a procedure may keep in flight, one pano each.
 *  Tuned with the connection pool; 1024 measured slower. */
export const LOCATION_SEARCH_INFLIGHT = 512;
export const SV_JUMP_RADIUS = 100;

export const PANO_ZOOM = range([-3, 4]);
/** One degree short of the pole, so a cursor projected at the nadir stays under the pointer. */
export const PANO_PITCH = range([-89, 89]);

/** Widest zoom the viewport can show. Unsized viewers fall back to the old floor of -3. */
export function viewportZoomMin(width: number, height: number): number {
	return width > 0 && height > 0 ? 1 - Math.log2(width / height) : PANO_ZOOM.min;
}

/** Stored -> live pano zoom: 0 (unset) renders fully zoomed out for the current viewport. */
export const displayZoom = (stored: number, min: number = PANO_ZOOM.min) =>
	stored === 0 ? min : stored;
/** Live -> stored pano zoom: the fully-out floor collapses to 0 (unset); partial zooms persist. */
export const storedZoom = (display: number, min: number = PANO_ZOOM.min) =>
	display <= min + 1e-6 ? 0 : display;
/** One zoom step in: fully-out returns to 0, then the 0..4 grid. */
export const zoomInStep = (z: number, _min: number = PANO_ZOOM.min) =>
	z < 0 ? 0 : Math.min(PANO_ZOOM.max, z + 1);
/** One zoom step out: down the grid to 0, then fully out. */
export const zoomOutStep = (z: number, min: number = PANO_ZOOM.min) => (z <= 0 ? min : z - 1);

export const BLOBBY_ZOOM_THRESHOLD = 13;

export const FRAME_MS = 16.667;
