import {
	useState,
	useMemo,
	useEffect,
	useRef,
	useCallback,
	useOptimistic,
	startTransition,
} from "react";
import { HexColorInput, HexColorPicker } from "react-colorful";
import { ContextMenu } from "@base-ui-components/react/context-menu";
import {
	createTags,
	deleteTags,
	getMapState,
	getSelectedTagIds,
	getVisibleTags,
	reorderTags,
	updateTags,
	useMapState,
} from "@/store/useMapStore";
import type { TagSortMode } from "@/types";
import type { Tag, TagPatch, Update, VirtualTag } from "@/bindings.gen";
import { Dialog, DialogContent } from "@/components/primitives/Dialog";
import { SuggestInput } from "@/components/primitives/SuggestInput";
import { ToolBlock } from "@/components/primitives/ToolBlock";
import { Button } from "@/components/primitives/Button";
import { TextInput } from "@/components/primitives/TextInput";
import { Checkbox } from "@/components/primitives/Checkbox";
import { fmt } from "@/lib/util/format";
import { TagPill } from "@/components/primitives/TagPill";
import { useSetting, setSetting } from "@/store/settings";
import { displayTagName } from "@/store/selections";
import { sortTagsByMode } from "@/lib/util/util";
import { useMapSetting } from "@/store/useMapSetting";
import { HotkeyInput } from "@/components/primitives/HotkeyInput";
import { getConflicts } from "@/lib/util/hotkeys";
import { getTagBindingKey, withTagKeyBinding } from "@/lib/map/mapKeyBindings";
import { TagTreeView, type TagTreeHandle } from "./TagTree";
import {
	cascadeRename,
	collectOccupiedPaths,
	syncAliasSegments,
	defaultVirtualFolderEntry,
	aliasedTagIds,
	stripFolderPrefix,
	type TagTreeNode,
	type TagMoveResult,
	type FlatOrder,
} from "./tagTreeRange";
import { useT } from "@/lib/i18n";
import { matches } from "@/lib/search";
import { openDialog, useDialog } from "@/store/dialogBus";
import {
	countTagsIn,
	otherSelections,
	removeTags,
	renameTags,
} from "@/store/tagOps";
import { GradientPicker } from "@/components/primitives/GradientPicker";
import { GRADIENTS, gradientSpread, reverseStops } from "@/lib/util/gradient";
import { Gradients } from "@/store/gradients";
import { rgbToHex } from "@/lib/util/color";
import { SegmentedControl } from "@/components/primitives/Sidebar";
import type { Selector } from "@/bindings.gen";

/** `order` rides the optimistic overlay only; persisted order goes through `reorderTags`. */
type OptimisticTagPatch = TagPatch & { order?: number };

// Stable identities: an inline default would be a new object each render, which
// invalidates the tag tree's useMemo and re-renders every row.
const NO_VIRTUAL_TAGS = {};
const NO_ALIASES = {};

