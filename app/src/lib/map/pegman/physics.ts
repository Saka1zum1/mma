/** Pegman drag/drop feel, matching the map-making helper's native Maps timings. */

export const DRAG_THRESHOLD_PX = 4;
export const EDGE_PAN_MARGIN_PX = 48;
export const EDGE_PAN_STEP_PX = 18;
export const SWING_EDGE_MARGIN_PX = 50;
export const SWING_EDGE_TRAVEL_PX = 50;
export const DROP_FALL_PX = 40;
export const DROP_DURATION_MS = 300;
export const RETURN_DURATION_MS = 500;
export const HOVER_DELAY_MS = 420;
export const HOVER_STICKY_PX = 6;
export const ROTATE_FRAMES = 16;

export function clamp(n: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, n));
}

/** Cubic-bezier(0.33333, 0, 0.66667, 0.33333) used by the native drop fall. */
export function dropEase(t: number): number {
	const x1 = 0.33333;
	const y1 = 0;
	const x2 = 0.66667;
	const y2 = 0.33333;
	const cx = 3 * x1;
	const bx = 3 * (x2 - x1) - cx;
	const ax = 1 - cx - bx;
	const cy = 3 * y1;
	const by = 3 * (y2 - y1) - cy;
	const ay = 1 - cy - by;
	const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
	const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
	const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
	let u = t;
	for (let i = 0; i < 6; i++) {
		const x = sampleX(u) - t;
		const dx = sampleDX(u);
		if (Math.abs(x) < 1e-5 || Math.abs(dx) < 1e-5) break;
		u -= x / dx;
	}
	return sampleY(clamp(u, 0, 1));
}

export function headingFrame(heading: number, frames = ROTATE_FRAMES): number {
	const normalized = (((Number(heading) || 0) % 360) + 360) % 360;
	return Math.round((normalized / 360) * frames) % frames;
}

export function swingFrame(lag: number): number {
	return clamp(Math.round(8 + lag / 2.5), 0, 16);
}

export interface SwingState {
	lag: number;
	velocity: number;
	edge: number;
	drive: number;
	frame: number;
}

export function createSwingState(): SwingState {
	return { lag: 0, velocity: 0, edge: 0, drive: 0, frame: 8 };
}

export function swingStepMs(dangleSpeed = 1): number {
	return Math.max(4, Math.round(10 / (dangleSpeed > 0 ? dangleSpeed : 1)));
}

/** Horizontal drag: lag follows the inverse of pointer dx, then edge pull takes over. */
export function applySwingMove(
	state: SwingState,
	dx: number,
	clientX: number,
	startX: number,
	mapRect: { left: number; right: number } | null,
): void {
	state.lag = clamp(state.lag - dx, -20, 20);
	let pull = 0;
	if (mapRect && Math.abs(clientX - startX) > SWING_EDGE_TRAVEL_PX) {
		if (clientX < mapRect.left + SWING_EDGE_MARGIN_PX) pull = 1;
		else if (clientX > mapRect.right - SWING_EDGE_MARGIN_PX) pull = -1;
	}
	state.edge = pull;
	state.frame = swingFrame(state.lag);
}

export function tickSwing(state: SwingState, step: number): void {
	if (state.edge) {
		if (state.lag * state.edge > 18) state.drive = -state.edge;
		else if (state.lag * state.edge < 13) state.drive = state.edge;
		state.velocity = clamp(state.velocity + state.drive * 0.01, -0.05, 0.05);
	} else {
		state.velocity -= (0.0045 * state.velocity + 0.009 ** 2 * state.lag) * step;
	}
	state.lag = clamp(state.lag + state.velocity * step, -20, 20);
	state.frame = swingFrame(state.lag);
}

export function swingStillMoving(state: SwingState): boolean {
	return Boolean(state.edge) || Math.abs(state.lag) > 1 || Math.abs(state.velocity) > 0.05;
}

export function edgePanDelta(
	clientX: number,
	clientY: number,
	rect: { left: number; right: number; top: number; bottom: number },
): { dx: number; dy: number } {
	let dx = 0;
	let dy = 0;
	if (clientX < rect.left + EDGE_PAN_MARGIN_PX) dx = -EDGE_PAN_STEP_PX;
	else if (clientX > rect.right - EDGE_PAN_MARGIN_PX) dx = EDGE_PAN_STEP_PX;
	if (clientY < rect.top + EDGE_PAN_MARGIN_PX) dy = -EDGE_PAN_STEP_PX;
	else if (clientY > rect.bottom - EDGE_PAN_MARGIN_PX) dy = EDGE_PAN_STEP_PX;
	return { dx, dy };
}

export function flyerOffset(v2: boolean): { x: number; y: number } {
	return v2 ? { x: 26, y: 12 } : { x: 37, y: 18 };
}

export function flyerSize(v2: boolean): { w: number; h: number } {
	return v2 ? { w: 52, h: 36 } : { w: 75, h: 75 };
}

/** Halo / fuzz center: the point Google Maps uses as the drop location. */
export function haloDropPoint(
	clientX: number,
	clientY: number,
	v2: boolean,
	fuzz?: { left: number; top: number; width: number; height: number } | null,
): { x: number; y: number } {
	if (fuzz && fuzz.width > 0 && fuzz.height > 0) {
		return { x: fuzz.left + fuzz.width / 2, y: fuzz.top + fuzz.height / 2 };
	}
	const off = flyerOffset(v2);
	const left = Math.round(clientX - off.x);
	const top = Math.round(clientY - off.y);
	return v2 ? { x: left + 25, y: top + 33 } : { x: left + 35.5, y: top + 75.5 };
}

export function dropDurationMs(dropSpeed = 1): number {
	return Math.max(150, Math.round(DROP_DURATION_MS / (dropSpeed > 0 ? dropSpeed : 1)));
}
