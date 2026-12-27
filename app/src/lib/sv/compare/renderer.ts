import { COMPARE_TILE, compareGrid, compareZoomMax, fetchCompareTileBitmap } from "./tiles";
import type { CompareMode, ComparePanoInfo, ComparePose } from "./types";

const MAX_TILES = 96;
const MAX_FETCH = 8;
const UPLOADS_PER_FRAME = 3;

type TileState = "idle" | "queued" | "loading" | "bitmap" | "ready" | "error" | "dead";

interface Tile {
	entry: Entry;
	zoom: number;
	x: number;
	y: number;
	key: number;
	state: TileState;
	tex: WebGLTexture | null;
	bitmap: ImageBitmap | null;
	want: number;
	used: number;
	pri: number;
	retryAt: number;
	pinned: boolean;
}

interface Entry {
	info: ComparePanoInfo;
	zmax: number;
	tiles: Map<number, Tile>;
	base: Tile[];
	status: "loading" | "ready" | "error";
	dead: boolean;
}

interface Mesh {
	vbo: WebGLBuffer;
	ibo: WebGLBuffer;
	count: number;
}

export class CompareRenderer {
	readonly canvas: HTMLCanvasElement;
	private gl: WebGLRenderingContext | null = null;
	private program: WebGLProgram | null = null;
	private meshes: { fine: Mesh; coarse: Mesh } | null = null;
	private uniforms: {
		rect: WebGLUniformLocation | null;
		rot: WebGLUniformLocation | null;
		tan: WebGLUniformLocation | null;
		fill: WebGLUniformLocation | null;
		h0: WebGLUniformLocation | null;
	} | null = null;
	private entries = new Map<string, Entry>();
	private queue: Tile[] = [];
	private uploads: Tile[] = [];
	private inflight = 0;
	private drawNo = 0;
	private dirty = true;
	private pose: ComparePose | null = null;
	private mode: CompareMode = "overlap";
	private ratio = 0.5;
	private left: ComparePanoInfo | null = null;
	private right: ComparePanoInfo | null = null;
	private liveId: string | null = null;
	private holdId = "";
	private observer: ResizeObserver | null = null;
	private disposed = false;

	constructor(host: HTMLElement) {
		this.canvas = document.createElement("canvas");
		this.canvas.className = "sv-compare__canvas";
		this.canvas.setAttribute("aria-hidden", "true");
		host.appendChild(this.canvas);
		this.gl = this.initGL(this.canvas);
		this.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
		if (typeof ResizeObserver === "function") {
			this.observer = new ResizeObserver(() => this.sizeCanvas());
			this.observer.observe(this.canvas);
		}
		this.sizeCanvas();
	}

	get ok(): boolean {
		return !!this.gl && !this.disposed;
	}

	setScene(opts: {
		left: ComparePanoInfo | null;
		right: ComparePanoInfo | null;
		liveId: string | null;
		mode: CompareMode;
		ratio: number;
	}): void {
		this.left = opts.left;
		this.right = opts.right;
		this.liveId = opts.liveId;
		this.mode = opts.mode;
		this.ratio = opts.ratio;
		if (opts.left) this.load(opts.left);
		if (opts.right) this.load(opts.right);
		this.prune();
		this.dirty = true;
		this.updateClip();
	}

	setPose(pose: ComparePose): void {
		this.pose = pose;
		this.dirty = true;
	}

	statusOf(panoId: string | null | undefined): Entry["status"] | null {
		if (!panoId) return null;
		return this.entries.get(panoId)?.status ?? null;
	}

	tick(): void {
		if (this.disposed || !this.gl) return;
		this.entries.forEach((entry) => this.refresh(entry));
		if (this.upload()) this.dirty = true;
		this.pump();
		if (this.dirty && this.pose) {
			this.dirty = false;
			this.draw();
			this.updateClip();
		}
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.observer?.disconnect();
		this.observer = null;
		this.entries.forEach((entry) => this.disposeEntry(entry));
		this.entries.clear();
		this.queue = [];
		this.uploads = [];
		const gl = this.gl;
		if (gl && !gl.isContextLost()) {
			gl.getExtension("WEBGL_lose_context")?.loseContext();
		}
		this.canvas.remove();
		this.gl = null;
	}