export function TagManager() {
	const { t } = useT();
	const map = useMapState((s) => s.map);
	const selectedTagIds = useMapState(getSelectedTagIds);
	const tagCounts = useMapState((s) => s.tagCounts);
	const tagViewMode = useSetting("tagViewMode");
	const tagFolderColorMode = useSetting("tagFolderColorMode");
	const truncateTagPaths = useSetting("truncateTagPaths");
	const [filterText, setFilterText] = useState("");
	const sortMode = useSetting("tagSortMode");
	const [virtualTags, setVirtualTags] = useMapSetting("virtualTags", NO_VIRTUAL_TAGS);
	const [aliases, setAliases] = useMapSetting("aliases", NO_ALIASES);
	const [addingAliasFor, setAddingAliasFor] = useState<{ id: number; name: string } | null>(null);
	// The edited node carries descendant context so the dialog can offer a cascade rename
	// (descendantCount is 0 for every leaf, including all of flat mode).
	const [editingTreeTag, setEditingTreeTag] = useState<{
		tag: Tag;
		descendantCount: number;
	} | null>(null);
	const [editingVirtualPath, setEditingVirtualPath] = useState<string | null>(null);
	// Parent path for a pending new declared folder ("" = root, null = dialog closed).
	const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
	const [creatingTag, setCreatingTag] = useState(false);
	const treeRef = useRef<TagTreeHandle>(null);
	const [renamingTag, setRenamingTag] = useState<{ id: number; name: string } | null>(null);
	const [recoloring, setRecoloring] = useState<{ tagIds: number[]; root: string | null } | null>(
		null,
	);
	const [renamingScoped, setRenamingScoped] = useState<{
		tagIds: number[];
		name: string;
		scope: Selector | null;
	} | null>(null);
	const [collapsed, setCollapsed] = useState(false);
	useDialog("recolor-tags", setRecoloring);
	useDialog("rename-tags", setRenamingScoped);

	// memoOnRefs keys this on `state.tags`, so the array identity is stable across
	// selection toggles (which never touch tags) and fresh on any tag mutation.
	const storeTags = useMapState(getVisibleTags);

	// Optimistic overlay: `commitTags`/`commitReorder` apply pending name/color/order patches
	// over the store tags for the lifetime of the mutation; React drops them once the transition
	// settles (by which point the store reflects the change), so a rename/recolor/drag-reorder
	// renders in the same frame as the virtualTags/expansion updates
	const [tags, addOptimisticTags] = useOptimistic(
		storeTags,
		(cur: Tag[], updates: Update<OptimisticTagPatch>[]) =>
			cur.map((t) => {
				const u = updates.find((x) => x.id === t.id);
				if (!u) return t;
				return {
					...t,
					...(u.patch.name != null ? { name: u.patch.name } : {}),
					...(u.patch.color != null ? { color: u.patch.color } : {}),
					...(u.patch.order != null ? { order: u.patch.order } : {}),
				};
			}),
	);
	const commitTags = useCallback(
		(updates: Update<TagPatch>[]) => {
			startTransition(async () => {
				addOptimisticTags(updates);
				await updateTags(updates);
			});
		},
		[addOptimisticTags],
	);
	const commitReorder = useCallback(
		({ orderedIds, virtualTags }: FlatOrder) => {
			startTransition(async () => {
				addOptimisticTags(orderedIds.map((id, i) => ({ id, patch: { order: i } })));
				await reorderTags(orderedIds);
			});
			setVirtualTags(virtualTags);
		},
		[addOptimisticTags, setVirtualTags],
	);
	const commitMoveInto = useCallback(
		(move: TagMoveResult) => {
			// Leaf→folder drops only rewrite aliases (no renames / order changes).
			const aliasOnly = move.tagRenames.length === 0 && move.pathRemaps.length === 0;
			if (!aliasOnly) {
				startTransition(async () => {
					// One merged patch per id -- the optimistic reducer applies the first match only.
					const patchById = new Map<number, OptimisticTagPatch>();
					move.orderedIds.forEach((id, i) => patchById.set(id, { order: i }));
					for (const r of move.tagRenames)
						patchById.set(r.id, { ...patchById.get(r.id), name: r.name });
					addOptimisticTags([...patchById].map(([id, patch]) => ({ id, patch })));
					if (move.tagRenames.length)
						await updateTags(move.tagRenames.map((r) => ({ id: r.id, patch: { name: r.name } })));
					await reorderTags(move.orderedIds);
				});
				setVirtualTags(move.virtualTags);
				for (const [oldPath, newPath] of move.pathRemaps)
					treeRef.current?.remapExpanded(oldPath, newPath);
			}
			setAliases(move.aliases);
		},
		[addOptimisticTags, setVirtualTags, setAliases],
	);

	// Stamp `color` onto every tag AND folder node at or under `root` (overrides existing
	// colors, so it works even when descendants already have their own).
	const applyColorToSubtree = (root: string, color: string) => {
		const tagUpdates: Update<TagPatch>[] = [];
		const folders = new Set<string>();
		for (const t of tags) {
			if (t.name !== root && !t.name.startsWith(`${root}/`)) continue;
			tagUpdates.push({ id: t.id, patch: { color } });
			const parts = t.name.split("/");
			let p = "";
			for (let i = 0; i < parts.length - 1; i++) {
				p = p ? `${p}/${parts[i]}` : parts[i];
				if (p === root || p.startsWith(`${root}/`)) folders.add(p);
			}
		}
		commitTags(tagUpdates);
		const nextVT = { ...virtualTags };
		for (const f of folders) nextVT[f] = { ...nextVT[f], color };
		setVirtualTags(nextVT);
	};
	const addAlias = useCallback((tag: { id: number; name: string }) => setAddingAliasFor(tag), []);
	const handleEditTreeTag = useCallback((node: TagTreeNode) => {
		if (node.tag)
			setEditingTreeTag({ tag: node.tag, descendantCount: node.descendantTagIds.length - 1 });
	}, []);
	const removeAlias = useCallback(
		(aliasPath: string) => {
			const next = { ...(getMapState().map?.meta.settings.aliases ?? {}) };
			delete next[aliasPath];
			setAliases(next);
		},
		[setAliases],
	);
	const removeAliases = useCallback(
		(aliasPaths: string[]) => {
			const next = { ...(getMapState().map?.meta.settings.aliases ?? {}) };
			let changed = false;
			for (const p of aliasPaths) {
				if (p in next) {
					delete next[p];
					changed = true;
				}
			}
			if (changed) setAliases(next);
		},
		[setAliases],
	);
	// Deletes the folder: peels one path level from tags inside (`A/x` → `x`,
	// `A/B/y` → `B/y`), drops the folder's virtualTags key, and remaps deeper
	// virtualTags / aliases up one level so nested structure survives.
	const deleteFolder = useCallback(
		(path: string) => {
			const vt = getMapState().map?.meta.settings.virtualTags ?? {};
			const aliases = getMapState().map?.meta.settings.aliases ?? {};
			const {
				tagRenames,
				virtualTags: nextVT,
				aliases: nextAliases,
			} = stripFolderPrefix(path, tags, vt, aliases);
			if (tagRenames.length)
				commitTags(tagRenames.map((r) => ({ id: r.id, patch: { name: r.name } })));
			setVirtualTags(nextVT);
			if (nextAliases !== aliases) setAliases(nextAliases);
		},
		[tags, commitTags, setVirtualTags, setAliases],
	);
	// Drop real leaves dragged out of their folder: strips their folder prefix.
	const removeLeaves = useCallback((move: TagMoveResult) => commitMoveInto(move), [commitMoveInto]);

	// Collapsed-state pill preview only; the open list is rendered by TagTreeView.
	const sortedTags = useMemo(() => {
		const hidden = aliasedTagIds(aliases);
		let filtered = tags.filter((t) => !hidden.has(t.id));
		if (filterText) {
			filtered = filtered.filter((t) => matches(filterText, t.name));
		}
		return sortTagsByMode(filtered, sortMode, tagCounts);
	}, [tags, filterText, sortMode, tagCounts, aliases]);

	if (!map) return null;

	return (
		<>
			<ToolBlock
				className="tag-manager"
				title={t("Tags")}
				isCollapsed={collapsed}
				onCollapse={setCollapsed}
				collapsedAddons={
					<ul className="tag-list is-collapsed">
						{sortedTags.slice(0, 20).map((tag) => (
							<TagPill
								as="li"
								key={`${tag.id}-${tagViewMode}-${truncateTagPaths}`}
								small
								color={tag.color}
								label={`${displayTagName(tag.name)} (${fmt.format(tagCounts[tag.id] ?? 0)})`}
							/>
						))}
					</ul>
				}
				addons={
					<div className="tag-manager__toolbar">
						<TextInput
							className="tag-manager__filter"
							placeholder={t("Filter tags...")}
							value={filterText}
							onChange={(e) => setFilterText(e.target.value)}
						/>
						<span className="tag-manager__spacer" aria-hidden />
						<span className="tag-manager__view button-group">
							{(["flat", "tree"] as const).map((mode) => (
								<Button
									key={mode}
									className="button-group__button"
									aria-checked={tagViewMode === mode}
									onClick={() => setSetting("tagViewMode", mode)}
								>
									{t(mode === "flat" ? "Flat" : "Tree")}
								</Button>
							))}
						</span>
						<Button onClick={() => setCreatingTag(true)}>{t("Create virtual tag")}</Button>
						<Button
							disabled={tagViewMode !== "tree"}
							title={tagViewMode !== "tree" ? t("Tree") : undefined}
							onClick={() => setNewFolderParent("")}
						>
							{t("New folder")}
						</Button>
						<span
							className="tag-manager__sort button-group"
							role="radiogroup"
							aria-label={t("Sort tags")}
						>
							{(
								[
									["default", t("default")],
									["name", t("name")],
									["amount", t("amount")],
								] as [TagSortMode, string][]
							).map(([mode, label]) => (
								<Button
									key={mode}
									className="button-group__button"
									role="radio"
									aria-checked={sortMode === mode}
									onClick={() => setSetting("tagSortMode", mode)}
								>
									{label}
								</Button>
							))}
						</span>
					</div>
				}
			>
				<TagTreeView
					ref={treeRef}
					split={tagViewMode === "tree"}
					tags={tags}
					selectedTagIds={selectedTagIds}
					tagCounts={tagCounts}
					sortMode={sortMode}
					virtualTags={virtualTags}
					aliases={aliases}
					onEditTag={handleEditTreeTag}
					onEditVirtual={setEditingVirtualPath}
					onRenameTag={setRenamingTag}
					onAddAlias={tagViewMode === "tree" ? addAlias : undefined}
					onRemoveAlias={removeAlias}
					onReorder={commitReorder}
					onMoveInto={commitMoveInto}
					onRemoveLeaves={removeLeaves}
					onRemoveAliases={removeAliases}
					onNewFolder={tagViewMode === "tree" ? setNewFolderParent : undefined}
					onDeleteFolder={deleteFolder}
					filterText={filterText}
				/>
			</ToolBlock>

			{creatingTag && (
				<NewTagDialog
					tags={tags}
					onClose={() => setCreatingTag(false)}
					onSave={async (name) => {
						await createTags([name]);
						setCreatingTag(false);
					}}
				/>
			)}

			{editingTreeTag && (
				<EditTagDialog
					tag={editingTreeTag.tag}
					commit={commitTags}
					aliases={aliases}
					setAliases={setAliases}
					cascade={
						editingTreeTag.descendantCount > 0
							? {
									descendantCount: editingTreeTag.descendantCount,
									tags,
									virtualTags,
									setVirtualTags,
									onRenamed: (o, n) => treeRef.current?.remapExpanded(o, n),
									onApplyColor: (color) => applyColorToSubtree(editingTreeTag.tag.name, color),
								}
							: undefined
					}
					onClose={() => setEditingTreeTag(null)}
				/>
			)}

			{editingVirtualPath != null && (
				<VirtualTagDialog
					path={editingVirtualPath}
					color={virtualTags[editingVirtualPath]?.color ?? null}
					descendantCount={tags.filter((t) => t.name.startsWith(`${editingVirtualPath}/`)).length}
					onClose={() => setEditingVirtualPath(null)}
					onApplyColor={(color) => {
						applyColorToSubtree(editingVirtualPath, color);
						setEditingVirtualPath(null);
					}}
					onSave={(color, newSegment) => {
						const i = editingVirtualPath.lastIndexOf("/");
						const parent = i === -1 ? "" : editingVirtualPath.slice(0, i);
						const newPath = parent ? `${parent}/${newSegment}` : newSegment;
						if (newPath !== editingVirtualPath) {
							const {
								tagRenames,
								virtualTags: nextVT,
								aliases: nextAliases,
							} = cascadeRename(editingVirtualPath, newPath, tags, virtualTags, aliases);
							if (tagRenames.length)
								commitTags(tagRenames.map((r) => ({ id: r.id, patch: { name: r.name } })));
							// The whole folder, not just color: a colliding key at `newPath` would
							// otherwise keep its own order and drop the folder that was renamed.
							const prev = virtualTags[editingVirtualPath];
							nextVT[newPath] = { ...nextVT[newPath], ...prev, color };
							setVirtualTags(nextVT);
							setAliases(nextAliases);
							treeRef.current?.remapExpanded(editingVirtualPath, newPath);
						} else {
							setVirtualTags({
								...virtualTags,
								[editingVirtualPath]: { ...virtualTags[editingVirtualPath], color },
							});
						}
						setEditingVirtualPath(null);
					}}
					onReset={() => {
						const next = { ...virtualTags };
						delete next[editingVirtualPath];
						setVirtualTags(next);
						setEditingVirtualPath(null);
					}}
				/>
			)}

			{renamingTag && (
				<RenameInSelectionDialog
					tag={renamingTag}
					commit={commitTags}
					aliases={aliases}
					setAliases={setAliases}
					onClose={() => setRenamingTag(null)}
				/>
			)}
			{renamingScoped && (
				<RenameTagsDialog
					tagIds={renamingScoped.tagIds}
					name={renamingScoped.name}
					scope={renamingScoped.scope}
					onClose={() => setRenamingScoped(null)}
				/>
			)}
			{recoloring && (
				<RecolorTagsDialog
					tagIds={recoloring.tagIds}
					color={tags.find((tag) => tag.id === recoloring.tagIds[0])?.color ?? "#888888"}
					onClose={() => setRecoloring(null)}
					onSave={(tagColors) => {
						commitTags(tagColors.map(({ id, color }) => ({ id, patch: { color } })));
						setRecoloring(null);
					}}
				/>
			)}

			{newFolderParent != null && (
				<NewFolderDialog
					parentPath={newFolderParent}
					tags={tags}
					virtualTags={virtualTags}
					aliases={aliases}
					onClose={() => setNewFolderParent(null)}
					onSave={(path) => {
						setVirtualTags({
							...virtualTags,
							[path]: defaultVirtualFolderEntry(path, tagFolderColorMode),
						});
						setNewFolderParent(null);
					}}
				/>
			)}

			{addingAliasFor && (
				<AddAliasDialog
					tag={addingAliasFor}
					tags={tags}
					virtualTags={virtualTags}
					aliases={aliases}
					onClose={() => setAddingAliasFor(null)}
					onSave={(aliasPath) => {
						setAliases({ ...aliases, [aliasPath]: addingAliasFor.id });
						setAddingAliasFor(null);
					}}
				/>
			)}
		</>
	);
}

