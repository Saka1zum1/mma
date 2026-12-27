import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { MutationResult } from "@/bindings.gen";
import {
	useMapState,
	getMapState,
	mutate,
	removeLocations,
	discardOpenMap,
	toggleProvidersMode,
} from "@/store/useMapStore";
import { beginImportPaste, beginImportFromPath } from "@/store/importStaging";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import { goToList } from "@/store/router";
import { activatePlugins, deactivatePlugins } from "@/plugins/registry";
import { getMapHost, waitForMapHost } from "@/lib/map/mapState";
import { addParsedLocations } from "@/lib/map/mapClick";
import { pluginsReady } from "@/plugins";
import { MapEmbed } from "@/components/editor/map/MapEmbed";
import { MapMetaBar } from "@/components/editor/map/MapMetaBar";
import { MapOverview } from "@/components/editor/map/MapOverview";
import { ImportSidebar } from "@/components/editor/ImportSidebar";
import { DiffSidebar } from "@/components/editor/DiffSidebar";
import { LocationPreview } from "@/components/editor/location/LocationPreview";
import { ChipHostContext } from "@/components/editor/location/FullscreenMiniLocationPreview";
import { PanoViewerProvider } from "@/components/editor/location/PanoViewerContext";
import { exitFullscreenMap } from "@/components/editor/location/fullscreenModeState";
import { useFullscreenModeHotkeys } from "@/components/editor/location/useFullscreenModeHotkeys";
import { CommandPalette } from "@/components/editor/CommandPalette";
import { MapRenameForm } from "@/components/editor/MapRenameForm";
import { EnrichmentButton } from "@/components/editor/map/EnrichmentDialog";
import { Dialog, DialogTrigger, DialogContent } from "@/components/primitives/Dialog";
import {
	useHotkey,
	useCommandHotkeys,
	isActivationElement,
	isEditableElement,
} from "@/lib/hooks/useHotkey";
import { useBinding } from "@/lib/util/hotkeys";
import { useLocalStorage } from "@/lib/hooks/useLocalStorage";
import { useSettings, getSettings } from "@/store/settings";
import {
	parseMapsUrl,
	parseCoordinates,
	parsePanoId,
	parseUrlList,
	parsedLocationsToImportJson,
} from "@/lib/data/importExport";
import { Icon } from "@/components/primitives/Icon";
import { Tooltip } from "@/components/primitives/Tooltip";
import { mdiBackburger, mdiEarthPlus, mdiPencil, mdiFileDocumentOutline } from "@mdi/js";
import { DoclinkPanel } from "@/components/editor/doclink/DoclinkPanel";
import { DoclinkAssignDialog } from "@/components/editor/doclink/DoclinkAssignDialog";
import { useDialog } from "@/store/dialogBus";
import { doclinkedTags, prefetchDoclinks } from "@/lib/doclink";
import { PluginSidebarHost } from "@/components/editor/PluginSidebarHost";
import { ProvidersSidebar } from "@/components/editor/providers/ProvidersSidebar";
import { useSoleEnabledProviderId } from "@/components/editor/providers/useProvidersHeaderIcon";
import { ProviderIcon } from "@/components/editor/providers/ProviderIcon";
import { startLookAroundProvider } from "@/lib/sv/lookaround/bootstrap";
import { startBaiduProvider } from "@/lib/sv/baidu/bootstrap";
import { startTencentProvider } from "@/lib/sv/tencent/bootstrap";
import { startYandexProvider } from "@/lib/sv/yandex/bootstrap";
import SameLocation from "@/components/editor/SameLocation";
import { log } from "@/lib/util/log";
import { useT } from "@/lib/i18n";
import { useCountrySelect } from "@/lib/map/useCountrySelect";
import { useDeletePolygon } from "@/lib/map/useDeletePolygon";
import { useMapKeyBindings, mergedKeyBindings } from "@/lib/map/mapKeyBindings";
import { range, clamp } from "@/types/util";

/** Mounted under PanoViewerProvider so pano/map fullscreen shortcuts stay live. */
function FullscreenModeHotkeys() {
	useFullscreenModeHotkeys();
	return null;
}

