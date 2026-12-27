/** Google Maps Pegman sprite sheets (v3 default, v2 for a few event skins). */

import { msg } from "@/lib/i18n";

export const PEGMAN_SKINS = [
	{ id: "default", label: msg("Default") },
	{ id: "benson", label: msg("Benson Boone") },
	{ id: "birthday", label: msg("Birthday") },
	{ id: "blackpink", label: msg("BLACKPINK") },
	{ id: "blohsh", label: msg("Blohsh") },
	{ id: "dualipa2", label: msg("Dua Lipa") },
	{ id: "funkytown", label: msg("Funky Town") },
	{ id: "happy", label: msg("Happy") },
	{ id: "lochness", label: msg("Loch Ness") },
	{ id: "mardigras", label: msg("Mardi Gras") },
	{ id: "queen", label: msg("Queen") },
	{ id: "rainbolt", label: msg("Rainbolt") },
	{ id: "santa", label: msg("Santa") },
	{ id: "summer", label: msg("Summer") },
	{ id: "wnba", label: msg("WNBA") },
	{ id: "zelda", label: msg("Zelda") },
] as const;

export type PegmanSkinId = (typeof PEGMAN_SKINS)[number]["id"];
export type PegmanAction = "runway" | "dangling" | "dropping" | "rotating";

const V2_SKINS = new Set<string>(["funkytown", "happy", "mardigras", "zelda"]);

const V3_LAYOUT = {
	runway: { frames: 4, fw: 28, fh: 30 },
	dangling: { frames: 18, fw: 75, fh: 75 },
	dropping: { frames: 5, fw: 75, fh: 75 },
	rotating: { frames: 16, fw: 60, fh: 60 },
} as const;

const V2_LAYOUT = {
	runway: { frames: 4 },
	dangling: { frames: 17 },
	dropping: { frames: 5 },
	rotating: { frames: 16, fw: 49, fh: 52 },
} as const;

const resolved = new Map<string, string>();

export function isPegmanSkin(id: string): id is PegmanSkinId {
	return PEGMAN_SKINS.some((skin) => skin.id === id);
}

export function pegmanSkinId(id: string | undefined): PegmanSkinId {
	return id && isPegmanSkin(id) ? id : "default";
}

export function pegmanSkinLabel(id: string): string {
	return (PEGMAN_SKINS.find((skin) => skin.id === id) ?? PEGMAN_SKINS[0]).label;
}

export function isV2Skin(id: string): boolean {
	return V2_SKINS.has(id);
}

export function spriteSuffix(): "1x" | "2x" {
	const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
	return dpr === 1 ? "1x" : "2x";
}

export function rawSpriteUrl(name: PegmanAction, id: string = "default"): string {
	const suffix = spriteSuffix();
	if (isV2Skin(id)) {
		const action =
			name === "runway"
				? "pegman-runway"
				: name === "dangling"
					? "pegman-dangling"
					: name === "rotating"
						? "pegman"
						: "pegman-drop";
		return `https://maps.gstatic.com/tactile/pegman_v2/${id}/${action}-${suffix}.png`;
	}
	return `https://maps.gstatic.com/tactile/pegman_v3/${id}/${name}-${suffix}.png`;
}

export function defaultSpriteUrl(name: PegmanAction): string {
	return `https://maps.gstatic.com/tactile/pegman_v3/default/${name}-${spriteSuffix()}.png`;
}

export function spriteUrl(name: PegmanAction, id: string = "default"): string {
	const key = `${id}:${name}:${spriteSuffix()}`;
	return resolved.get(key) ?? rawSpriteUrl(name, id);
}

export function isNativeV2Url(url: string): boolean {
	return /\/pegman_v2\//.test(url);
}

function loadImage(url: string): Promise<HTMLImageElement> {
	return fetch(url)
		.then((res) => {
			if (!res.ok) throw new Error("pegman fetch failed");
			return res.blob();
		})
		.then(
			(blob) =>
				new Promise<HTMLImageElement>((resolve, reject) => {
					const obj = URL.createObjectURL(blob);
					const img = new Image();
					img.onload = () => {
						URL.revokeObjectURL(obj);
						resolve(img);
					};
					img.onerror = () => {
						URL.revokeObjectURL(obj);
						reject(new Error("pegman image failed"));
					};
					img.src = obj;
				}),
		)
		.catch(
			() =>
				new Promise<HTMLImageElement>((resolve, reject) => {
					const img = new Image();
					img.onload = () => resolve(img);
					img.onerror = () => reject(new Error("pegman image failed"));
					img.src = url;
				}),
		);
}

function convertV2Sprite(img: HTMLImageElement, action: PegmanAction): string {
	const srcLayout = V2_LAYOUT[action];
	const dstLayout = V3_LAYOUT[action];
	if (!srcLayout || !dstLayout || !img.naturalWidth) return "";
	const canvas = document.createElement("canvas");
	canvas.width = dstLayout.fw;
	canvas.height = dstLayout.fh * dstLayout.frames;
	const ctx = canvas.getContext("2d");
	if (!ctx) return "";
	ctx.imageSmoothingEnabled = true;
	const srcFw = img.naturalWidth;
	const srcFrames = srcLayout.frames;
	const srcFh = img.naturalHeight / srcFrames;
	const srcPixelScale =
		action === "dangling"
			? img.naturalHeight / (36 * srcFrames)
			: img.naturalWidth / (action === "runway" ? 22 : 52);
	let fit = 1 / srcPixelScale;
	fit = Math.min(fit, dstLayout.fw / srcFw, dstLayout.fh / srcFh);
	const dw = srcFw * fit;
	const dh = srcFh * fit;
	const paintFrame = (srcIndex: number, dstIndex: number) => {
		const sy = Math.round(srcIndex * srcFh);
		const sh = Math.max(1, Math.round((srcIndex + 1) * srcFh) - sy);
		const dx = (dstLayout.fw - dw) / 2;
		const dy = dstIndex * dstLayout.fh + (dstLayout.fh - dh) / 2;
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, dstIndex * dstLayout.fh, dstLayout.fw, dstLayout.fh);
		ctx.clip();
		ctx.drawImage(img, 0, sy, srcFw, sh, dx, dy, dw, dh);
		ctx.restore();
	};
	for (let i = 0; i < srcFrames; i++) paintFrame(i, i);
	for (let i = srcFrames; i < dstLayout.frames; i++) paintFrame(srcFrames - 1, i);
	try {
		return canvas.toDataURL("image/png");
	} catch {
		return "";
	}
}

export async function resolveSprite(name: PegmanAction, id: string = "default"): Promise<string> {
	const skin = pegmanSkinId(id);
	const key = `${skin}:${name}:${spriteSuffix()}`;
	const cached = resolved.get(key);
	if (cached) return cached;
	const fallback = defaultSpriteUrl(name);
	if (!isV2Skin(skin)) {
		const url = rawSpriteUrl(name, skin);
		try {
			await loadImage(url);
			resolved.set(key, url);
			return url;
		} catch {
			resolved.set(key, fallback);
			return fallback;
		}
	}
	try {
		const raw = rawSpriteUrl(name, skin);
		const img = await loadImage(raw);
		const converted = name === "rotating" ? "" : convertV2Sprite(img, name);
		const url = converted || raw;
		resolved.set(key, url);
		return url;
	} catch {
		resolved.set(key, fallback);
		return fallback;
	}
}

export function rotateMetrics(url: string): { frames: number; v2: boolean } {
	return isNativeV2Url(url)
		? { frames: V2_LAYOUT.rotating.frames, v2: true }
		: { frames: V3_LAYOUT.rotating.frames, v2: false };
}