export function TagContextMenuContent({
	tagId,
	totalCount,
	onRename,
	onAddAlias,
	onRemoveAlias,
	onNewSubfolder,
	selectedTagIds,
}: {
	tagId: number;
	totalCount: number;
	onRename: () => void;
	/** Tree mode only: place this tag at a second folder path. */
	onAddAlias?: () => void;
	/** Tree mode only: present on an alias leaf to remove it. */
	onRemoveAlias?: () => void;
	/** Tree mode only: present on folder rows to create a declared subfolder. */
	onNewSubfolder?: () => void;
	selectedTagIds?: ReadonlySet<number>;
}) {
	const { t } = useT();
	const selected = selectedTagIds ?? getSelectedTagIds();
	const multi = selected.has(tagId) && selected.size > 1;
	const targets = multi ? [...selected] : [tagId];
	const others = otherSelections(targets);
	const [inOthers, setInOthers] = useState(0);

	useEffect(() => {
		if (others.selections.length === 0) {
			setInOthers(0);
			return;
		}
		void countTagsIn(targets, others).then(setInOthers);
	}, [tagId, multi, selected.size]);

	return (
		<ContextMenu.Positioner>
			<ContextMenu.Popup className="context-menu">
				<ContextMenu.Item
					className="context-menu__item"
					onClick={() => void removeTags(targets)}
				>
					{multi
						? t("Remove {tags} tags from all", { tags: targets.length })
						: t("Remove from all ({count} locations)", { count: fmt.format(totalCount) })}
				</ContextMenu.Item>
				{others.selections.length > 0 && (
					<ContextMenu.Item
						className="context-menu__item"
						disabled={inOthers === 0}
						onClick={() => void removeTags(targets, others)}
					>
						{multi
							? t("Remove {tags} tags from other selections ({count} locations)", {
									tags: targets.length,
									count: fmt.format(inOthers),
								})
							: t("Remove from other selections ({count} locations)", {
									count: fmt.format(inOthers),
								})}
					</ContextMenu.Item>
				)}
				{others.selections.length > 0 && (
					<ContextMenu.Item
						className="context-menu__item"
						disabled={inOthers === 0}
						onClick={() =>
							openDialog("rename-tags", {
								tagIds: targets,
								name: getMapState().tags[tagId]?.name ?? "",
								scope: others,
							})
						}
					>
						{multi
							? t("Rename {tags} tags in other selections ({count} locations)", {
									tags: targets.length,
									count: fmt.format(inOthers),
								})
							: t("Rename in other selections ({count} locations)", {
									count: fmt.format(inOthers),
								})}
					</ContextMenu.Item>
				)}
				<ContextMenu.Item
					className="context-menu__item"
					onClick={() => openDialog("recolor-tags", { tagIds: targets, root: null })}
				>
					{t({ one: "Recolor {n} tag...", other: "Recolor {n} tags..." }, { n: targets.length })}
				</ContextMenu.Item>
				{!multi && (
					<ContextMenu.Item className="context-menu__item" onClick={onRename}>
						{t("Rename tag...")}
					</ContextMenu.Item>
				)}
				{onAddAlias && (
					<ContextMenu.Item className="context-menu__item" onClick={onAddAlias}>
						{t("Add alias...")}
					</ContextMenu.Item>
				)}
				{onNewSubfolder && (
					<ContextMenu.Item className="context-menu__item" onClick={onNewSubfolder}>
						{t("New subfolder...")}
					</ContextMenu.Item>
				)}
				{onRemoveAlias && (
					<ContextMenu.Item className="context-menu__item" onClick={onRemoveAlias}>
						{t("Remove alias")}
					</ContextMenu.Item>
				)}
			</ContextMenu.Popup>
		</ContextMenu.Positioner>
	);
}

