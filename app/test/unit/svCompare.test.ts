import { describe, it, expect } from "vitest";
import { fovForZoom } from "@/lib/sv/mapsLink";
import { poseFromCamera } from "@/lib/sv/compare/pose";
import { canComparePano, closestCompareDate, compareProviderOf } from "@/lib/sv/compare/support";
import { compareZoomMax } from "@/lib/sv/compare/tiles";

describe("compare pose", () => {
	it("maps Maps JS pitch onto the overlay shader (horizon 0 → renderer 0)", () => {
		const pose = poseFromCamera(90, 0, 1);
		expect(pose.heading).toBe(90);
		expect(pose.pitchRad).toBeCloseTo(0);
		expect(pose.fovDeg).toBeCloseTo(fovForZoom(1));
	});

	it("negates Maps JS pitch so looking up matches toolkit tilt > 90", () => {
		const up = poseFromCamera(0, 20, 1);
		const down = poseFromCamera(0, -20, 1);
		expect(up.pitchRad).toBeLessThan(0);
		expect(down.pitchRad).toBeGreaterThan(0);
	});
});

describe("compare support", () => {
	it("accepts Google official, Baidu, and Tencent ids", () => {
		expect(compareProviderOf("KQ2dSFpRKZZMxJEBc4FhcA")).toBe("google");
		expect(canComparePano("BAIDU:abc")).toBe(true);
		expect(canComparePano("TENCENT:abc")).toBe(true);
	});

	it("rejects unofficial Google, Yandex, and Apple ids", () => {
		expect(canComparePano("F:abc")).toBe(false);
		expect(canComparePano("CIHMxxxxxxxxxxxxxxxxxx")).toBe(false);
		expect(canComparePano("YANDEX:abc")).toBe(false);
		expect(canComparePano(null)).toBe(false);
	});

	it("picks the closest unused capture month", () => {
		const dates = [
			{ panoId: "a", date: new Date(2018, 5, 1) },
			{ panoId: "b", date: new Date(2020, 5, 1) },
			{ panoId: "c", date: new Date(2022, 5, 1) },
		];
		expect(closestCompareDate(dates, new Date(2020, 6, 1), "b")?.panoId).toBe("c");
		expect(closestCompareDate(dates, new Date(2018, 0, 1), "a")?.panoId).toBe("b");
	});
});

describe("compare zoom", () => {
	it("derives pyramid depth from world width", () => {
		expect(compareZoomMax({ width: 16384, height: 8192 })).toBe(5);
		expect(compareZoomMax({ width: 4096, height: 2048 })).toBe(3);
	});
});
