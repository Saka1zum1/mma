/** Tauri primitives, handed to plugins as-is. */
import { invoke } from "@tauri-apps/api/core";
import { Command } from "@tauri-apps/plugin-shell";
import { open, save, type DialogFilter } from "@tauri-apps/plugin-dialog";
import { t } from "@/lib/i18n";

export { invoke };
export const shell = { Command };
export const dialog = { open, save };

/** The file types an import picker offers: map data with these extensions, then every file. */
export const mapDataFilters = (...extensions: string[]): DialogFilter[] => [
	{ name: t("Map data"), extensions },
	{ name: t("All files"), extensions: ["*"] },
];