function usePasteHandler() {
	useEffect(() => {
		async function onPaste(e: ClipboardEvent) {
			if ((e.target as Element)?.closest("input, textarea")) return;
			const text = e.clipboardData?.getData("text") ?? "";
			if (!text.trim()) return;

			// Single line -> direct add + open; anything multi-line (JSON, CSV,
			// URL lists) -> staged import flow
			if (!text.trim().includes("\n")) {
				const parsed =
					(await parseMapsUrl(text)) ?? (await parsePanoId(text)) ?? parseCoordinates(text);
				if (parsed) {
					await addParsedLocations([parsed]);
					return;
				}
			}

			// list of urls overwrites the payload with a "proxy JSON"
			let payload = text;
			const urlLocs = await parseUrlList(text);
			if (urlLocs.length > 0) payload = parsedLocationsToImportJson(urlLocs, "Pasted URLs");

			try {
				await beginImportPaste(payload);
			} catch {
				log.warn("Couldn't import locations via paste.");
			}
		}
		document.body.addEventListener("paste", onPaste);
		return () => document.body.removeEventListener("paste", onPaste);
	}, []);
}

const IMPORT_EXTENSIONS = new Set(["json", "csv"]);

function useFileDrop() {
	const [dragging, setDragging] = useState(false);

	useEffect(() => {
		let cancelled = false;
		const webview = getCurrentWebview();
		const unlistenPromise = webview.onDragDropEvent((event) => {
			if (cancelled) return;
			if (event.payload.type === "enter" || event.payload.type === "over") {
				setDragging(true);
			} else if (event.payload.type === "leave") {
				setDragging(false);
			} else if (event.payload.type === "drop") {
				setDragging(false);
				const path = event.payload.paths[0];
				if (!path) return;
				const ext = path.split(".").pop()?.toLowerCase() ?? "";
				if (!IMPORT_EXTENSIONS.has(ext)) {
					log.warn(`Unsupported file type: .${ext}`);
					return;
				}
				beginImportFromPath(path).catch((e) => {
					log.error("File drop import failed:", e);
				});
			}
		});
		return () => {
			cancelled = true;
			unlistenPromise.then((unlisten) => unlisten());
		};
	}, []);

	return dragging;
}

const SPLITHANDLE_RANGE = range([15, 85]);

function SplitHandle({ onSplitChange }: { onSplitChange: (v: number) => void }) {
	const handleRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const handle = handleRef.current;
		const grid = handle?.parentElement;
		if (!grid || !handle) return;
		const embed = grid.querySelector(".map-embed");
		if (!embed) return;
		const sync = () => {
			const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
			handle.style.left = `${embed.getBoundingClientRect().right - grid.getBoundingClientRect().left + gap / 2}px`;
		};
		const obs = new ResizeObserver(sync);
		obs.observe(embed);
		sync();
		return () => obs.disconnect();
	}, []);

	const onPointerDown = useCallback(
		(e: React.PointerEvent) => {
			e.preventDefault();
			const el = e.currentTarget as HTMLElement;
			el.setPointerCapture(e.pointerId);
			const grid = el.parentElement;
			if (!grid) return;

			const panoEl = grid.querySelector<HTMLElement>(".location-preview__panorama");
			const embedEl = panoEl?.querySelector<HTMLElement>(".location-preview__embed");
			if (panoEl && embedEl) {
				embedEl.style.position = "absolute";
				embedEl.style.width = `${panoEl.offsetWidth}px`;
				embedEl.style.height = `${panoEl.offsetHeight}px`;
			}

			const onMove = (ev: PointerEvent) => {
				const rect = grid.getBoundingClientRect();
				const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
				const available = rect.width - gap;
				const pct = ((ev.clientX - rect.left - gap / 2) / available) * 100;
				const clamped = clamp(pct, SPLITHANDLE_RANGE);
				grid.style.gridTemplateColumns = `minmax(0, ${clamped}fr) minmax(0, ${100 - clamped}fr)`;
				if (embedEl && panoEl) {
					embedEl.style.width = `${panoEl.offsetWidth}px`;
					embedEl.style.height = `${panoEl.offsetHeight}px`;
				}
			};
			const onUp = (ev: PointerEvent) => {
				el.removeEventListener("pointermove", onMove);
				el.removeEventListener("pointerup", onUp);
				if (embedEl) {
					embedEl.style.width = "";
					embedEl.style.height = "";
				}
				const rect = grid.getBoundingClientRect();
				const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
				const available = rect.width - gap;
				const pct = ((ev.clientX - rect.left - gap / 2) / available) * 100;
				onSplitChange(clamp(pct, SPLITHANDLE_RANGE));
			};
			el.addEventListener("pointermove", onMove);
			el.addEventListener("pointerup", onUp);
		},
		[onSplitChange],
	);

	return (
		<div
			ref={handleRef}
			className="split-handle"
			onPointerDown={onPointerDown}
			onDoubleClick={() => onSplitChange(50)}
		/>
	);
}

