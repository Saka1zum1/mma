import { describe, it, expect } from "vitest";
import {
	DRAG_THRESHOLD_PX,
	applySwingMove,
	createSwingState,
	dropEase,
	edgePanDelta,
	haloDropPoint,
	headingFrame,
	swingFrame,
	tickSwing,
} from "@/lib/map/pegman/physics";
import { coveragePreviewThumbnailUrl } from "@/lib/map/pegman/coverage";
import { isV2Skin, pegmanSkinId, rawSpriteUrl } from "@/lib/map/pegman/sprites";

describe("pegman drop ease", () => {
	it("starts at 0 and ends at 1", () => {
		expect(dropEase(0)).toBeCloseTo(0, 5);
		expect(dropEase(1)).toBeCloseTo(1, 5);
	});

	it("is ahead of linear in the second half, matching the Maps fall curve", () => {
		expect(dropEase(0.5)).toBeLessThan(0.5);
	});
});

describe("pegman heading frames", () => {
	it("maps 0° to frame 0 and wraps 360°", () => {
		expect(headingFrame(0)).toBe(0);
		expect(headingFrame(360)).toBe(0);
	});

	it("matches the native minimap: 324.48° is frame 14 of 16", () => {
		expect(headingFrame(324.48)).toBe(14);
	});
});

describe("pegman swing", () => {
	it("rests on the center dangling frame", () => {
		expect(swingFrame(0)).toBe(8);
		expect(createSwingState().frame).toBe(8);
	});

	it("leans opposite the pointer delta", () => {
		const state = createSwingState();
		applySwingMove(state, 10, 200, 100, { left: 0, right: 800 });
		expect(state.lag).toBe(-10);
		expect(state.frame).toBe(swingFrame(-10));
	});

	it("settles lag back toward rest when the pointer stops", () => {
		const state = createSwingState();
		state.lag = 12;
		state.velocity = 0;
		for (let i = 0; i < 40; i++) tickSwing(state, 10);
		expect(Math.abs(state.lag)).toBeLessThan(12);
	});
});

describe("pegman drop geometry", () => {
	it("uses the halo center under the dangling sprite", () => {
		expect(haloDropPoint(100, 100, false)).toEqual({ x: 98.5, y: 157.5 });
		expect(haloDropPoint(100, 100, true)).toEqual({ x: 99, y: 121 });
	});

	it("prefers a live fuzz rect when the halo is on screen", () => {
		expect(haloDropPoint(0, 0, false, { left: 10, top: 20, width: 40, height: 40 })).toEqual({
			x: 30,
			y: 40,
		});
	});
});

describe("pegman edge pan", () => {
	it("pans toward the edge the pointer is near", () => {
		const rect = { left: 0, right: 400, top: 0, bottom: 300 };
		expect(edgePanDelta(10, 150, rect)).toEqual({ dx: -18, dy: 0 });
		expect(edgePanDelta(390, 10, rect)).toEqual({ dx: 18, dy: -18 });
		expect(edgePanDelta(200, 150, rect)).toEqual({ dx: 0, dy: 0 });
	});
});

describe("pegman skins", () => {
	it("falls back to the default skin", () => {
		expect(pegmanSkinId("nope")).toBe("default");
		expect(pegmanSkinId("zelda")).toBe("zelda");
	});

	it("loads v2 sheets for event skins and v3 otherwise", () => {
		expect(isV2Skin("zelda")).toBe(true);
		expect(rawSpriteUrl("runway", "default")).toContain("/pegman_v3/default/runway-");
		expect(rawSpriteUrl("dangling", "zelda")).toContain("/pegman_v2/zelda/pegman-dangling-");
	});
});

describe("coverage preview thumbnails", () => {
	const baiduSid = "0902420012250706095336842G5";
	const tencentSvid = "ABCDEF0123456789AB";

	it("builds Baidu pr3d hover thumbs", () => {
		const url = coveragePreviewThumbnailUrl("baidu", baiduSid, 48.06)!;
		expect(url).toContain("qt=pr3d");
		expect(url).toContain(`panoid=${baiduSid}`);
		expect(url).toContain("fovy=90");
		expect(url).toContain("quality=90");
		expect(url).toContain("width=198");
		expect(url).toContain("height=108");
		expect(url).toContain("from=PC");
		expect(url).toContain("heading=48.06");
	});

	it("builds Tencent level-0 thumbs", () => {
		const url = coveragePreviewThumbnailUrl("tencent", tencentSvid, 0)!;
		expect(url).toContain("/thumb?");
		expect(url).toContain("level=0");
		expect(url).toContain(`svid=${tencentSvid}`);
		expect(url).toContain("from=html5");
	});

	it("skips Apple and Yandex previews", () => {
		expect(coveragePreviewThumbnailUrl("apple", "x", 0)).toBeNull();
		expect(coveragePreviewThumbnailUrl("yandex", "y", 0)).toBeNull();
	});
});

describe("pegman drag threshold", () => {
	it("matches the helper's 4px click-vs-drag slop", () => {
		expect(DRAG_THRESHOLD_PX).toBe(4);
	});
});