function RenameTagsDialog({
	tagIds,
	name,
	scope,
	onClose,
}: {
	tagIds: number[];
	name: string;
	scope: Selector | null;
	onClose: () => void;
}) {
	const { t } = useT();
	const [next, setNext] = useState(name);
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent title={scope ? t("Rename in other selections") : t("Rename tags")}>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void renameTags(tagIds, next, scope).then(onClose);
					}}
					style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
				>
					<TextInput type="text" value={next} onChange={(e) => setNext(e.target.value)} autoFocus />
					<div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
						<Button onClick={onClose}>{t("Cancel")}</Button>
						<Button variant="primary" type="submit">
							{t("Rename")}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function RecolorTagsDialog({
	tagIds,
	color,
	onClose,
	onSave,
}: {
	tagIds: number[];
	color: string;
	onClose: () => void;
	onSave: (tagColors: { id: number; color: string }[]) => void;
}) {
	const { t } = useT();
	const tags = getVisibleTags();
	const ordered = [...tagIds].sort((a, b) => {
		const ta = tags.find((tag) => tag.id === a);
		const tb = tags.find((tag) => tag.id === b);
		return (ta?.order ?? 0) - (tb?.order ?? 0) || (ta?.name ?? "").localeCompare(tb?.name ?? "");
	});
	const [mode, setMode] = useState<"color" | "gradient">("color");
	const [picked, setPicked] = useState(color);
	const [gradient, setGradient] = useState("turbo");
	const [reversed, setReversed] = useState(false);

	const save = () => {
		if (mode === "color") return onSave(ordered.map((id) => ({ id, color: picked })));
		const { stops } = Gradients.find(gradient) ?? GRADIENTS[0];
		const colors = gradientSpread(reversed ? reverseStops(stops) : stops, ordered.length);
		onSave(ordered.map((id, i) => ({ id, color: rgbToHex(colors[i]) })));
	};

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				title={t({ one: "Recolor {n} tag", other: "Recolor {n} tags" }, { n: tagIds.length })}
			>
				<SegmentedControl
					options={[
						{ value: "color", label: t("Color") },
						{ value: "gradient", label: t("Gradient") },
					]}
					value={mode}
					onChange={setMode}
				/>
				{mode === "color" ? (
					<div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
						<HexColorInput color={picked} onChange={setPicked} prefixed />
						<HexColorPicker color={picked} onChange={setPicked} />
					</div>
				) : (
					<>
						<GradientPicker value={gradient} onChange={setGradient} reversed={reversed} />
						<label style={{ display: "flex", alignItems: "center", gap: 8 }}>
							<Checkbox checked={reversed} onChange={(e) => setReversed(e.target.checked)} />
							{t("Reverse")}
						</label>
					</>
				)}
				<div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end", marginTop: 8 }}>
					<Button onClick={onClose}>{t("Cancel")}</Button>
					<Button variant="primary" onClick={save}>
						{t("Save")}
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}

