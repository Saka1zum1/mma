import { useEffect, useRef } from "react";
import type { MapHost } from "@/lib/map/host";
import { createLocationAtLatLng } from "@/lib/map/mapClick";
import { clientPointToLatLng, peekCoverageAtLatLng } from "@/lib/map/pegman/coverage";
import {
	DRAG_THRESHOLD_PX,
	DROP_FALL_PX,
	HOVER_DELAY_MS,
	HOVER_STICKY_PX,
	RETURN_DURATION_MS,
	applySwingMove,
	createSwingState,
	dropDurationMs,
	dropEase,
	edgePanDelta,
	flyerOffset,
	flyerSize,
	haloDropPoint,
	swingStepMs,
	swingStillMoving,
	tickSwing,
	type SwingState,
} from "@/lib/map/pegman/physics";
import {
	isNativeV2Url,
	resolveSprite,
	spriteUrl,
	type PegmanAction,
} from "@/lib/map/pegman/sprites";
import { Tooltip } from "@/components/primitives/Tooltip";
import { useSetting } from "@/store/settings";
import { t } from "@/lib/i18n";

interface DragState {
	id: number;
	startX: number;
	startY: number;
	lastX: number;
	lastY: number;
	moved: boolean;
}

interface PegmanSession {
	drag: DragState | null;
	flyer: HTMLDivElement | null;
	hover: HTMLDivElement | null;
	swing: SwingState;
	swingTimer: number;
	swingUpdate: (() => void) | null;
	dropTimer: number;
	dropTicker: number;
	hoverTimer: number;
	hoverToken: number;
	hoverPoint: { x: number; y: number; fromDrag: boolean } | null;
	token: number;
	coverageBeforeDrag: boolean | null;
	v2: boolean;
	skin: string;
	host: MapHost;
	coverageVisible: boolean;
	measuring: boolean;
	showPreviews: boolean;
	onToggleCoverage: () => void;
	onShowCoverage: () => void;
	onRestoreCoverage: (visible: boolean) => void;
	syncRunway: (() => void) | null;
	applySkin: (() => Promise<void>) | null;
}

