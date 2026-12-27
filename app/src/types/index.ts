import type {
	CameraType,
	Location,
	LocationPatch_Deserialize as LocationPatch,
} from "@/bindings.gen";
import { normalizeLocationStorageFields } from "@/lib/sv/providers/panoIdStorage";

/** Street View camera orientation (POV). */
export type LocationPOV = Pick<Location, "heading" | "pitch" | "zoom">;
/** Heading, pitch, zoom and pano id — the view a generated location carries. */
export type PanoView = LocationPOV & Pick<Location, "panoId">;
/** The camera fields a Location and the live Street View viewer share. */
export type PanoCapture = LocationPOV & Pick<Location, "lat" | "lng" | "panoId">;

export type LatLng = google.maps.LatLngLiteral;
export type Bounds = google.maps.LatLngBoundsLiteral;

export function isWorldBounds(b: Bounds): boolean {
	return b.south === -90 && b.west === -180 && b.north === 90 && b.east === 180;
}

export function scoreTupleToBounds([s, w, n, e]: [number, number, number, number]): Bounds {
	return { south: s, west: w, north: n, east: e };
}

export function bboxTupleToBounds(t: [number, number, number, number] | null): Bounds | null {
	if (!t) return null;
	return { south: t[1], west: t[0], north: t[3], east: t[2] };
}

export function boundsToScoreTuple(b: Bounds): [number, number, number, number] {
	return [b.south, b.west, b.north, b.east];
}

export const enum LocationFlag {
	None = 0,
	LoadAsPanoId = 1,
	Informational = 2,
	// Virtual-preview kind tags. JS-only and set only on the ephemeral active-location preview
	// (never persisted) — strip with VIRTUAL_FLAGS before materializing one into the map.
	ImportPreview = 4,
	SeenOverlay = 8,
}

/** Mask of the virtual-only kind bits, to clear when turning a preview into a real location. */
export const VIRTUAL_FLAGS = LocationFlag.ImportPreview | LocationFlag.SeenOverlay;

/** Panorama source type from Google's internal metadata. */
export const enum PanoType {
	Official = 2,
	Unknown = 3,
	UserUploaded = 10,
}

/**
 * One finding of a Street View coverage check. `validate` answers each row with the
 * findings that apply, combined into one number.
 */
export const ValidationFlag = {
	/** No findings: the location's coverage checked out. */
	None: 0,
	/** Official coverage newer than the location's stored pano exists. */
	Newer: 1,
	/** The location is pinned to a pano other than the one its coordinates load. */
	OffDefault: 2,
	/** The pano the location's coordinates load is not the newest capture there. */
	DefaultStale: 4,
	/** The location's pinned pano no longer loads, though coverage still exists at its coordinates. */
	PanoIdBroke: 8,
	/** The coverage the location shows is unofficial. */
	Unofficial: 16,
	/** The location shows bad-camera coverage, but its timeline holds a better camera capture. */
	GoodcamAvailable: 32,
	/** No coverage was found, neither the stored pano nor any within the search radius. */
	NotFound: 64,
} as const;

export type ValidationFlag = (typeof ValidationFlag)[keyof typeof ValidationFlag];

/** The `extra` fields an enrichment run derives for a pano, from `panoFields`. */
export interface PanoExtra {
	altitude: number;
	panoType: PanoType;
	/** Null when the tile height matches no known generation. */
	cameraType: CameraType | null;
	countryCode: string | null;
	uploaderName: string | null;
	/** Capture-time driving direction in degrees (0-360), per Google. */
	drivingDirection: number | null;
	/** Capture month as `YYYY-MM`; null when the pano carries no date. */
	imageDate: string | null;
	/** Every capture month in the pano's timeline, ascending. */
	coverageDates: string[];
}

/** One decoded GetMetadata image: flat, plain JSON, no live objects. This is the app's
 *  panorama, not a transcription of the Maps JS API's. Anything derivable from these
 *  fields is a function in `@/lib/sv/getMetadata`, not a field here. */
export interface Pano {
	/** This image's own pano id, "" when the response carries no key. */
	pano: string;
	/** Which imagery collection the id belongs to; also what `extra.panoType` stores. */
	panoFrontend: PanoType;
	lat: number;
	lng: number;
	altitude: number;
	/** The camera's orientation. The Maps JS API builds its whole tile frame out of this. */
	pov: { heading: number; tilt: number; roll: number } | null;
	worldSize: { width: number; height: number };
	tileSize: { width: number; height: number };
	copyright: string;
	/** `description.description[].text`, joined with ", ". */
	description: string;
	/** The first of those parts alone, which is what the Maps JS API calls the short description. */
	shortDescription: string;
	uploaderName: string | null;
	countryCode: string | null;
	/** Non-null marks an indoor/tripod pano; a level carrying no id still counts. */
	levelId: number | null;
	/** Neighbouring panos, resolved to ids. */
	links: { pano: string; heading: number }[];
	/** Capture timeline, ascending. `date` is the civil day, `YYYY-MM-DD`. */
	time: { pano: string; date: string }[];
	/** This image's own capture date; month and day are 0 when absent. */
	date: { year: number; month: number; day: number } | null;
	/** "launch" = car, "scout" = the special-collects pipeline. */
	source: string | null;
}