function RenameInSelectionDialog({
	tag,
	onClose,
	commit,
	aliases,
	setAliases,
}: {
	tag: { id: number; name: string };
	onClose: () => void;
	commit: (updates: Update<TagPatch>[]) => void;
	aliases: Record<string, number>;
	setAliases: (v: Record<string, number>) => void;
}) {
	const { t } = useT();
	const [name, setName] = useState(tag.name);

	const handleSubmit = () => {
		const trimmed = name.trim();
		if (trimmed && trimmed !== tag.name) {
			commit([{ id: tag.id, patch: { name: trimmed } }]);
			const synced = syncAliasSegments(aliases, [
				{ id: tag.id, oldName: tag.name, newName: trimmed },
			]);
			if (synced) setAliases(synced);
		}
		onClose();
	};

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent title={t("Rename tag in selection")}>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						handleSubmit();
					}}
					style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
				>
					<TextInput type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
					<div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
						<Button onClick={onClose}>{t("Cancel")}</Button>
						<Button variant="primary" type="submit">
							{t("Rename")}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function EditTagDialog({
	tag,
	onClose,
	commit,
	aliases,
	setAliases,
	cascade,
}: {
	tag: { id: number; name: string; color: string };
	onClose: () => void;
	/** Routes tag updates through the optimistic overlay. */
	commit: (updates: Update<TagPatch>[]) => void;
	aliases: Record<string, number>;
	setAliases: (v: Record<string, number>) => void;
	/** Present for a tree folder node with descendants: lets the rename cascade down. */
	cascade?: {
		descendantCount: number;
		tags: Tag[];
		virtualTags: Record<string, VirtualTag>;
		setVirtualTags: (v: Record<string, VirtualTag>) => void;
		onRenamed: (oldPrefix: string, newPrefix: string) => void;
		onApplyColor: (color: string) => void;
	};
}) {
	const { t } = useT();
	const [name, setName] = useState(tag.name);
	const [cascadeOn, setCascadeOn] = useState(false);
	const [color, setColor] = useState(tag.color);
	const hexValue = color;
	const [bindings, setBindings] = useMapSetting("keyBindings");
	const [hotkey, setHotkey] = useState(() => getTagBindingKey(bindings ?? [], tag.id) ?? "");

	// Informational only: per-map bindings preempt these while this map is open,
	// and assigning steals the key from whichever tag held it.
	const globalConflicts = hotkey ? getConflicts("", hotkey) : [];
	const holder = hotkey
		? (bindings ?? []).find(
				(b) => b.key === hotkey && !(b.action.type === "applyTag" && b.action.tagId === tag.id),
			)
		: undefined;
	const holderAction = holder?.action;
	const holderTag =
		holderAction?.type === "applyTag"
			? getVisibleTags().find((t) => t.id === holderAction.tagId)
			: undefined;

	const handleSave = () => {
		const newName = name.trim() || tag.name;
		if (cascade && cascadeOn && newName !== tag.name) {
			const {
				tagRenames,
				virtualTags: nextVT,
				aliases: nextAliases,
			} = cascadeRename(tag.name, newName, cascade.tags, cascade.virtualTags, aliases);
			commit(
				tagRenames.map((r) => ({
					id: r.id,
					patch: r.id === tag.id ? { name: r.name, color: hexValue } : { name: r.name },
				})),
			);
			cascade.setVirtualTags(nextVT);
			setAliases(nextAliases);
			cascade.onRenamed(tag.name, newName);
		} else {
			commit([{ id: tag.id, patch: { name: newName, color: hexValue } }]);
			if (newName !== tag.name) {
				const synced = syncAliasSegments(aliases, [{ id: tag.id, oldName: tag.name, newName }]);
				if (synced) setAliases(synced);
			}
		}
		const cur = bindings ?? [];
		if ((getTagBindingKey(cur, tag.id) ?? "") !== hotkey) {
			setBindings(withTagKeyBinding(cur, tag.id, hotkey));
		}
		onClose();
	};

	const handleDelete = () => {
		deleteTags([tag.id]);
		onClose();
	};

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent title={t("Edit tag")}>
				<form
					className="edit-tag-modal"
					onSubmit={(e) => {
						e.preventDefault();
						handleSave();
					}}
				>
					<div className="edit-tag-modal__name">
						{t("Rename:")}{" "}
						<TextInput
							type="text"
							value={name}
							onChange={(e) => setName(e.target.value)}
							autoFocus
						/>
						{cascade && (
							<label className="edit-tag-modal__cascade">
								<Checkbox checked={cascadeOn} onChange={(e) => setCascadeOn(e.target.checked)} />
								{t(
									{ one: "Rename {count} tag inside", other: "Rename {count} tags inside" },
									{
										n: cascade.descendantCount,
										...{
											count: fmt.format(cascade.descendantCount),
										},
									},
								)}
							</label>
						)}
					</div>
					<div className="edit-tag-modal__color">
						<span>{t("Color:")}</span>
						<HexColorInput
							className="text-input hex-color"
							prefixed
							color={color}
							onChange={setColor}
						/>
						<HexColorPicker
							className="edit-tag-modal__color-picker"
							style={{ width: "100%" }}
							color={color}
							onChange={setColor}
						/>
						{cascade && cascade.descendantCount > 0 && (
							<Button
								className="edit-tag-modal__apply-color"
								onClick={() => {
									cascade.onApplyColor(hexValue);
									onClose();
								}}
							>
								{t(
									{ one: "Apply to {count} tag inside", other: "Apply to {count} tags inside" },
									{
										n: cascade.descendantCount,
										...{
											count: fmt.format(cascade.descendantCount),
										},
									},
								)}
							</Button>
						)}
					</div>
					<div className="edit-tag-modal__hotkey">
						<span>{t("Hotkey:")}</span>
						<HotkeyInput value={hotkey} onChange={setHotkey} />
						<Button disabled={!hotkey} onClick={() => setHotkey("")}>
							{t("Clear")}
						</Button>
						{(holderTag || globalConflicts.length > 0) && (
							<p className="edit-tag-modal__hotkey-note">
								{holderTag && <>{t('Takes the key from "{name}".', { name: holderTag.name })} </>}
								{globalConflicts.length > 0 && (
									<>
										{t('Overrides "{label}" while this map is open.', {
											label: globalConflicts[0].label,
										})}
									</>
								)}
							</p>
						)}
					</div>
					<div className="edit-tag-modal__actions">
						<Button variant="destructive" onClick={handleDelete} data-qa="tag-delete">
							{t("Delete")}
						</Button>
						<Button variant="primary" type="submit" data-qa="tag-save">
							{t("Save")}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Color editor for a virtual tag-tree node (a folder path with no underlying tag).
 *  Persists to `MapSettings.virtualTags`; Reset clears the override back to inherited. */
function VirtualTagDialog({
	path,
	color,
	descendantCount,
	onClose,
	onSave,
	onApplyColor,
	onReset,
}: {
	path: string;
	color: string | null;
	descendantCount: number;
	onClose: () => void;
	onSave: (color: string, newSegment: string) => void;
	onApplyColor: (color: string) => void;
	onReset: () => void;
}) {
	const { t } = useT();
	const [picked, setPicked] = useState(color ?? "#888888");
	const hexValue = picked;
	const segment = path.split("/").pop() || path;
	const [name, setName] = useState(segment);

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent title={t('Edit folder "{name}"', { name: segment })}>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						onSave(hexValue, name.trim() || segment);
					}}
					style={{ display: "flex", flexDirection: "column", gap: "0.5rem", paddingTop: "2px" }}
				>
					<div className="edit-tag-modal__name">
						{t("Rename:")}{" "}
						<TextInput
							type="text"
							value={name}
							onChange={(e) => setName(e.target.value)}
							autoFocus
						/>
					</div>
					<div className="edit-tag-modal__color">
						<span>{t("Color:")}</span>
						<HexColorInput
							className="text-input hex-color"
							prefixed
							color={picked}
							onChange={setPicked}
						/>
						<HexColorPicker
							className="edit-tag-modal__color-picker"
							style={{ width: "100%" }}
							color={picked}
							onChange={setPicked}
						/>
						{descendantCount > 0 && (
							<Button
								className="edit-tag-modal__apply-color"
								onClick={() => onApplyColor(hexValue)}
							>
								{t(
									{ one: "Apply to {count} tag inside", other: "Apply to {count} tags inside" },
									{
										n: descendantCount,
										...{
											count: fmt.format(descendantCount),
										},
									},
								)}
							</Button>
						)}
					</div>
					<div className="edit-tag-modal__actions">
						<Button variant="destructive" onClick={onReset} disabled={color == null}>
							{t("Reset")}
						</Button>
						<Button variant="primary" type="submit">
							{t("Save")}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Create a tag from the Tags section (name only; color is auto-assigned). */
