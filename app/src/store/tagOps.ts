import type { Selection, Selector } from "@/bindings.gen";
import {
	createTags,
	fetchLocations,
	getActiveSelections,
	getSelectedTagIds,
	removeTagFromLocations,
	resolveIds,
	updateLocations,
} from "@/store/useMapStore";
import { buildSelection } from "@/store/selections";

/** Tag id when `selector` picks one tag, else null. */
export function tagIdOf(selector: Selector): number | null {
	return selector.type === "Tag" ? selector.tagId : null;
}

/** Active selections that do not themselves pick one of `tagIds`. */
export function withoutTags(
	selections: Selection[],
	tagIds: readonly number[],
): { type: "Union"; selections: Selection[] } {
	const own = new Set(tagIds);
	return {
		type: "Union",
		selections: selections.filter((s) => !own.has(tagIdOf(s.selector) ?? -1)),
	};
}

export function otherSelections(tagIds: readonly number[]) {
	return withoutTags(getActiveSelections(), tagIds);
}

async function idsWithTags(tagIds: number[], scope: Selector | null): Promise<number[]> {
	if (tagIds.length === 0) return [];
	const carriers: Selector = {
		type: "Union",
		selections: tagIds.map((tagId) => buildSelection({ type: "Tag", tagId })),
	};
	const selector: Selector = scope
		? { type: "Intersection", selections: [buildSelection(carriers), buildSelection(scope)] }
		: carriers;
	return resolveIds(selector);
}

/** Remove `tagIds` from every matching location, optionally only inside `scope`. */
export async function removeTags(tagIds: number[], scope: Selector | null = null) {
	const ids = await idsWithTags(tagIds, scope);
	for (const tagId of tagIds) await removeTagFromLocations(tagId, ids);
}

/** Move matching locations onto a tag named `name`, optionally only inside `scope`. */
export async function renameTags(tagIds: number[], name: string, scope: Selector | null = null) {
	const trimmed = name.trim();
	if (!trimmed || tagIds.length === 0) return;
	const [target] = await createTags([trimmed]);
	if (!target) return;
	const sources = tagIds.filter((id) => id !== target.id);
	if (sources.length === 0) return;
	const ids = await idsWithTags(sources, scope);
	if (ids.length === 0) return;
	const locs = await fetchLocations({ type: "Locations", locations: ids, name: null });
	const drop = new Set(sources);
	await updateLocations(
		locs.map((l) => ({
			id: l.id,
			patch: {
				tags: [...l.tags.filter((id) => !drop.has(id)), ...(l.tags.includes(target.id) ? [] : [target.id])],
			},
		})),
	);
}

export async function countTagsIn(tagIds: number[], scope: Selector | null): Promise<number> {
	return (await idsWithTags(tagIds, scope)).length;
}

export function selectedTagIds(): number[] {
	return [...getSelectedTagIds()];
}
