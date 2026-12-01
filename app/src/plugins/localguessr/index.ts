import { registerPlugin } from "@/plugins/registry";
import { mdiGamepadVariantOutline } from "@mdi/js";
import { LocalGuessrSidebar } from "./LocalGuessrSidebar";

registerPlugin({
	id: "localguessr",
	name: "LocalGuessr",
	description: "Play GeoGuessr games with your own map locations",
	icon: mdiGamepadVariantOutline,
	core: true,
	keepAlive: true,
	activate() {},
	sidebar: LocalGuessrSidebar,
});