function NewTagDialog({
	tags,
	onClose,
	onSave,
}: {
	tags: Tag[];
	onClose: () => void;
	onSave: (name: string) => void | Promise<void>;
}) {
	const { t } = useT();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);

	const trimmed = name
		.trim()
		.replace(/^\/+|\/+$/g, "")
		.replace(/\/{2,}/g, "/");
	const collision = !!trimmed && tags.some((x) => x.name.toLowerCase() === trimmed.toLowerCase());

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent title={t("Create virtual tag")}>
				<form
					onSubmit={async (e) => {
						e.preventDefault();
						if (!trimmed || collision || busy) return;
						setBusy(true);
						try {
							await onSave(trimmed);
						} finally {
							setBusy(false);
						}
					}}
					style={{ display: "flex", flexDirection: "column", gap: "0.75rem", paddingTop: "0.5rem" }}
				>
					<div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
						<TextInput
							type="text"
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={t("Tag name...")}
							autoFocus
						/>
						<span
							style={{
								fontSize: "0.85em",
								minHeight: "1.25em",
								lineHeight: "1.25em",
								color: "var(--destructive)",
							}}
						>
							{collision ? t('"{path}" already exists in the tree', { path: trimmed }) : ""}
						</span>
					</div>
					<div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
						<Button onClick={onClose}>{t("Cancel")}</Button>
						<Button variant="primary" type="submit" disabled={!trimmed || collision || busy}>
							{t("Create")}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Create a declared empty folder: a `MapSettings.virtualTags` entry whose path no tag
 *  passes through. buildTagTree seeds a folder node for it, so it persists until deleted.
 *  Slashes in the name create the whole chain at once. */