export function PegmanControl({
	host,
	coverageVisible,
	onToggleCoverage,
	onShowCoverage,
	onRestoreCoverage,
	measuring,
	showPreviews,
}: {
	host: MapHost;
	coverageVisible: boolean;
	onToggleCoverage: () => void;
	onShowCoverage: () => void;
	onRestoreCoverage: (visible: boolean) => void;
	measuring: boolean;
	showPreviews: boolean;
}) {
	const enabled = useSetting("showPegman");
	const skin = useSetting("pegmanStyle");
	const wrapRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const runwayRef = useRef<HTMLDivElement>(null);
	const session = useRef<PegmanSession>({
		drag: null,
		flyer: null,
		hover: null,
		swing: createSwingState(),
		swingTimer: 0,
		swingUpdate: null,
		dropTimer: 0,
		dropTicker: 0,
		hoverTimer: 0,
		hoverToken: 0,
		hoverPoint: null,
		token: 0,
		coverageBeforeDrag: null,
		v2: false,
		skin,
		host,
		coverageVisible,
		measuring,
		showPreviews,
		onToggleCoverage,
		onShowCoverage,
		onRestoreCoverage,
		syncRunway: null,
		applySkin: null,
	});
	session.current.host = host;
	session.current.coverageVisible = coverageVisible;
	session.current.measuring = measuring;
	session.current.showPreviews = showPreviews;
	session.current.onToggleCoverage = onToggleCoverage;
	session.current.onShowCoverage = onShowCoverage;
	session.current.onRestoreCoverage = onRestoreCoverage;
	session.current.skin = skin;

	useEffect(() => {
		if (!enabled) return;
		const wrap = wrapRef.current;
		const button = buttonRef.current;
		const runway = runwayRef.current;
		if (!wrap || !button || !runway) return;

		const s = session.current;
		let cancelled = false;

		const paintRunway = (url: string) => {
			wrap.classList.toggle("is-v2", isNativeV2Url(url));
			runway.style.backgroundImage = `url("${url}")`;
		};

		const syncRunway = () => {
			wrap.classList.toggle("is-coverage", s.coverageVisible);
			button.setAttribute("aria-pressed", s.coverageVisible ? "true" : "false");
			button.setAttribute(
				"aria-label",
				s.coverageVisible ? t("Hide Street View coverage") : t("Show Street View coverage"),
			);
			paintRunway(spriteUrl("runway", s.skin));
		};

		const applySkin = async () => {
			const runwayUrl = await resolveSprite("runway", s.skin);
			if (cancelled) return;
			paintRunway(runwayUrl);
			void resolveSprite("dangling", s.skin);
			void resolveSprite("dropping", s.skin);
			void resolveSprite("rotating", s.skin);
		};

		const flyerSprite = () => s.flyer?.querySelector<HTMLElement>(".pegman-fly-sprite") ?? null;

		const ensureFlyer = () => {
			if (s.flyer?.isConnected) return s.flyer;
			const flyer = document.createElement("div");
			flyer.className = "pegman-fly";
			flyer.setAttribute("aria-hidden", "true");
			const sprite = document.createElement("div");
			sprite.className = "pegman-fly-sprite";
			const halo = document.createElement("div");
			halo.className = "pegman-fly-halo";
			const fuzz = document.createElement("div");
			fuzz.className = "pegman-fly-fuzz";
			const ring = document.createElement("div");
			ring.className = "pegman-fly-ring";
			halo.append(fuzz, ring);
			flyer.append(sprite, halo);
			document.body.appendChild(flyer);
			s.flyer = flyer;
			return flyer;
		};

		const paintFlyerSprite = (action: PegmanAction, url: string, v2: boolean) => {
			const sprite = flyerSprite();
			if (!sprite) return;
			sprite.style.animation = "none";
			sprite.style.backgroundImage = `url("${url}")`;
			if (action === "dropping") {
				sprite.style.backgroundSize = v2 ? "52px 180px" : "75px 375px";
				sprite.style.backgroundPosition = v2 ? "0 0" : "0 -6px";
				return;
			}
			sprite.style.backgroundSize = v2 ? "52px 612px" : "75px 1350px";
			sprite.style.backgroundPosition = v2 ? "0 -288px" : "0 -603px";
		};

		const moveFlyer = (clientX: number, clientY: number) => {
			if (!s.flyer) return;
			const off = flyerOffset(s.flyer.classList.contains("is-v2"));
			s.flyer.style.left = `${Math.round(clientX - off.x)}px`;
			s.flyer.style.top = `${Math.round(clientY - off.y)}px`;
		};

		const placeFlyerAtCenter = (clientX: number, clientY: number) => {
			if (!s.flyer) return;
			const size = flyerSize(s.flyer.classList.contains("is-v2"));
			s.flyer.style.left = `${Math.round(clientX - size.w / 2)}px`;
			s.flyer.style.top = `${Math.round(clientY - size.h / 2)}px`;
		};

		const paintSwing = (frame: number) => {
			if (!s.flyer || s.flyer.classList.contains("is-dropping")) return;
			const sprite = flyerSprite();
			if (!sprite) return;
			const v2 = s.flyer.classList.contains("is-v2");
			sprite.style.backgroundPosition = v2 ? `0 ${-36 * frame}px` : `0 ${-75 * frame - 3}px`;
		};

		const stopSwing = () => {
			if (s.swingTimer) {
				clearTimeout(s.swingTimer);
				s.swingTimer = 0;
			}
		};

		const startSwing = () => {
			stopSwing();
			s.swing = createSwingState();
			paintSwing(s.swing.frame);
			const step = swingStepMs();
			const update = () => {
				paintSwing(s.swing.frame);
				const moving = swingStillMoving(s.swing);
				if (moving && !s.swingTimer) s.swingTimer = window.setTimeout(tick, step);
				else if (!moving && s.swingTimer) {
					clearTimeout(s.swingTimer);
					s.swingTimer = 0;
				}
			};
			const tick = () => {
				s.swingTimer = 0;
				if (!s.drag?.moved) return;
				tickSwing(s.swing, step);
				update();
			};
			s.swingUpdate = update;
		};

		const swingMove = (dx: number, clientX: number) => {
			if (!s.drag) return;
			const rect = s.host.container.getBoundingClientRect();
			applySwingMove(s.swing, dx, clientX, s.drag.startX, rect);
			s.swingUpdate?.();
		};

		const panMapAtEdge = (clientX: number, clientY: number) => {
			const rect = s.host.container.getBoundingClientRect();
			const { dx, dy } = edgePanDelta(clientX, clientY, rect);
			if (dx || dy) s.host.panBy(dx, dy);
		};

		const ensureHover = () => {
			if (s.hover?.isConnected) return s.hover;
			const node = document.createElement("div");
			node.className = "pegman-hover";
			node.setAttribute("aria-hidden", "true");
			const caret = document.createElement("div");
			caret.className = "pegman-hover-caret";
			const thumb = document.createElement("div");
			thumb.className = "pegman-hover-thumb";
			const loading = document.createElement("div");
			loading.className = "pegman-hover-loading";
			loading.textContent = t("Loading...");
			thumb.appendChild(loading);
			node.append(caret, thumb);
			document.body.appendChild(node);
			s.hover = node;
			return node;
		};

		const hoverAnchor = (clientX: number, clientY: number) => {
			const flyer = s.flyer;
			const halo = flyer?.querySelector(".pegman-fly-halo");
			const ring = flyer?.querySelector(".pegman-fly-ring");
			if (
				ring instanceof HTMLElement &&
				ring.isConnected &&
				halo &&
				getComputedStyle(halo).display !== "none"
			) {
				const rect = ring.getBoundingClientRect();
				if (rect.width > 0 && rect.height > 0) {
					return { x: rect.left + rect.width / 2, y: rect.bottom };
				}
			}
			return { x: clientX, y: clientY };
		};

		const placeHover = (clientX: number, clientY: number) => {
			const node = ensureHover();
			const anchor = hoverAnchor(clientX, clientY);
			const width = 100;
			const height = 92;
			let left = Math.round(anchor.x - width / 2);
			let top = Math.round(anchor.y + 2);
			left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
			if (top + height > window.innerHeight - 8) top = Math.round(anchor.y - height - 4);
			node.style.left = `${left}px`;
			node.style.top = `${top}px`;
		};

		const hideHover = (resetTimer: boolean) => {
			if (resetTimer && s.hoverTimer) {
				clearTimeout(s.hoverTimer);
				s.hoverTimer = 0;
			}
			s.hoverToken += 1;
			s.hoverPoint = null;
			s.hover?.classList.remove("is-visible", "is-loading");
		};

		const currentHaloDrop = (clientX: number, clientY: number) => {
			const fuzz = s.flyer?.querySelector(".pegman-fly-fuzz");
			const rect = fuzz instanceof HTMLElement ? fuzz.getBoundingClientRect() : null;
			return haloDropPoint(clientX, clientY, s.v2, rect);
		};

		const showHover = async () => {
			const point = s.hoverPoint;
			if (!point || !s.coverageVisible || !s.showPreviews) return;
			const seq = ++s.hoverToken;
			const dropPoint = point.fromDrag ? currentHaloDrop(point.x, point.y) : point;
			const ll = clientPointToLatLng(s.host, dropPoint.x, dropPoint.y);
			let hit = null;
			try {
				if (ll) hit = await peekCoverageAtLatLng(ll.lat, ll.lng, s.host.getZoom());
			} catch {
				hit = null;
			}
			if (seq !== s.hoverToken || !s.hoverPoint) return;
			if (!hit) {
				hideHover(false);
				return;
			}
			const node = ensureHover();
			const thumb = node.querySelector<HTMLElement>(".pegman-hover-thumb");
			node.classList.add("is-visible");
			placeHover(point.x, point.y);
			if (!thumb) return;
			if (!hit.thumbnailUrl) {
				thumb.style.backgroundImage = "";
				node.classList.remove("is-loading");
				return;
			}
			node.classList.add("is-loading");
			thumb.style.backgroundImage = `url("${hit.thumbnailUrl}")`;
			const img = new Image();
			img.onload = () => {
				if (seq === s.hoverToken) node.classList.remove("is-loading");
			};
			img.onerror = () => {
				if (seq === s.hoverToken) hideHover(false);
			};
			img.src = hit.thumbnailUrl;
		};

		const scheduleHover = (clientX: number, clientY: number, fromDrag: boolean) => {
			if (!s.coverageVisible || !s.showPreviews) {
				hideHover(true);
				return;
			}
			const prev = s.hoverPoint;
			if (
				prev &&
				Math.hypot(clientX - prev.x, clientY - prev.y) < HOVER_STICKY_PX &&
				s.hover?.classList.contains("is-visible")
			) {
				placeHover(clientX, clientY);
				return;
			}
			s.hoverPoint = { x: clientX, y: clientY, fromDrag };
			s.hoverToken += 1;
			s.hover?.classList.remove("is-visible");
			if (s.hoverTimer) clearTimeout(s.hoverTimer);
			s.hoverTimer = window.setTimeout(() => {
				s.hoverTimer = 0;
				void showHover();
			}, HOVER_DELAY_MS);
		};

		const stopDrop = () => {
			if (s.dropTimer) {
				clearTimeout(s.dropTimer);
				s.dropTimer = 0;
			}
			if (s.dropTicker) {
				clearInterval(s.dropTicker);
				s.dropTicker = 0;
			}
			if (s.flyer) {
				s.flyer.remove();
				s.flyer = null;
			}
		};

		const playDrop = (clientX: number, clientY: number) => {
			stopDrop();
			const flyer = ensureFlyer();
			const sprite = flyerSprite();
			const duration = dropDurationMs();
			const v2 = isNativeV2Url(spriteUrl("dropping", s.skin));
			s.v2 = v2;
			flyer.classList.remove("is-dropping", "is-returning");
			flyer.classList.toggle("is-v2", v2);
			flyer.style.transition = "none";
			paintFlyerSprite("dropping", spriteUrl("dropping", s.skin), v2);
			moveFlyer(clientX, clientY);
			const startTop = parseFloat(flyer.style.top) || Math.round(clientY - (v2 ? 12 : 18));
			const landTop = startTop + DROP_FALL_PX;
			void flyer.offsetWidth;
			flyer.classList.add("is-dropping");
			if (sprite) {
				sprite.style.animation = `${v2 ? "pegman-drop-v2" : "pegman-drop"} ${duration}ms steps(4) 1 forwards`;
			}
			void resolveSprite("dropping", s.skin).then((url) => {
				if (s.flyer === flyer && sprite) sprite.style.backgroundImage = `url("${url}")`;
			});
			const started = performance.now();
			s.dropTicker = window.setInterval(() => {
				if (s.flyer !== flyer) return;
				const tNorm = Math.min(1, (performance.now() - started) / duration);
				flyer.style.top = `${Math.round(startTop + DROP_FALL_PX * dropEase(tNorm))}px`;
				if (sprite) {
					const frame = Math.min(4, Math.floor(tNorm * 4 + 1e-6));
					sprite.style.backgroundPosition = v2 ? `0 ${-36 * frame}px` : `0 ${-6 - 75 * frame}px`;
				}
				if (tNorm >= 1 && s.dropTicker) {
					clearInterval(s.dropTicker);
					s.dropTicker = 0;
				}
			}, 16);
			return new Promise<void>((resolve) => {
				s.dropTimer = window.setTimeout(() => {
					s.dropTimer = 0;
					if (s.dropTicker) {
						clearInterval(s.dropTicker);
						s.dropTicker = 0;
					}
					if (s.flyer) {
						s.flyer.style.top = `${landTop}px`;
						s.flyer.remove();
						s.flyer = null;
					}
					wrap.classList.remove("is-dragging");
					syncRunway();
					resolve();
				}, duration + 40);
			});
		};

		const playReturn = (clientX: number, clientY: number) => {
			stopDrop();
			const flyer = ensureFlyer();
			const v2 = isNativeV2Url(spriteUrl("dangling", s.skin));
			flyer.classList.remove("is-dropping");
			flyer.classList.add("is-returning");
			flyer.classList.toggle("is-v2", v2);
			flyer.style.transition = "none";
			paintFlyerSprite("dangling", spriteUrl("dangling", s.skin), v2);
			moveFlyer(clientX, clientY);
			const dock = runway.getBoundingClientRect();
			const targetX = dock.left + dock.width / 2;
			const targetY = dock.top + dock.height / 2;
			void flyer.offsetWidth;
			flyer.style.transition = `left ${RETURN_DURATION_MS}ms ease, top ${RETURN_DURATION_MS}ms ease`;
			placeFlyerAtCenter(targetX, targetY);
			void resolveSprite("dangling", s.skin).then((url) => {
				if (s.flyer === flyer) paintFlyerSprite("dangling", url, isNativeV2Url(url));
			});
			return new Promise<void>((resolve) => {
				s.dropTimer = window.setTimeout(() => {
					s.dropTimer = 0;
					if (s.flyer) {
						s.flyer.style.transition = "none";
						s.flyer.classList.remove("is-returning");
						s.flyer.remove();
						s.flyer = null;
					}
					wrap.classList.remove("is-dragging");
					syncRunway();
					resolve();
				}, RETURN_DURATION_MS + 20);
			});
		};

		const restoreCoverageIfNeeded = () => {
			if (s.coverageBeforeDrag === false) s.onRestoreCoverage(false);
			s.coverageBeforeDrag = null;
			syncRunway();
		};

		const finishDrop = async (clientX: number, clientY: number) => {
			const seq = ++s.token;
			stopSwing();
			s.drag = null;
			document.body.classList.remove("pegman-dragging");
			s.host.setDraggable(true);
			hideHover(true);

			if (s.measuring) {
				await playReturn(clientX, clientY);
				if (seq !== s.token) return;
				restoreCoverageIfNeeded();
				return;
			}

			const dropPoint = currentHaloDrop(clientX, clientY);
			const ll = clientPointToLatLng(s.host, dropPoint.x, dropPoint.y);
			let hit = null;
			if (ll) {
				try {
					hit = await peekCoverageAtLatLng(ll.lat, ll.lng, s.host.getZoom());
				} catch {
					hit = null;
				}
			}
			if (seq !== s.token) return;

			if (!hit || !ll) {
				await playReturn(clientX, clientY);
				if (seq !== s.token) return;
				restoreCoverageIfNeeded();
				return;
			}

			await playDrop(clientX, clientY);
			if (seq !== s.token) return;

			let opened = false;
			try {
				const loc = await createLocationAtLatLng(ll.lat, ll.lng, s.host.getZoom(), {
					container: s.host.container,
					silent: true,
				});
				opened = loc != null;
			} catch {
				opened = false;
			}
			if (seq !== s.token) return;
			if (!opened) restoreCoverageIfNeeded();
			else {
				s.coverageBeforeDrag = null;
				syncRunway();
			}
		};

		const releasePointer = (pointerId: number) => {
			try {
				button.releasePointerCapture(pointerId);
			} catch {
				// already released
			}
			window.removeEventListener("pointermove", onPointerMove);
			window.removeEventListener("pointerup", onPointerUp);
			window.removeEventListener("pointercancel", onPointerUp);
		};

		const beginDrag = (e: PointerEvent) => {
			if (!s.drag) return;
			s.drag.moved = true;
			s.coverageBeforeDrag = s.coverageVisible;
			if (!s.coverageVisible) s.onShowCoverage();
			wrap.classList.add("is-dragging");
			document.body.classList.add("pegman-dragging");
			s.host.setDraggable(false);
			hideHover(true);
			stopDrop();
			const flyer = ensureFlyer();
			const dangling = spriteUrl("dangling", s.skin);
			s.v2 = isNativeV2Url(dangling);
			flyer.classList.remove("is-dropping", "is-returning");
			flyer.classList.toggle("is-v2", s.v2);
			flyer.style.transition = "none";
			paintFlyerSprite("dangling", dangling, s.v2);
			moveFlyer(e.clientX, e.clientY);
			startSwing();
			void resolveSprite("dangling", s.skin).then((url) => {
				if (s.flyer && s.drag?.moved) {
					s.v2 = isNativeV2Url(url);
					s.flyer.classList.toggle("is-v2", s.v2);
					paintFlyerSprite("dangling", url, s.v2);
				}
			});
			void resolveSprite("dropping", s.skin);
		};

		const onPointerMove = (e: PointerEvent) => {
			if (!s.drag || e.pointerId !== s.drag.id) return;
			const dx = e.clientX - s.drag.lastX;
			s.drag.lastX = e.clientX;
			s.drag.lastY = e.clientY;
			const dist = Math.hypot(e.clientX - s.drag.startX, e.clientY - s.drag.startY);
			if (!s.drag.moved && dist >= DRAG_THRESHOLD_PX) beginDrag(e);
			if (!s.drag.moved) return;
			moveFlyer(e.clientX, e.clientY);
			swingMove(dx, e.clientX);
			panMapAtEdge(e.clientX, e.clientY);
			scheduleHover(e.clientX, e.clientY, true);
		};

		const onPointerUp = (e: PointerEvent) => {
			if (!s.drag || e.pointerId !== s.drag.id) return;
			const wasDrag = s.drag.moved;
			const x = e.clientX;
			const y = e.clientY;
			releasePointer(e.pointerId);
			if (!wasDrag) {
				s.drag = null;
				s.onToggleCoverage();
				button.blur();
				return;
			}
			void finishDrop(x, y);
		};

		const onPointerDown = (e: PointerEvent) => {
			if (e.button !== 0 || s.drag) return;
			e.preventDefault();
			e.stopPropagation();
			try {
				button.setPointerCapture(e.pointerId);
			} catch {
				// Synthetic or already-released pointers still drag via window listeners.
			}
			s.drag = {
				id: e.pointerId,
				startX: e.clientX,
				startY: e.clientY,
				lastX: e.clientX,
				lastY: e.clientY,
				moved: false,
			};
			window.addEventListener("pointermove", onPointerMove);
			window.addEventListener("pointerup", onPointerUp);
			window.addEventListener("pointercancel", onPointerUp);
		};

		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				s.onToggleCoverage();
			}
		};

		const onMapHoverMove = (e: PointerEvent) => {
			if (s.drag?.moved) return;
			const target = e.target;
			if (
				target instanceof Element &&
				target.closest(".map-control, .pegman-hover, .embed-controls")
			)
				return;
			scheduleHover(e.clientX, e.clientY, false);
		};
		const onMapHoverLeave = () => {
			if (s.drag?.moved) return;
			hideHover(true);
		};

		button.addEventListener("pointerdown", onPointerDown);
		button.addEventListener("keydown", onKeyDown);
		s.host.container.addEventListener("pointermove", onMapHoverMove);
		s.host.container.addEventListener("pointerleave", onMapHoverLeave);

		syncRunway();
		void applySkin();

		s.syncRunway = syncRunway;
		s.applySkin = applySkin;

		return () => {
			cancelled = true;
			s.token += 1;
			stopSwing();
			hideHover(true);
			stopDrop();
			document.body.classList.remove("pegman-dragging");
			s.host.setDraggable(true);
			button.removeEventListener("pointerdown", onPointerDown);
			button.removeEventListener("keydown", onKeyDown);
			s.host.container.removeEventListener("pointermove", onMapHoverMove);
			s.host.container.removeEventListener("pointerleave", onMapHoverLeave);
			s.hover?.remove();
			s.hover = null;
			s.flyer = null;
			s.syncRunway = null;
			s.applySkin = null;
			s.swingUpdate = null;
		};
	}, [enabled, host]);

	useEffect(() => {
		session.current.syncRunway?.();
	}, [coverageVisible]);

	useEffect(() => {
		if (!showPreviews) session.current.hover?.classList.remove("is-visible", "is-loading");
	}, [showPreviews]);

	useEffect(() => {
		void session.current.applySkin?.();
	}, [skin]);

	if (!enabled) return null;

	return (
		<div
			ref={wrapRef}
			className={`map-control map-control--button white pegman-control${coverageVisible ? " is-coverage" : ""}`}
		>
			<Tooltip
				content={coverageVisible ? t("Hide Street View coverage") : t("Drag Pegman onto the map")}
				side="left"
			>
				<button
					ref={buttonRef}
					type="button"
					aria-pressed={coverageVisible}
					aria-label={
						coverageVisible ? t("Hide Street View coverage") : t("Show Street View coverage")
					}
				>
					<div ref={runwayRef} className="pegman-runway" aria-hidden="true" />
				</button>
			</Tooltip>
		</div>
	);
}