	private initGL(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
		const gl = canvas.getContext("webgl", {
			alpha: true,
			premultipliedAlpha: true,
			antialias: false,
			depth: false,
			stencil: false,
			powerPreference: "high-performance",
		});
		if (!gl) return null;
		const vs = [
			"attribute vec2 g;",
			"uniform vec4 uRect;",
			"uniform vec4 uRot;",
			"uniform vec2 uTan;",
			"uniform vec2 uFill;",
			"uniform float uH0;",
			"varying vec2 vUv;",
			"void main(){",
			"float u=mix(uRect.x,uRect.y,g.x);",
			"float t=mix(uRect.z,uRect.w,g.y);",
			"float az=(u-0.5)*6.2831853+uH0;",
			"float lat=(t-0.5)*3.14159265;",
			"float cl=cos(lat);",
			"vec3 w=vec3(cl*sin(az),sin(lat),cl*cos(az));",
			"float x=w.x*uRot.x-w.z*uRot.y;",
			"float dz2=w.x*uRot.y+w.z*uRot.x;",
			"float y=w.y*uRot.z+dz2*uRot.w;",
			"float z=-w.y*uRot.w+dz2*uRot.z;",
			"gl_Position=vec4(x/uTan.x,y/uTan.y,z-0.02,z);",
			"vUv=vec2(g.x*uFill.x,(1.0-g.y)*uFill.y);",
			"}",
		].join("");
		const fs = [
			"precision mediump float;",
			"uniform sampler2D uTex;",
			"varying vec2 vUv;",
			"void main(){gl_FragColor=vec4(texture2D(uTex,vUv).rgb,1.0);}",
		].join("");
		const compile = (type: number, source: string) => {
			const shader = gl.createShader(type);
			if (!shader) return null;
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
		};
		const vertex = compile(gl.VERTEX_SHADER, vs);
		const fragment = compile(gl.FRAGMENT_SHADER, fs);
		if (!vertex || !fragment) return null;
		const program = gl.createProgram();
		if (!program) return null;
		gl.attachShader(program, vertex);
		gl.attachShader(program, fragment);
		gl.bindAttribLocation(program, 0, "g");
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
		gl.useProgram(program);
		gl.enableVertexAttribArray(0);
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.CULL_FACE);
		gl.disable(gl.BLEND);
		gl.uniform1i(gl.getUniformLocation(program, "uTex"), 0);
		this.program = program;
		this.meshes = { fine: this.mesh(gl, 12), coarse: this.mesh(gl, 32) };
		this.uniforms = {
			rect: gl.getUniformLocation(program, "uRect"),
			rot: gl.getUniformLocation(program, "uRot"),
			tan: gl.getUniformLocation(program, "uTan"),
			fill: gl.getUniformLocation(program, "uFill"),
			h0: gl.getUniformLocation(program, "uH0"),
		};
		return gl;
	}

	private mesh(gl: WebGLRenderingContext, n: number): Mesh {
		const verts = new Float32Array((n + 1) * (n + 1) * 2);
		let k = 0;
		for (let j = 0; j <= n; j++) {
			for (let i = 0; i <= n; i++) {
				verts[k++] = i / n;
				verts[k++] = j / n;
			}
		}
		const idx = new Uint16Array(n * n * 6);
		k = 0;
		for (let j = 0; j < n; j++) {
			for (let i = 0; i < n; i++) {
				const a = j * (n + 1) + i;
				const b = a + 1;
				const c = a + n + 1;
				const d = c + 1;
				idx[k++] = a;
				idx[k++] = b;
				idx[k++] = c;
				idx[k++] = b;
				idx[k++] = d;
				idx[k++] = c;
			}
		}
		const vbo = gl.createBuffer()!;
		gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
		gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
		const ibo = gl.createBuffer()!;
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
		return { vbo, ibo, count: idx.length };
	}

	private sizeCanvas(): void {
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
		const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
		if (this.canvas.width !== w || this.canvas.height !== h) {
			this.canvas.width = w;
			this.canvas.height = h;
			this.dirty = true;
		}
	}

	private load(info: ComparePanoInfo): Entry {
		const current = this.entries.get(info.panoId);
		if (current && !current.dead) {
			current.info = info;
			return current;
		}
		const entry: Entry = {
			info,
			zmax: compareZoomMax(info.world),
			tiles: new Map(),
			base: [],
			status: "loading",
			dead: false,
		};
		this.entries.set(info.panoId, entry);
		const lowZoom = entry.zmax >= 1 ? 1 : 0;
		const low = compareGrid(info.world, entry.zmax, lowZoom);
		for (let y = 0; y < low.rows; y++) {
			for (let x = 0; x < low.cols; x++) {
				const tile = this.tile(entry, low.zoom, x, y);
				entry.base.push(tile);
				this.want(tile, -1);
			}
		}
		if (entry.zmax >= 2) {
			const mid = compareGrid(info.world, entry.zmax, 2);
			for (let y = 0; y < mid.rows; y++) {
				for (let x = 0; x < mid.cols; x++) this.want(this.tile(entry, 2, x, y), -0.5);
			}
		}
		this.dirty = true;
		return entry;
	}

	private tile(entry: Entry, zoom: number, x: number, y: number): Tile {
		const key = (zoom << 16) | (y << 8) | x;
		let tile = entry.tiles.get(key);
		if (!tile) {
			tile = {
				entry,
				zoom,
				x,
				y,
				key,
				state: "idle",
				tex: null,
				bitmap: null,
				want: 0,
				used: 0,
				pri: 0,
				retryAt: 0,
				pinned: zoom <= 2,
			};
			entry.tiles.set(key, tile);
		}
		return tile;
	}

	private want(tile: Tile, pri: number): void {
		tile.want = this.drawNo;
		if (tile.state === "error" && performance.now() > tile.retryAt) tile.state = "idle";
		if (tile.state === "queued") {
			if (pri < tile.pri) tile.pri = pri;
			return;
		}
		if (tile.state !== "idle") return;
		tile.state = "queued";
		tile.pri = pri;
		this.queue.push(tile);
	}

	private pump(): void {
		if (!this.queue.length) return;
		this.queue = this.queue.filter((tile) => {
			if (tile.state !== "queued") return false;
			if (!tile.pinned && tile.want < this.drawNo - 3) {
				tile.state = "idle";
				return false;
			}
			return true;
		});
		if (!this.queue.length || this.inflight >= MAX_FETCH) return;
		this.queue.sort((a, b) => a.pri - b.pri);
		while (this.inflight < MAX_FETCH && this.queue.length) {
			void this.fetchTile(this.queue.shift()!);
		}
	}

	private async fetchTile(tile: Tile): Promise<void> {
		tile.state = "loading";
		this.inflight++;
		try {
			const bitmap = await fetchCompareTileBitmap(
				tile.entry.info.provider,
				tile.entry.info.panoId,
				tile.zoom,
				tile.x,
				tile.y,
			);
			if (this.disposed || tile.entry.dead || tile.state !== "loading") {
				bitmap?.close();
				if (tile.state === "loading") tile.state = "idle";
				return;
			}
			if (!bitmap) throw new Error("tile");
			tile.bitmap = bitmap;
			tile.state = "bitmap";
			this.uploads.push(tile);
		} catch {
			if (tile.state === "loading") {
				tile.state = "error";
				tile.retryAt = performance.now() + 5000;
			}
		} finally {
			this.inflight--;
			this.dirty = true;
		}
	}

	private upload(): boolean {
		const gl = this.gl;
		if (!gl || !this.uploads.length) return false;
		const isPot = (n: number) => n > 0 && (n & (n - 1)) === 0;
		let count = 0;
		let changed = false;
		while (this.uploads.length && count < UPLOADS_PER_FRAME) {
			const tile = this.uploads.shift()!;
			const bitmap = tile.bitmap;
			tile.bitmap = null;
			if (!bitmap) continue;
			if (tile.entry.dead || tile.state !== "bitmap") {
				bitmap.close();
				continue;
			}
			const tex = gl.createTexture();
			if (!tex) {
				bitmap.close();
				continue;
			}
			gl.bindTexture(gl.TEXTURE_2D, tex);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bitmap);
			const mips = isPot(bitmap.width) && isPot(bitmap.height);
			if (mips) gl.generateMipmap(gl.TEXTURE_2D);
			gl.texParameteri(
				gl.TEXTURE_2D,
				gl.TEXTURE_MIN_FILTER,
				mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
			);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			bitmap.close();
			tile.tex = tex;
			tile.state = "ready";
			tile.used = this.drawNo;
			count++;
			changed = true;
			this.evict(tile.entry);
		}
		return changed;
	}

	private evict(entry: Entry): void {
		const gl = this.gl;
		if (!gl) return;
		const resident: Tile[] = [];
		entry.tiles.forEach((tile) => {
			if (tile.tex) resident.push(tile);
		});
		let extra = resident.length - MAX_TILES;
		if (extra <= 0) return;
		resident
			.filter((tile) => !tile.pinned && tile.used < this.drawNo - 1)
			.sort((a, b) => a.used - b.used)
			.some((tile) => {
				if (tile.tex) gl.deleteTexture(tile.tex);
				tile.tex = null;
				tile.state = "idle";
				extra--;
				return extra <= 0;
			});
	}

	private refresh(entry: Entry): void {
		if (entry.status === "ready") return;
		let ready = 0;
		let failed = false;
		for (const tile of entry.base) {
			if (tile.state === "ready") {
				ready++;
				continue;
			}
			if (tile.state === "error") failed = true;
			this.want(tile, -1);
		}
		const status = ready === entry.base.length ? "ready" : failed ? "error" : "loading";
		if (status !== entry.status) {
			entry.status = status;
			this.dirty = true;
		}
	}

	private prune(): void {
		const keep = new Set([this.left?.panoId, this.right?.panoId, this.holdId].filter(Boolean));
		this.entries.forEach((entry, id) => {
			if (keep.has(id)) return;
			this.disposeEntry(entry);
			this.entries.delete(id);
		});
	}

	private disposeEntry(entry: Entry): void {
		entry.dead = true;
		const gl = this.gl;
		entry.tiles.forEach((tile) => {
			if (tile.tex && gl && !gl.isContextLost()) gl.deleteTexture(tile.tex);
			tile.tex = null;
			tile.bitmap?.close();
			tile.bitmap = null;
			tile.state = "dead";
		});
		entry.tiles.clear();
	}

	private viewTiles(
		entry: Entry,
		zoom: number,
		cam: ComparePose,
		tanH: number,
		tanV: number,
	): Map<number, { x: number; y: number; r: number }> {
		const grid = compareGrid(entry.info.world, entry.zmax, zoom);
		const cy = Math.cos(cam.yaw);
		const sy = Math.sin(cam.yaw);
		const cp = Math.cos(cam.pitchRad);
		const sp = Math.sin(cam.pitchRad);
		const h0 = (entry.info.heading || 0) * (Math.PI / 180);
		const found = new Map<number, { x: number; y: number; r: number }>();
		const steps = 20;
		const reach = 1.25;
		for (let j = 0; j <= steps; j++) {
			const ny = (j / steps) * 2 - 1;
			const y = ny * reach * tanV;
			const dy2 = y * cp - sp;
			const dz2 = y * sp + cp;
			for (let i = 0; i <= steps; i++) {
				const nx = (i / steps) * 2 - 1;
				const x = nx * reach * tanH;
				const dx3 = x * cy + dz2 * sy;
				const dz3 = -x * sy + dz2 * cy;
				const az = Math.atan2(dx3, dz3);
				const lat = Math.atan2(dy2, Math.hypot(dx3, dz3));
				let u = (az - h0) / (Math.PI * 2) + 0.5;
				u -= Math.floor(u);
				const t = 0.5 + lat / Math.PI;
				const col = Math.min(
					grid.cols - 1,
					Math.max(0, Math.floor((u * grid.width) / COMPARE_TILE)),
				);
				const row = Math.min(
					grid.rows - 1,
					Math.max(0, Math.floor(((1 - t) * grid.height) / COMPARE_TILE)),
				);
				const key = row * 64 + col;
				const r = nx * nx + ny * ny;
				const prev = found.get(key);
				if (!prev) found.set(key, { x: col, y: row, r });
				else if (r < prev.r) prev.r = r;
			}
		}
		return found;
	}

	private drawPano(
		entry: Entry,
		cam: ComparePose,
		tanH: number,
		tanV: number,
		viewH: number,
	): void {
		const gl = this.gl;
		const uniforms = this.uniforms;
		const meshes = this.meshes;
		if (!gl || !uniforms || !meshes || entry.dead || entry.status !== "ready") return;
		const needTexels = (viewH / 2 / tanV) * Math.PI * 2;
		let zoom = entry.zmax;
		for (let k = 0; k <= entry.zmax; k++) {
			if (entry.info.world.width * 2 ** (k - entry.zmax) >= needTexels) {
				zoom = k;
				break;
			}
		}
		const visible = this.viewTiles(entry, zoom, cam, tanH, tanV);
		const drawSet = new Map<number, Tile>();
		visible.forEach((v) => {
			for (let z = zoom; z >= 0; z--) {
				const shift = zoom - z;
				const tile = this.tile(entry, z, v.x >> shift, v.y >> shift);
				if (tile.state === "ready") {
					tile.used = this.drawNo;
					drawSet.set(tile.key, tile);
					break;
				}
				if (shift <= 1) this.want(tile, v.r + shift * 0.3);
			}
		});
		if (!drawSet.size) return;
		const list = [...drawSet.values()].sort((a, b) => a.zoom - b.zoom);
		gl.uniform2f(uniforms.tan, tanH, tanV);
		gl.uniform1f(uniforms.h0, (entry.info.heading || 0) * (Math.PI / 180));
		let mesh: Mesh | null = null;
		for (const tile of list) {
			const grid = compareGrid(entry.info.world, entry.zmax, tile.zoom);
			const want = tile.zoom >= 4 ? meshes.fine : meshes.coarse;
			if (want !== mesh) {
				mesh = want;
				gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
				gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
			}
			const u0 = (tile.x * COMPARE_TILE) / grid.width;
			const u1 = Math.min(1, ((tile.x + 1) * COMPARE_TILE) / grid.width);
			const t1 = 1 - (tile.y * COMPARE_TILE) / grid.height;
			const t0 = 1 - Math.min(1, ((tile.y + 1) * COMPARE_TILE) / grid.height);
			gl.uniform4f(uniforms.rect, u0, u1, t0, t1);
			gl.uniform2f(
				uniforms.fill,
				((u1 - u0) * grid.width) / COMPARE_TILE,
				((t1 - t0) * grid.height) / COMPARE_TILE,
			);
			gl.bindTexture(gl.TEXTURE_2D, tile.tex);
			gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
		}
	}

	private draw(): void {
		const gl = this.gl;
		const cam = this.pose;
		const uniforms = this.uniforms;
		if (!gl || !cam || !uniforms || gl.isContextLost()) return;
		this.drawNo++;
		const w = this.canvas.width;
		const h = this.canvas.height;
		gl.useProgram(this.program);
		gl.disable(gl.SCISSOR_TEST);
		gl.viewport(0, 0, w, h);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.uniform4f(
			uniforms.rot,
			Math.cos(cam.yaw),
			Math.sin(cam.yaw),
			Math.cos(cam.pitchRad),
			Math.sin(cam.pitchRad),
		);
		const tanV = Math.tan(cam.fov / 2);
		const tanH = tanV * (w / h);
		const paint = (entry: Entry | undefined, x: number, sw: number) => {
			if (!entry || entry.dead || entry.status !== "ready" || sw <= 0) return;
			gl.enable(gl.SCISSOR_TEST);
			gl.scissor(x, 0, sw, h);
			gl.viewport(0, 0, w, h);
			this.drawPano(entry, cam, tanH, tanV, h);
		};
		for (const side of ["left", "right"] as const) {
			const info = side === "left" ? this.left : this.right;
			const leftW = Math.round(w * (this.mode === "split" ? 0.5 : this.ratio));
			const x = side === "left" ? 0 : leftW;
			const sw = side === "left" ? leftW : w - leftW;
			if (info && this.liveId && info.panoId === this.liveId) continue;
			let entry = info ? this.entries.get(info.panoId) : undefined;
			if (entry && entry.status === "ready" && !entry.dead) {
				if (!this.liveId || info?.panoId !== this.liveId) this.holdId = info?.panoId ?? "";
			} else if (this.holdId) {
				entry = this.entries.get(this.holdId);
			} else {
				entry = undefined;
			}
			paint(entry, x, sw);
		}
		gl.disable(gl.SCISSOR_TEST);
		gl.viewport(0, 0, w, h);
	}

	private updateClip(): void {
		const both = !!(this.left && this.right);
		if (!both) {
			this.canvas.style.clipPath = "";
			return;
		}
		const liveOnLeft = !!(this.left && this.liveId && this.left.panoId === this.liveId);
		if (this.mode === "split") {
			this.canvas.style.clipPath = liveOnLeft ? "inset(0 0 0 50%)" : "inset(0 50% 0 0)";
			return;
		}
		const pct = Math.max(0, Math.min(100, this.ratio * 100));
		this.canvas.style.clipPath = liveOnLeft ? `inset(0 0 0 ${pct}%)` : `inset(0 ${100 - pct}% 0 0)`;
	}
}