function NewFolderDialog({
	parentPath,
	tags,
	virtualTags,
	aliases,
	onClose,
	onSave,
}: {
	parentPath: string;
	tags: Tag[];
	virtualTags: Record<string, VirtualTag>;
	aliases: Record<string, number>;
	onClose: () => void;
	onSave: (path: string) => void;
}) {
	const { t } = useT();
	const [name, setName] = useState("");

	// A new folder must claim a free slot.
	const occupied = useMemo(
		() => collectOccupiedPaths(tags, aliases, virtualTags),
		[tags, aliases, virtualTags],
	);

	const segment = name
		.trim()
		.replace(/^\/+|\/+$/g, "")
		.replace(/\/{2,}/g, "/");
	const path = segment ? (parentPath ? `${parentPath}/${segment}` : segment) : "";
	const collision = !!path && occupied.has(path);

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				title={parentPath ? t('New folder in "{parent}"', { parent: parentPath }) : t("New folder")}
			>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						if (path && !collision) onSave(path);
					}}
					style={{ display: "flex", flexDirection: "column", gap: "0.75rem", paddingTop: "0.5rem" }}
				>
					<div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
						<TextInput
							type="text"
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={t("Folder name")}
							autoFocus
						/>
						<span
							style={{
								fontSize: "0.85em",
								minHeight: "1.25em",
								lineHeight: "1.25em",
								color: "var(--destructive)",
							}}
						>
							{collision ? t('"{path}" already exists in the tree', { path }) : ""}
						</span>
					</div>
					<div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
						<Button onClick={onClose}>{t("Cancel")}</Button>
						<Button variant="primary" type="submit" disabled={!path || collision}>
							{t("Create")}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Place an existing tag at a second tree location. The alias keeps the tag's leaf name;
 *  the user picks the target folder. Persists to `MapSettings.aliases` (path -> tag id). */
