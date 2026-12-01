import { useState } from "react";
import {
	createTags,
	fetchLocations,
	getVisibleTags,
	updateLocations,
	useMapState,
} from "@/store/useMapStore";
import { FullscreenTagBar } from "@/components/editor/location/FullscreenTagBar";
import { useAsync } from "./runtime";
import { toast } from "@/lib/util/toast";
import { t } from "@/lib/i18n";

/** The editor tag bar, writing straight onto the round's location. */
export function RoundTagBar({ locationId }: { locationId: number }) {
	const tags = useMapState(getVisibleTags);
	const tagged = useAsync(async () => {
		const [loc] = await fetchLocations({ type: "Locations", locations: [locationId], name: null });
		const names = new Map(tags.map((tag) => [tag.id, tag.name]));
		return (loc?.tags ?? []).flatMap((id) => {
			const name = names.get(id);
			return name ? [name] : [];
		});
	}, [locationId, tags]);
	const [pending, setPending] = useState<string[] | null>(null);
	const names = pending ?? tagged.ok() ?? [];

	return (
		<FullscreenTagBar
			pendingTags={names}
			tags={tags}
			onChangeTags={(next) => {
				setPending(next);
				void (async () => {
					try {
						const known = new Map(tags.map((tag) => [tag.name.toLowerCase(), tag.id]));
						const missing = next.filter((name) => !known.has(name.toLowerCase()));
						if (missing.length) {
							const created = await createTags(missing);
							for (const tag of created) known.set(tag.name.toLowerCase(), tag.id);
						}
						const ids = next.flatMap((name) => {
							const id = known.get(name.toLowerCase());
							return id != null ? [id] : [];
						});
						await updateLocations([{ id: locationId, patch: { tags: ids } }]);
					} catch (e: unknown) {
						toast(e instanceof Error ? e.message : t("Could not update tags"));
					}
				})();
			}}
		/>
	);
}
