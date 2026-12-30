import { useEffect, useRef, useSyncExternalStore } from "react";
import { mdiCompare, mdiMenuDown } from "@mdi/js";
import { Icon } from "@/components/primitives/Icon";
import { Tooltip } from "@/components/primitives/Tooltip";
import { useEvent } from "@/lib/events";
import { t } from "@/lib/i18n";
import { isPluginEnabled } from "@/plugins/registry";
import {
	attachCompareHost,
	getCompareSnapshot,
	startCompareWatch,
	stopCompareWatch,
	pickCompareDate,
	setCompareMenu,
	setCompareMode,
	setCompareRatio,
	stopCompare,
	subscribeCompare,
	toggleCompare,
} from "@/lib/sv/compare/session";
import { COMPARE_PLUGIN_ID, canComparePano } from "@/lib/sv/compare/support";
import type { CompareSide } from "@/lib/sv/compare/types";
import { usePanoViewer } from "@/components/editor/location/PanoViewerContext";
import { getPanorama } from "@/lib/sv/panoSingleton";
import "./compare.css";

function useCompareSnapshot() {
	return useSyncExternalStore(subscribeCompare, getCompareSnapshot, getCompareSnapshot);
}

function compareRoot(el: HTMLElement | null): HTMLElement | null {
	return el?.closest(".location-preview__panorama, .fullscreen-mini-location") ?? null;
}

export function CompareHost() {
	useEvent("plugins:changed");
	const enabled = isPluginEnabled(COMPARE_PLUGIN_ID);
	const snap = useCompareSnapshot();
	const { panoDates, currentPano } = usePanoViewer();
	const liveId = currentPano?.location?.pano ?? getPanorama()?.getPano() ?? snap.livePanoId;
	const available = snap.available || (canComparePano(liveId) && panoDates.length >= 2);
	const hostRef = useRef<HTMLDivElement>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const sliderRef = useRef<HTMLDivElement>(null);
	const compareVisible = snap.on || snap.exiting;

	useEffect(() => {
		if (!enabled) {
			stopCompare({ immediate: true });
			stopCompareWatch();
			attachCompareHost(null);
			return;
		}
		startCompareWatch();
		attachCompareHost(hostRef.current);
		return () => {
			attachCompareHost(null);
			if (!enabled) stopCompareWatch();
		};
	}, [enabled, snap.on]);

	useEffect(() => {
		const root = compareRoot(rootRef.current);
		root?.classList.toggle("is-comparing", compareVisible);
		return () => root?.classList.remove("is-comparing");
	}, [compareVisible]);

	useEffect(() => {
		if (snap.mode !== "overlap" || !snap.left || !snap.right) return;
		if (snap.ratio <= 0 && snap.menu === "left") setCompareMenu("");
		if (snap.ratio >= 1 && snap.menu === "right") setCompareMenu("");
	}, [snap.mode, snap.left, snap.right, snap.ratio, snap.menu]);

	useEffect(() => {
		if (!enabled) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape" && snap.on && !snap.exiting) {
				e.stopPropagation();
				stopCompare();
			}
		};
		const onPointer = (e: PointerEvent) => {
			if (!snap.menu) return;
			const target = e.target as HTMLElement | null;
			if (target?.closest(".sv-compare__picker")) return;
			setCompareMenu("");
		};
		window.addEventListener("keydown", onKey);
		window.addEventListener("pointerdown", onPointer);
		return () => {
			window.removeEventListener("keydown", onKey);
			window.removeEventListener("pointerdown", onPointer);
		};
	}, [enabled, snap.on, snap.exiting, snap.menu]);

	if (!enabled) return null;

	const both = !!(snap.left && snap.right);
	const leftPct = snap.mode === "overlap" && both ? snap.ratio * 100 : 50;
	const showChrome = compareVisible && !snap.exiting;

	const side = (name: CompareSide) => {
		const date = name === "left" ? snap.left : snap.right;
		const open = snap.menu === name;
		const widthPct = name === "left" ? leftPct : 100 - leftPct;
		const collapsed = snap.mode === "overlap" && both && widthPct <= 0;
		return (
			<div
				className={`sv-compare__side sv-compare__side--${name}${collapsed ? " is-collapsed" : ""}`}
				style={{ width: `${widthPct}%` }}
			>
				<div className="sv-compare__picker">
					<button
						type="button"
						className="sv-compare__date"
						disabled={snap.dates.length < 2}
						aria-haspopup="listbox"
						aria-expanded={open}
						onClick={() => setCompareMenu(name)}
					>
						<span>{date?.label ?? t("Pick a date")}</span>
						<Icon path={mdiMenuDown} size={16} />
					</button>
					{open && (
						<div className="sv-compare__menu">
							{snap.dates
								.slice()
								.reverse()
								.map((choice) => (
									<button
										key={choice.panoId}
										type="button"
										className={choice.panoId === date?.panoId ? "is-active" : undefined}
										onClick={() => void pickCompareDate(name, choice.panoId)}
									>
										{choice.label}
									</button>
								))}
						</div>
					)}
				</div>
			</div>
		);
	};

	return (
		<div ref={rootRef} className={`sv-compare${compareVisible ? " is-on" : ""}`}>
			<div
				ref={hostRef}
				className="sv-compare__canvas-host"
				style={{ position: "absolute", inset: 0 }}
			/>
			{!compareVisible && available && (
				<div className="sv-compare__entry">
					<Tooltip content={t("Compare imagery")}>
						<button
							type="button"
							className="sv-compare__btn"
							aria-label={t("Compare imagery")}
							onClick={() => toggleCompare()}
						>
							<Icon path={mdiCompare} size={18} />
						</button>
					</Tooltip>
				</div>
			)}
			{compareVisible && (
				<div className="sv-compare__hud">
					{showChrome && (
						<>
							<div className="sv-compare__dates">
								{side("left")}
								{side("right")}
							</div>
							<div className="sv-compare__bar">
								<button
									type="button"
									className={`sv-compare__btn${snap.mode === "overlap" ? " is-active" : ""}`}
									onClick={() => setCompareMode("overlap")}
								>
									{t("Overlap")}
								</button>
								<button
									type="button"
									className={`sv-compare__btn${snap.mode === "split" ? " is-active" : ""}`}
									onClick={() => setCompareMode("split")}
								>
									{t("Split")}
								</button>
								<button
									type="button"
									className="sv-compare__close"
									aria-label={t("Close comparison")}
									onClick={() => stopCompare()}
								>
									×
								</button>
							</div>
							{snap.status && <div className="sv-compare__status">{snap.status}</div>}
						</>
					)}
					{both && (snap.mode === "overlap" || snap.exiting) && (
						<div
							ref={sliderRef}
							className="sv-compare__slider"
							style={{ left: `${snap.ratio * 100}%` }}
							onPointerDown={(e) => {
								if (snap.exiting) return;
								const host = hostRef.current;
								if (!host) return;
								e.preventDefault();
								e.stopPropagation();
								const move = (ev: PointerEvent) => {
									const rect = host.getBoundingClientRect();
									if (!rect.width) return;
									setCompareRatio((ev.clientX - rect.left) / rect.width);
								};
								const up = () => {
									window.removeEventListener("pointermove", move);
									window.removeEventListener("pointerup", up);
								};
								window.addEventListener("pointermove", move);
								window.addEventListener("pointerup", up);
								move(e.nativeEvent);
							}}
						/>
					)}
					{both && snap.mode === "split" && !snap.exiting && (
						<div className="sv-compare__divider" />
					)}
				</div>
			)}
		</div>
	);
}
