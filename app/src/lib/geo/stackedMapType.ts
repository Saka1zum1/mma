import { google } from "@/lib/sv/opensv";

function waitForTileLoad(el: Element): Promise<void> {
	return new Promise((resolve) => {
		google.maps.event.addListenerOnce(el, "load", resolve);
	});
}

/** Work run a few at a time, one batch a frame, oldest first. Work already waiting is not
 *  added twice. */
class Paced {
	private waiting = new Set<() => void>();
	private frame = 0;
	private perFrame: number;

	constructor(perFrame: number) {
		this.perFrame = perFrame;
	}

	add(work: () => void) {
		this.waiting.add(work);
		this.frame ||= requestAnimationFrame(this.run);
	}

	delete(work: () => void) {
		this.waiting.delete(work);
	}

	private run = () => {
		this.frame = 0;
		for (const work of [...this.waiting].slice(0, this.perFrame)) {
			this.waiting.delete(work);
			work();
		}
		if (this.waiting.size > 0) this.frame = requestAnimationFrame(this.run);
	};
}

/** A view whose tiles are all cached lands them in one frame, and signalling every stacked
 *  tile there stalls it. Keep the fork's ImageMapType stack so Petal/Yandex layers stay. */
const tileLoads = new Paced(4);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- runtime-created class
let StackedMapType: any = null;

// Defined lazily: the class extends google.maps.ImageMapType, which only exists
// after opensv has loaded.
function initStackedMapType() {
	if (StackedMapType) return;
	StackedMapType = class extends google.maps.ImageMapType {
		layers: google.maps.ImageMapType[];
		private pending = new WeakMap<HTMLElement, () => void>();
		constructor(layers: google.maps.ImageMapType[], opts: google.maps.ImageMapTypeOptions) {
			super({ ...opts, getTileUrl: () => null });
			this.layers = layers;
		}
		getTile(coord: google.maps.Point | null, zoom: number, doc: Document | null) {
			if (!coord || !doc) return null;
			const tiles = this.layers.map((l) => l.getTile(coord, zoom, doc)!);
			const div = doc.createElement("div");
			div.append(...tiles.filter(Boolean));
			const signal = () => {
				google.maps.event.trigger(div, "load");
			};
			this.pending.set(div, signal);
			Promise.all(tiles.filter((t): t is Element => t != null).map(waitForTileLoad)).then(() => {
				if (this.pending.get(div) !== signal) return;
				tileLoads.add(signal);
			});
			return div;
		}
		releaseTile(el: HTMLElement) {
			const signal = this.pending.get(el);
			if (signal) {
				tileLoads.delete(signal);
				this.pending.delete(el);
			}
			let i = 0;
			for (let j = 0; j < el.children.length; j++) {
				const child = el.children[j];
				if (child instanceof HTMLElement) {
					this.layers[i]?.releaseTile(child);
					i++;
				}
			}
		}
	};
}

export function createCompositeMapType(
	layers: google.maps.ImageMapType[],
): google.maps.ImageMapType {
	initStackedMapType();
	return new StackedMapType(layers, {
		tileSize: new google.maps.Size(256, 256),
		minZoom: 0,
		maxZoom: 20,
	});
}