export function MapEditor() {
	const { t } = useT();
	const map = useMapState((s) => s.map);
	const hasDoclinks = useMapState((s) => doclinkedTags(s.tags).length > 0);
	// Warm the doclink HTML cache once per map open, so the panel is instant.
	const prefetchDocs = useEffectEvent(() => {
		if (map) prefetchDoclinks(getMapState().tags);
	});
	useEffect(() => prefetchDocs(), [map?.meta.id]);
	const workArea = useMapState((s) => s.workArea);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [split, setSplit] = useLocalStorage("editorSplit", 50);
	const [docPanelOpen, setDocPanelOpen] = useLocalStorage("doclinkPanelOpen", false);
	const [docPanelWidth, setDocPanelWidth] = useLocalStorage("doclinkPanelWidth", 420);
	const [docAssignOpen, setDocAssignOpen] = useState(false);
	useDialog("doclink-assign", () => setDocAssignOpen(true));
	const soleProviderId = useSoleEnabledProviderId();

	useEffect(() => {
		let cancelled = false;
		const stopLookaround = startLookAroundProvider();
		const stopBaidu = startBaiduProvider();
		const stopTencent = startTencentProvider();
		const stopYandex = startYandexProvider();
		Promise.all([pluginsReady, waitForMapHost()]).then(() => {
			if (cancelled) return;
			activatePlugins();
		});
		return () => {
			cancelled = true;
			deactivatePlugins();
			stopLookaround();
			stopBaidu();
			stopTencent();
			stopYandex();
		};
	}, [map?.meta.id]);

	// Another window mutated this map
	useEffect(() => {
		const unlisten = listen<MutationResult & { mapId: string }>("store-external-mutation", (e) => {
			if (e.payload.mapId === getMapState().mapId) void mutate(() => Promise.resolve(e.payload));
		});
		return () => {
			unlisten.then((f) => f());
		};
	}, []);

	// This map was deleted (here or in another window): drop it without flushing
	// and back out to the list, which self-destructs the editor window on Tauri.
	useEffect(() => {
		const unlisten = listen<string>("map-deleted", (e) => {
			if (e.payload === getMapState().mapId) {
				discardOpenMap();
				void goToList({ force: true });
			}
		});
		return () => {
			unlisten.then((f) => f());
		};
	}, []);

	const appSettings = useSettings();
	usePasteHandler();
	const fileDragging = useFileDrop();
	useCommandHotkeys();
	useMapKeyBindings(() =>
		mergedKeyBindings(
			getMapState().map?.meta.settings.keyBindings ?? [],
			getSettings().globalCopyBindings,
			getMapState().mapId,
		),
	);
	useCountrySelect();
	useDeletePolygon();
	useHotkey(
		"escape",
		() => {
			exitFullscreenMap();
		},
		// Only claim the key while there is a fullscreen map to exit; otherwise the
		// in-progress polygon or measure path would never see it.
		{ bubble: true, enabled: () => getSettings().fullscreenMap },
	);
	useHotkey(
		useBinding("locationDelete"),
		() => {
			const ids = getMapState().selectedLocationIds;
			if (ids.size > 0) removeLocations(ids);
		},
		{ bubble: true },
	);
	const [showMapCursor, setShowMapCursor] = useState(false);
	const showMapCursorRef = useRef(false);
	const [chipHost, setChipHost] = useState<HTMLElement | null>(null);

	useEffect(() => {
		function onKeyDown(e: KeyboardEvent) {
			if (e.key !== "Enter" || e.repeat) return;
			if (isEditableElement(e.target)) return;
			if (isActivationElement(document.activeElement)) return;
			if (!getSettings().enterOpensCenter) return;
			if (getMapState().activeLocation) return;
			showMapCursorRef.current = true;
			setShowMapCursor(true);
		}
		function onKeyUp(e: KeyboardEvent) {
			if (e.key !== "Enter") return;
			const wasShowing = showMapCursorRef.current;
			showMapCursorRef.current = false;
			setShowMapCursor(false);
			if (!wasShowing) return;
			const host = getMapHost();
			const center = host?.getCenter();
			if (!host || !center) return;
			host.triggerClickAt(center);
		}
		function onBlur() {
			setShowMapCursor(false);
		}

		document.addEventListener("keydown", onKeyDown, true);
		document.addEventListener("keyup", onKeyUp, true);
		window.addEventListener("blur", onBlur);
		return () => {
			document.removeEventListener("keydown", onKeyDown, true);
			document.removeEventListener("keyup", onKeyUp, true);
			window.removeEventListener("blur", onBlur);
		};
	}, []);

	if (!map) return null;

	const editorClasses = `page-map-editor${appSettings.fullscreenMap ? " fullscreen-map" : ""}`;

	return (
		<PanoViewerProvider>
			<ChipHostContext.Provider value={chipHost}>
				<FullscreenModeHotkeys />
				<div className="editor-shell">
					<div
						className={editorClasses}
						style={{
							gridTemplateColumns: appSettings.fullscreenMap
								? undefined
								: `minmax(0, ${split}fr) minmax(0, ${100 - split}fr)`,
						}}
					>
						{!appSettings.fullscreenMap && <SplitHandle onSplitChange={setSplit} />}
						<header>
							<Tooltip content={t("Back to map list")} side="bottom" align="start">
								<a
									href="#"
									style={{ textDecoration: "none" }}
									aria-label={t("Back to map list")}
									onClick={(e) => {
										e.preventDefault();
										void goToList();
									}}
								>
									<Icon path={mdiBackburger} />
								</a>
							</Tooltip>
							<h1>{map.meta.name}</h1>
							<Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
								<Tooltip content={t("Edit map")} side="bottom">
									<DialogTrigger className="icon-button" aria-label={t("Edit map")}>
										<Icon path={mdiPencil} />
									</DialogTrigger>
								</Tooltip>
								<DialogContent title={t("Edit map")} className="edit-map-modal">
									<MapRenameForm mapId={map.meta.id} currentName={map.meta.name} />
								</DialogContent>
							</Dialog>
							<EnrichmentButton />
							<Tooltip
								content={
									workArea === "providers"
										? t("Close Street View providers")
										: t("Street View providers")
								}
								side="bottom"
								align="end"
							>
								<button
									className="icon-button"
									type="button"
									aria-label={t("Street View providers")}
									aria-pressed={workArea === "providers"}
									onClick={() => toggleProvidersMode()}
								>
									{soleProviderId ? (
										<ProviderIcon id={soleProviderId} size={24} />
									) : (
										<Icon path={mdiEarthPlus} />
									)}
								</button>
							</Tooltip>
						</header>
						<div className="side-header">
							{hasDoclinks && (
								<Tooltip content={t("Doclinks")} side="bottom">
									<button
										className="icon-button"
										type="button"
										aria-label={t("Toggle doclink panel")}
										onClick={() => setDocPanelOpen(!docPanelOpen)}
									>
										<Icon path={mdiFileDocumentOutline} />
									</button>
								</Tooltip>
							)}
						</div>
						<section
							ref={setChipHost}
							className="map-embed"
							style={{ background: "var(--surface-0)" }}
						>
							<MapEmbed onAddLocation={(p) => addParsedLocations([p])} />
							{showMapCursor && <div className="map-cursor-crosshair" />}
						</section>
						{(!appSettings.fullscreenMap || appSettings.showFullscreenMapMeta) && (
							<section className="map-meta">
								<MapMetaBar />
							</section>
						)}
						<MapOverview hidden={workArea !== "overview"} />
						{workArea === "location" && <LocationPreview />}
						{workArea === "duplicates" && <SameLocation />}
						{workArea === "import" && <ImportSidebar />}
						{workArea === "diff" && <DiffSidebar />}
						{workArea === "providers" && <ProvidersSidebar />}
						<PluginSidebarHost />
						<CommandPalette />
						{fileDragging && (
							<div className="file-drop-overlay">
								<div className="file-drop-overlay__content">{t("Drop file to import")}</div>
							</div>
						)}
					</div>
					{hasDoclinks && docPanelOpen && (
						<DoclinkPanel
							width={docPanelWidth}
							onWidthChange={setDocPanelWidth}
							onClose={() => setDocPanelOpen(false)}
						/>
					)}
					<DoclinkAssignDialog open={docAssignOpen} onOpenChange={setDocAssignOpen} />
				</div>
			</ChipHostContext.Provider>
		</PanoViewerProvider>
	);
}
