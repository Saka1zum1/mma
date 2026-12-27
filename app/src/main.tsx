import "@/lib/render/webglContexts";
import "@/lib/sv/shaderPatch";
import {} from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "@/styles.css";
import "@/lib/map/pegman/pegman.css";
import App from "@/App.tsx";
import { initLogging, log } from "@/lib/util/log";
import { initLocale } from "@/lib/i18n";
import { initStore, flushSave } from "@/store/useMapStore";
import { getJobs, confirmMapExit } from "@/lib/jobs";
import { getMapList } from "@/store/mapList";
import { initRouter } from "@/store/router";
import { getSettings } from "@/store/settings";
import { loadSession, saveSession } from "@/store/session";
import {
	appWindow,
	hasWindowHost,
	openMapWindow,
	openMapWindowIds,
	closeAllMapWindows,
	revealWindow,
	saveWindowState,
} from "@/lib/window";
import { cmd } from "@/lib/commands";
import { checkForUpdate } from "@/lib/util/updateCheck";
import { blockBrowserAccelerators } from "@/lib/hooks/useHotkey";
import { isWeb } from "@/lib/util/util";
import "@/api";
import { markReady } from "@/plugins/host";
import "@/store/commandDefs";

async function boot() {
	// react-scan must load before the React root renders. Dev-only and flag-gated, so the
	// whole branch tree-shakes out of production builds.
	if (import.meta.env.DEV && import.meta.env.VITE_REACT_SCAN) {
		const { scan } = await import("react-scan");
		scan({ enabled: true });
	}

	const t0 = performance.now();
	let tPrev = t0;
	const mark = (label: string) => {
		const now = performance.now();
		log.info(`[boot] ${label}: +${(now - tPrev).toFixed(0)}ms`);
		tPrev = now;
	};

	await initLogging();
	mark("initLogging");
	await initLocale(getSettings().language);
	mark("initLocale");
	await initStore();
	mark("initStore");

	initRouter();
	mark("initRouter");

	markReady();
	log.info("App booted");

	const isMainWindow = getCurrentWindow().label === "main";

	getCurrentWindow().onCloseRequested(async (event) => {
		event.preventDefault();
		if (getJobs().some((j) => j.scope === "map") && !(await confirmMapExit("quit"))) return;
		log.info("Window close requested, closing map...");
		// Closing the main (list) window ends the session: remember the maps still
		// open at this instant, then close them so they restore next launch.
		if (isMainWindow && getSettings().restoreSession) {
			const openIds = await openMapWindowIds();
			saveSession(openIds);
			log.info(`[session] saved ${openIds.length} open map(s): ${openIds.join(", ")}`);
			await closeAllMapWindows();
		}
		await flushSave();
		await saveWindowState();
		await cmd.storeCloseMap().catch((e) => log.error("[close] store_close_map failed:", e));
		log.info("Map closed, destroying window");
		getCurrentWindow().destroy();
	});

	window.addEventListener("beforeunload", () => {
		cmd.storeCloseMap().catch(() => {});
	});

	const win = getCurrentWindow();
	if (!isWeb()) {
		document.addEventListener("contextmenu", (e) => e.preventDefault());
		document.addEventListener("mouseup", (e) => {
			if (e.button !== 3 && e.button !== 4) return;
			e.preventDefault();
			if (e.button === 3) history.back();
			else history.forward();
		});
		document.addEventListener("auxclick", (e) => {
			if (e.button === 3 || e.button === 4) e.preventDefault();
		});

		document.addEventListener("keydown", (e) => {
			if (e.key === "F11") {
				win.isFullscreen().then((fs) => win.setFullscreen(!fs));
			}
		});
		blockBrowserAccelerators();
	}

	createRoot(document.getElementById("root")!).render(<App />);
	mark("render");

	// Shown as soon as the shell has rendered: the webview surface exists by now, so the
	// appear is a single native show (with DWM's pop-in), the maximize lands while the
	// window is still a blank shell, and content streams into a visible window.
	if (hasWindowHost) {
		void revealWindow();
	} else {
		void appWindow.show();
	}
	const jsTotal = performance.now();
	mark("show");

	if (isMainWindow && getSettings().restoreSession) restoreSession();

	cmd
		.appReady()
		.then((rustTotal) =>
			log.info(
				`[boot] js-load(nav->boot)=${t0.toFixed(0)}ms js-total=${jsTotal.toFixed(0)}ms rust-total=${rustTotal}ms pre-js(webview+bundle)=${(rustTotal - jsTotal).toFixed(0)}ms`,
			),
		)
		.catch(() => {});

	setTimeout(checkForUpdate, 5000);
}

/** Reopen the maps recorded when the session last ended, skipping any since deleted. */
function restoreSession() {
	const ids = loadSession();
	if (!ids.length) return;
	log.info(`[session] restoring ${ids.length} map(s): ${ids.join(", ")}`);
	const names = new Map(getMapList().map((m) => [m.id, m.name]));
	for (const id of ids) {
		const name = names.get(id);
		if (name !== undefined) void openMapWindow(id, name);
	}
}

boot().catch((err: unknown) => {
	const root = document.getElementById("root");
	if (!root) return;
	root.replaceChildren();
	const wrap = document.createElement("div");
	wrap.style.cssText =
		"padding:2rem;font:16px/1.4 sans-serif;color:#eee;background:#252521;min-height:100vh";
	const p = document.createElement("p");
	p.textContent = err instanceof Error ? err.message : String(err);
	const button = document.createElement("button");
	button.type = "button";
	button.textContent = "Reload";
	button.onclick = () => location.reload();
	wrap.append(p, button);
	root.append(wrap);
});
