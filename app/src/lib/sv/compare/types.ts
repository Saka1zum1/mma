/** Shared types for the Street View compare overlay. */

export type CompareMode = "overlap" | "split";

export type CompareSide = "left" | "right";

export type CompareProvider = "google" | "baidu" | "tencent";

export interface CompareDate {
	panoId: string;
	date: Date;
	label: string;
}

export interface ComparePanoInfo {
	panoId: string;
	heading: number;
	world: { width: number; height: number };
	provider: CompareProvider;
	dates: CompareDate[];
}

export interface ComparePose {
	heading: number;
	/** Maps JS pitch: 0 = horizon, positive = looking up. */
	pitch: number;
	fovDeg: number;
	yaw: number;
	/** Renderer pitch in radians (toolkit / Kakao convention). */
	pitchRad: number;
	fov: number;
}

export interface CompareSnapshot {
	on: boolean;
	exiting: boolean;
	available: boolean;
	mode: CompareMode;
	ratio: number;
	left: CompareDate | null;
	right: CompareDate | null;
	livePanoId: string | null;
	dates: CompareDate[];
	status: string;
	menu: CompareSide | "";
}