function AddAliasDialog({
	tag,
	tags,
	virtualTags,
	aliases,
	onClose,
	onSave,
}: {
	tag: { id: number; name: string };
	tags: Tag[];
	virtualTags: Record<string, VirtualTag>;
	aliases: Record<string, number>;
	onClose: () => void;
	onSave: (aliasPath: string) => void;
}) {
	const { t } = useT();
	const [folder, setFolder] = useState("");
	const segment = tag.name.split("/").pop() || tag.name;

	// The alias slot must be free.
	const occupied = useMemo(
		() => collectOccupiedPaths(tags, aliases, virtualTags),
		[tags, aliases, virtualTags],
	);

	// Folder paths the user can nest under: ancestors of tags + virtual/alias folder nodes.
	const folderSuggestions = useMemo(() => {
		const set = new Set<string>();
		const addAncestors = (path: string) => {
			const parts = path.split("/");
			let p = "";
			for (let i = 0; i < parts.length - 1; i++) {
				p = p ? `${p}/${parts[i]}` : parts[i];
				set.add(p);
			}
		};
		for (const t of tags) addAncestors(t.name);
		for (const k of Object.keys(virtualTags)) set.add(k);
		for (const k of Object.keys(aliases)) addAncestors(k);
		return [...set]
			.filter((p) => matches(folder, p))
			.sort()
			.slice(0, 50);
	}, [tags, virtualTags, aliases, folder]);

	const trimmed = folder.trim().replace(/^\/+|\/+$/g, "");
	const aliasPath = trimmed ? `${trimmed}/${segment}` : segment;
	const collision = occupied.has(aliasPath);

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent title={t('Alias "{name}"', { name: segment })}>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						if (!collision) onSave(aliasPath);
					}}
					style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
				>
					<div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
						<span style={{ fontSize: "0.85em", opacity: 0.7 }}>{t("Target folder")}</span>
						<SuggestInput
							value={folder}
							onChange={setFolder}
							suggestions={folderSuggestions}
							onPick={setFolder}
							renderItem={(p) => p}
							getKey={(p) => p}
							placeholder={t("e.g. Europe/France (blank = top level)")}
							portal
							autoFocus
							pickOnEnter={false}
						/>
						<span style={{ fontSize: "0.85em", opacity: 0.7 }}>
							{collision ? (
								<span style={{ color: "var(--destructive)" }}>
									{t('"{path}" already exists in the tree', { path: aliasPath })}
								</span>
							) : (
								t("Appears as {path}", { path: aliasPath })
							)}
						</span>
					</div>
					<div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
						<Button onClick={onClose}>{t("Cancel")}</Button>
						<Button variant="primary" type="submit" disabled={collision}>
							{t("Add alias")}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
