import { msg } from "@/lib/i18n";
import { registerPlugin } from "@/plugins/registry";
import { mdiCompare } from "@mdi/js";
import { stopCompare } from "@/lib/sv/compare/session";
import { COMPARE_PLUGIN_ID } from "@/lib/sv/compare/support";

registerPlugin({
	id: COMPARE_PLUGIN_ID,
	name: "Street View Compare",
	description: msg("Compare two capture dates of the current panorama"),
	icon: mdiCompare,
	core: true,
	activate() {
		return () => {
			stopCompare({ immediate: true });
		};
	},
});