export function hasLoadAsPanoId(loc: Location): boolean {
	return (loc.flags & LocationFlag.LoadAsPanoId) !== 0;
}

export function isInformational(loc: Location): boolean {
	return (loc.flags & LocationFlag.Informational) !== 0;
}

export function isPinnedToPano(loc: Location): boolean {
	return hasLoadAsPanoId(loc) && loc.panoId != null;
}

/** Virtual locations exist only ephemerally as the single active-location preview — never in
 *  the map. They display like real locations but every mutate path no-ops. Identity is a unique
 *  negative id (so id-only checks work); the kind rides in `flags` (read where you hold the
 *  full Location). */
export function isVirtualLocation(loc: { id: number }): boolean {
	return loc.id < 0;
}

/** A location you already hold in full, or just its id to fetch on demand.
 *  Lets the pick -> activate path carry "materialized or not" as plain data;
 *  `resolveLocation` (in the store) fetches only the id case. */
export type MaybeLocation = Location | number;

export function locId(m: MaybeLocation): number {
	return typeof m === "number" ? m : m.id;
}

export function isImportPreview(loc: Location): boolean {
	return (loc.flags & LocationFlag.ImportPreview) !== 0;
}

export function isSeenPreview(loc: Location): boolean {
	return (loc.flags & LocationFlag.SeenOverlay) !== 0;
}

/** Build a new Location from lat/lng plus overrides. Its `id` is 0, whatever the
 *  overrides hold, until `addLocations` writes the real id back into the object. */
export function createLocation(partial: Partial<Location> & LatLng): Location {
	const normalized = normalizeLocationStorageFields(partial);
	return {
		heading: 0,
		pitch: 0,
		zoom: 0,
		panoId: null,
		provider: "google",
		flags: LocationFlag.None,
		tags: [],
		extra: null,
		createdAt: Math.floor(Date.now() / 1000),
		modifiedAt: null,
		...normalized,
		id: 0,
	};
}

/** A new Location at the viewer's live camera, carrying `source`'s flags, provider, and
 *  the given tags. `extra` describes the pano it was fetched for, so it only survives a
 *  drop that stayed on that pano. */
export function dropLocation(
	source: Location,
	live: PanoCapture,
	panoId: string | null,
	tags: number[],
): Location {
	const loc = createLocation({
		...live,
		panoId,
		provider: source.provider,
		flags: source.flags,
		tags,
	});
	loc.extra = loc.panoId === source.panoId ? source.extra : null;
	return loc;
}

/** Apply a LocationPatch JS-side, mirroring Rust's `overlay_update`: `extra` is a
 *  JSON Merge Patch (RFC 7386) — keys shallow-merge, a null value deletes its key,
 *  and a null patch clears extra entirely. */
export function applyLocationPatch(loc: Location, patch: LocationPatch): Location {
	const { extra: extraPatch, ...rest } = patch;
	const normalized = normalizeLocationStorageFields({
		...rest,
		provider: rest.provider ?? loc.provider,
	});
	const next = { ...loc, ...normalized } as Location;
	if (extraPatch !== undefined) {
		if (extraPatch === null) {
			next.extra = null;
		} else {
			const merged: Record<string, unknown> = { ...loc.extra };
			for (const [k, v] of Object.entries(extraPatch as Record<string, unknown>)) {
				if (v === null) delete merged[k];
				else merged[k] = v;
			}
			next.extra = Object.keys(merged).length > 0 ? merged : null;
		}
	}
	return next;
}

export type SortMode = "name" | "created" | "opened" | "amount";
export type TagSortMode = "default" | "name" | "amount";

export type WorkArea =
	| "overview"
	| "location"
	| "duplicates"
	| "import"
	| "plugin"
	| "providers"
	| "diff";

/** Hex like "#1098ad"; legacy stored prefs may hold an Open Props ramp name. */
export type SvColor = string;

export type MapTypeKey = "map" | "satellite" | "osm" | "vector";
export type SvCoverageType = "official" | "unofficial" | "default";
export type SvThickness = "default" | "high";
export type MarkerStyle = "pin" | "circle" | "arrow";
