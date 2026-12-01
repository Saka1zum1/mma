import { emit as emitEvent } from "@/lib/events";

let trail: [number, number][] = [];
let facing = 0;

export function resetTrail(lng: number, lat: number, heading = 0) {
	trail = [[lng, lat]];
	facing = heading;
	emitEvent("trail:changed");
}

/** The heading the viewer settled on at the trail's tip. */
export function getTrailHeading(): number {
	return facing;
}

export function faceTrail(heading: number) {
	if (facing === heading) return;
	facing = heading;
	emitEvent("trail:changed");
}

export function pushTrail(lng: number, lat: number) {
	if (trail.length > 0) {
		const last = trail[trail.length - 1];
		if (last[0] === lng && last[1] === lat) return;
	}
	trail = [...trail, [lng, lat]];
	emitEvent("trail:changed");
}

export function clearTrail() {
	if (trail.length === 0) return;
	trail = [];
	emitEvent("trail:changed");
}

export function getTrail(): [number, number][] {
	return trail;
}
