import { useState, useCallback, type ComponentType, type SetStateAction } from "react";
import { emit as emitEvent } from "@/lib/events";
import { runAsPlugin, disposePlugin } from "@/plugins/scope";
import { cmpVersion } from "@/lib/util/util";
import { cmd } from "@/lib/commands";
import { log } from "@/lib/util/log";
import type { PluginManifest } from "@/bindings.gen";
import { getLocal, setLocal } from "@/lib/hooks/useLocalStorage";
import { emit as tauriEmit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { adoptMapPluginData, getMapState, updateMapMeta } from "@/store/useMapStore";
import { toast } from "@/lib/util/toast";
import { t } from "@/lib/i18n";
import devRegistry from "../../../plugins/registry.json";

/** Saka1zum1 marketplace catalog. Do not point this at the upstream ccmid registry. */
export const PLUGIN_REGISTRY_URL =
	"https://raw.githubusercontent.com/Saka1zum1/mma/master/plugins/registry.json";

/** Dev builds catalog plugins that exist in this checkout but are not on master yet.
 *  Local entries win on id so a bumped manifest shows up without a push. */
function withDevRegistry(remote: PluginManifest[]): PluginManifest[] {
	if (!import.meta.env.DEV) return remote;
	const byId = new Map(remote.map((entry) => [entry.id, entry]));
	for (const local of devRegistry as PluginManifest[]) {
		byId.set(local.id, { ...byId.get(local.id), ...local });
	}
	return [...byId.values()];
}

export type PluginIdentity = Pick<
	PluginManifest,
	"id" | "name" | "description" | "icon" | "comingSoon" | "experimental"
>;

export interface PluginSettingDef {
	key: string;
	label: string;
	type: "boolean" | "string" | "number";
	default: unknown;
}

export interface Plugin extends PluginIdentity {
	core?: boolean;
	settings?: PluginSettingDef[];
	/** Keep the sidebar mounted (hidden) when the user leaves plugin mode.
	 *  Only for plugins whose state can't be serialized (e.g. an iframe). */
	keepAlive?: boolean;
	activate(): void | (() => void);
	modal?: ComponentType<{ onClose: () => void }>;
	sidebar?: ComponentType<{ onClose: () => void }>;
	locationPanel?: ComponentType;
}

export type PluginBehavior = Partial<Plugin> & {
	activate(): void | (() => void);
};

// The registry serves only the latest build of each plugin, so a stale app offered a
// fresh plugin has exactly two options: take it or keep what it has. `minAppVersion`
// lets the plugin declare when "take it" would break.
export function isPluginCompatible(
	minAppVersion: string | null | undefined,
	appVersion: string,
): boolean {
	return !minAppVersion || cmpVersion(appVersion, minAppVersion) >= 0;
}

// An installed plugin is updatable when the registry has a NEWER version than what
// is installed. If installed is newer than registry (e.g. side-loaded), no update
// is needed. Empty/unknown versions never prompt an update.
export function isPluginUpdatable(
	installedVersion: string | undefined,
	latestVersion: string | undefined,
): boolean {
	return !!installedVersion && !!latestVersion && cmpVersion(latestVersion, installedVersion) > 0;
}

// A plugin needs updating when its JS version drifts OR its sidecar drifts. A registry
// sidecar version that differs from what's installed (including a missing sidecar, where
// the installed version is null/undefined) means the sidecar must be (re)downloaded.
export function needsUpdate(
	installedVersion: string | undefined,
	latestVersion: string | undefined,
	installedSidecarVersion: string | null | undefined,
	latestSidecarVersion: string | undefined,
): boolean {
	if (isPluginUpdatable(installedVersion, latestVersion)) return true;
	return !!latestSidecarVersion && installedSidecarVersion !== latestSidecarVersion;
}

export type ResolvedBuild = {
	version: string;
	ref: string | null;
	minAppVersion: string | null;
};

/** The newest build of a plugin this app version can run. The Saka1zum1 catalog
 *  publishes one current build per id (no pinned older refs), so an incompatible
 *  latest simply means keep what is installed. @unstable */
export function resolveBuild(entry: PluginManifest, appVersion: string): ResolvedBuild | null {
	if (isPluginCompatible(entry.minAppVersion, appVersion)) {
		return { version: entry.version, ref: null, minAppVersion: entry.minAppVersion ?? null };
	}
	return null;
}

/** True when the installed plugin should be refreshed to `target`. A pinned older
 *  ref still repairs a missing or drifted sidecar; version-only comparison would
 *  leave a half-installed build stuck. @unstable */
export function needsBuildUpdate(
	installedVersion: string | undefined,
	target: ResolvedBuild,
	installedSidecarVersion: string | null | undefined,
	latestSidecarVersion: string | undefined,
): boolean {
	return needsUpdate(
		installedVersion,
		target.version,
		installedSidecarVersion,
		latestSidecarVersion,
	);
}

let registryPromise: Promise<PluginManifest[]> | null = null;

export function fetchPluginRegistry(): Promise<PluginManifest[]> {
	if (!registryPromise) {
		registryPromise = fetch(PLUGIN_REGISTRY_URL, { signal: AbortSignal.timeout(5000) })
			.then((r) => {
				if (!r.ok) throw new Error(`HTTP ${r.status}`);
				return r.json() as Promise<PluginManifest[]>;
			})
			.then(withDevRegistry)
			.catch((err) => {
				if (import.meta.env.DEV) return withDevRegistry([]);
				throw err;
			});
		registryPromise.catch(() => {
			registryPromise = null;
		});
	}
	return registryPromise;
}

/** Auto-update a plugin to the newest compatible catalog build before loading it.
 *  Falls back to what is on disk on failure. @unstable */
export async function autoUpdatePlugin(
	m: PluginManifest,
	latest: PluginManifest | undefined,
	appVersion: string,
): Promise<PluginManifest> {
	if (!latest) return m;
	const target = resolveBuild(latest, appVersion);
	if (!target) return m;
	const sidecarVersion = latest.sidecar
		? await cmd.sidecarInstalledVersion(m.id).catch(() => null)
		: null;
	if (!needsBuildUpdate(m.version, target, sidecarVersion, latest.sidecar?.version)) return m;
	try {
		const fresh = await cmd.installPlugin(m.id);
		if (fresh.sidecar) {
			await cmd.sidecarInstall(fresh.id, fresh.sidecar.name, fresh.sidecar.version);
		}
		toast(t("{name} updated to v{version}", { name: fresh.name, version: fresh.version }));
		return fresh;
	} catch (e) {
		log.warn(`[plugin] auto-update failed for "${m.id}":`, e);
		return m;
	}
}

// --- Registry ---

const plugins = new Map<string, Plugin>();
const cleanups = new Map<string, () => void>();
let pendingManifest: PluginManifest | null = null;

export function setPendingManifest(manifest: PluginManifest | null) {
	pendingManifest = manifest;
}

const ENABLED_KEY = "mma_plugins_enabled";
function saveEnabled(set: Set<string>) {
	setLocal(ENABLED_KEY, [...set]);
}

const enabledSet = new Set(getLocal<string[]>(ENABLED_KEY, []));

/** Register a plugin. `activate` runs when a map opens; its returned cleanup runs on map close. */
export function registerPlugin(plugin: Plugin | PluginBehavior) {
	if (pendingManifest) {
		const merged: Plugin = {
			id: pendingManifest.id,
			name: pendingManifest.name,
			description: pendingManifest.description,
			icon: pendingManifest.icon,
			experimental: pendingManifest.experimental,
			...plugin,
		};
		plugins.set(merged.id, merged);
		pendingManifest = null;
	} else {
		plugins.set((plugin as Plugin).id, plugin as Plugin);
	}
	emitEvent("plugins:changed");
}

export function getPlugins(): Plugin[] {
	return [...plugins.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function getPlugin(id: string): Plugin | undefined {
	return plugins.get(id);
}

/** A plugin with no sidebar, modal, or location panel — it only contributes data
 *  (enrichment fields) and never shows UI of its own. Unknown for plugins that
 *  aren't loaded, so uninstalled registry entries report false. */
export function isBackgroundPlugin(id: string): boolean {
	const plugin = plugins.get(id);
	return !!plugin && !plugin.sidebar && !plugin.modal && !plugin.locationPanel;
}

export function unregisterPlugin(id: string) {
	plugins.delete(id);
	emitEvent("plugins:changed");
}

export function isPluginEnabled(id: string): boolean {
	return enabledSet.has(id);
}

export function setPluginEnabled(id: string, enabled: boolean) {
	if (enabled) enabledSet.add(id);
	else enabledSet.delete(id);
	saveEnabled(enabledSet);
	emitEvent("plugins:changed");
}

export function getEnabledPlugins(): Plugin[] {
	return [...plugins.values()].filter((p) => enabledSet.has(p.id));
}

// --- Plugin storage (namespaced localStorage, one JSON object per plugin) ---

export interface PluginStorage {
	get<T = unknown>(key: string, fallback?: T): T;
	set(key: string, value: unknown): void;
	remove(key: string): void;
	keys(): string[];
}

function pluginStoreKey(id: string): string {
	return `mma_plugin:${id}`;
}

function readPluginStore(id: string): Record<string, unknown> {
	return getLocal<Record<string, unknown>>(pluginStoreKey(id), {});
}

function writePluginStore(id: string, data: Record<string, unknown>) {
	setLocal(pluginStoreKey(id), data);
}

/** Persistent key-value storage namespaced to a plugin. Survives restarts. */
export function createPluginStorage(id: string): PluginStorage {
	return {
		get<T = unknown>(key: string, fallback?: T): T {
			const data = readPluginStore(id);
			return (key in data ? data[key] : fallback) as T;
		},
		set(key, value) {
			const data = readPluginStore(id);
			data[key] = value;
			writePluginStore(id, data);
		},
		remove(key) {
			const data = readPluginStore(id);
			delete data[key];
			writePluginStore(id, data);
		},
		keys() {
			return Object.keys(readPluginStore(id));
		},
	};
}

/** Alias used by plugins as `MMA.storage`. */
export const storage = createPluginStorage;

/** A plugin's store in the open map. Writes resolve once they are saved. */
export interface MapPluginStorage {
	get<T = unknown>(key: string, fallback?: T): T;
	set(key: string, value: unknown): Promise<void>;
	remove(key: string): Promise<void>;
	keys(): string[];
}

let mapPluginWrite: Promise<unknown> = Promise.resolve();

/** Writes this window has applied locally and not yet replaced by a newer one. */
const pendingPluginData = new Map<string, Record<string, unknown>>();

const PLUGIN_WINDOW = (() => {
	try {
		return getCurrentWindow().label;
	} catch {
		return "web";
	}
})();

type PluginDataMessage = {
	mapId: string;
	pluginId: string;
	data: Record<string, unknown>;
	from: string;
};

void listen<PluginDataMessage>("plugin-data", (event) => {
	const msg = event.payload;
	if (msg.from === PLUGIN_WINDOW || msg.mapId !== getMapState().mapId) return;
	if (pendingPluginData.has(msg.pluginId)) return;
	adoptMapPluginData(msg.pluginId, msg.data);
}).catch(() => {});

function requireOpenMapSettings() {
	const map = getMapState().map;
	if (!map) throw new Error("No map is open");
	return map.meta.settings;
}

function readMapPluginData(id: string): Record<string, unknown> {
	return pendingPluginData.get(id) ?? requireOpenMapSettings().pluginData?.[id] ?? {};
}

function updateMapPluginStore(
	id: string,
	mutate: (data: Record<string, unknown>) => void,
): Promise<void> {
	const next = { ...readMapPluginData(id) };
	mutate(next);
	pendingPluginData.set(id, next);
	emitEvent("map-plugin:changed");
	const mapId = getMapState().mapId;
	const run = mapPluginWrite.then(async () => {
		const latest = pendingPluginData.get(id) ?? next;
		const settings = requireOpenMapSettings();
		const pluginData = { ...settings.pluginData, [id]: latest };
		if (Object.keys(latest).length === 0) delete pluginData[id];
		await updateMapMeta({ settings: { ...settings, pluginData } });
		if (pendingPluginData.get(id) === latest) pendingPluginData.delete(id);
		if (mapId) {
			void tauriEmit("plugin-data", {
				mapId,
				pluginId: id,
				data: latest,
				from: PLUGIN_WINDOW,
			});
		}
	});
	mapPluginWrite = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

/** Persistent key-value storage a plugin keeps with the open map, so every map has its own.
 *  Throws when no map is open. */
export function mapStorage(id: string): MapPluginStorage {
	return {
		get<T = unknown>(key: string, fallback?: T): T {
			const data = readMapPluginData(id);
			return (key in data ? data[key] : fallback) as T;
		},
		set: (key, value) =>
			updateMapPluginStore(id, (data) => {
				data[key] = value;
			}),
		remove: (key) =>
			updateMapPluginStore(id, (data) => {
				delete data[key];
			}),
		keys: () => Object.keys(readMapPluginData(id)),
	};
}

/** useState persisted through the plugin's namespaced store. UI state saved this
 *  way survives sidebar unmount and app restart. Values are global, not per-map —
 *  callers must fall back gracefully when a stored value doesn't resolve against
 *  the current map (e.g. a field key or saved-selection id). */
export function usePluginState<T>(pluginId: string, key: string, initial: T | (() => T)) {
	const [value, setValue] = useState<T>(() => {
		const data = readPluginStore(pluginId);
		if (key in data) return data[key] as T;
		return typeof initial === "function" ? (initial as () => T)() : initial;
	});
	const set = useCallback(
		(action: SetStateAction<T>) => {
			setValue((prev) => {
				const next = typeof action === "function" ? (action as (p: T) => T)(prev) : action;
				createPluginStorage(pluginId).set(key, next);
				return next;
			});
		},
		[pluginId, key],
	);
	return [value, set] as const;
}

// Declarative settings (Plugin.settings) are backed by the same namespaced store,
// falling back to each def's `default` when unset.
export function getPluginSetting<T = unknown>(plugin: Plugin, key: string): T {
	const data = readPluginStore(plugin.id);
	if (key in data) return data[key] as T;
	return plugin.settings?.find((s) => s.key === key)?.default as T;
}

export function setPluginSetting(id: string, key: string, value: unknown) {
	createPluginStorage(id).set(key, value);
	emitEvent("plugins:changed");
}

// --- Activation lifecycle ---

export function activatePlugins() {
	for (const plugin of getEnabledPlugins()) activate(plugin);
	emitEvent("plugins:changed");
}

export function deactivatePlugins() {
	for (const id of new Set([...plugins.keys(), ...cleanups.keys()])) teardown(id);
	// Nothing is active any more, so nothing should still be running. Covers plugins
	// that registered no cleanup of their own.
	cmd.sidecarStopAll().catch(() => {});
}

export function activatePlugin(id: string) {
	const plugin = plugins.get(id);
	if (plugin) activate(plugin);
}

// A plugin that throws while activating stays inactive without stopping the others.
function activate(plugin: Plugin) {
	if (cleanups.has(plugin.id)) return;
	try {
		const cleanup = runAsPlugin(plugin.id, () => plugin.activate());
		if (cleanup) cleanups.set(plugin.id, cleanup);
	} catch (e) {
		log.error(`[plugin] activate failed for "${plugin.id}":`, e);
		disposePlugin(plugin.id);
	}
}

export function deactivatePlugin(id: string) {
	teardown(id);
	// A disabled plugin keeps no processes, whether or not it cleaned up after itself.
	cmd.sidecarStop(id).catch(() => {});
}

/** Run the plugin's own cleanup, then reverse every host registration it made during
 *  activation, so its providers, fields and listeners stop even when it returned no
 *  cleanup. One plugin's failing cleanup is its own problem, not the next plugin's. */
function teardown(id: string) {
	const cleanup = cleanups.get(id);
	cleanups.delete(id);
	try {
		cleanup?.();
	} catch (e) {
		log.error(`[plugin] cleanup failed for "${id}":`, e);
	}
	disposePlugin(id);
}
