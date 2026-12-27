import type { Gradient, GradientStop, RGB } from "mma-plugin-types";

const { evenStops, colorAt, GRADIENTS } = MMA;

export const DEFAULT_GRADIENT_ID = "classic";

/** A gradient a map carries, as stored: 1.1 kept bare colours at implicit even spacing. */
export function normalizeGradient(g: Gradient): Gradient {
	const raw: unknown[] = Array.isArray(g.stops) ? g.stops : [];
	if (raw.length > 0 && Array.isArray(raw[0])) return { ...g, stops: evenStops(raw as RGB[]) };
	const stops = (raw as GradientStop[])
		.filter((s) => s && Array.isArray(s.color))
		.map((s) => ({
			color: [...s.color] as RGB,
			pos: Math.min(1, Math.max(0, Number(s.pos) || 0)),
		}))
		.sort((a, b) => a.pos - b.pos);
	return { ...g, stops };
}

export function resolveGradient(id: string, extras: Gradient[] = []): Gradient {
	return MMA.Gradients.find(id, extras) ?? GRADIENTS[0];
}

export function gradientIdFromLegacyIndex(index: unknown): string {
	if (typeof index !== "number") return DEFAULT_GRADIENT_ID;
	return GRADIENTS[index]?.id ?? DEFAULT_GRADIENT_ID;
}

/** deck.gl's HeatmapLayer spreads colorRange evenly, so stop positions are resampled. */
export function sampleColorRange(stops: GradientStop[], n = 32): RGB[] {
	if (stops.length === 0) return sampleColorRange(GRADIENTS[0].stops, n);
	if (n === 1) return [colorAt(stops, 0)];
	return Array.from({ length: n }, (_, i) => colorAt(stops, i / (n - 1)));
}
