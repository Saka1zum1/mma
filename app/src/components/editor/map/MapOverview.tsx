import { useState } from "react";
import { NSelect } from "@/components/primitives/NSelect";
import {
	useMapState,
	getMapState,
	addTagToLocations,
	createTags,
	addSelections,
	getVisibleTags,
	getActiveSelections,
	selectRandomFromSelection,
	selectSpacedFromSelection,
	currentSelection,
} from "@/store/useMapStore";
import { buildSelection } from "@/store/selections";
import { toast } from "@/lib/util/toast";
import { sortTagsByMode } from "@/lib/util/util";
import { SuggestInput } from "@/components/primitives/SuggestInput";
import { useSetting } from "@/store/settings";

import type { Tag } from "@/bindings.gen";
import { TagManager } from "@/components/editor/tags/TagManager";
import { FilterForm, useExtraFieldKeys } from "@/components/editor/map/FilterBuilder";
import { ApplyFieldAsTagsDialog } from "@/components/editor/tags/ApplyFieldAsTagsDialog";
import { TagFindReplaceDialog } from "@/components/editor/tags/TagFindReplaceDialog";
import { MergeDuplicatesModal } from "@/components/dialogs/MergeDuplicatesModal";
import { ReviewSessionsModal } from "@/components/dialogs/ReviewSessions";
import { beginReview } from "@/lib/review/review";
import { ToolBlock } from "@/components/primitives/ToolBlock";
import { Button } from "@/components/primitives/Button";
import { Checkbox } from "@/components/primitives/Checkbox";
import { ExprInput, exprReady, useExprProblem } from "@/components/primitives/ExprInput";
import { fieldExpr } from "@/store/expr";
import { TextInput } from "@/components/primitives/TextInput";
import { PluginToolbar } from "@/plugins/PluginPanels";
import { fmt, formatDistance, distanceUnit } from "@/lib/util/format";
import { useDialog, useDialogState, openDialog } from "@/store/dialogBus";
import { SelectionRow } from "./SelectionRow";
import { PinnedToolbar } from "./PinnedToolbar";
import { ExpandSvLinksButton } from "./ExpandSvLinksButton";
import { SetSelectionViewButton, SetSelectionViewDialog } from "./SetSelectionViewButton";
import { SaveSelectionsDialog, ApplySavedSelectionDialog } from "./SavedSelectionDialogs";
import { t } from "@/lib/i18n";
import { search } from "@/lib/search";
import { Trans } from "@/components/primitives/Trans";

/** Opt-in "run this pick once per active selection" switch, shown only when there are
 *  enough selections for it to mean anything. */
function PerSelectionToggle({
	value,
	onChange,
}: {
	value: boolean;
	onChange: (v: boolean) => void;
}) {
	const count = useMapState(() => getActiveSelections().length);
	if (count < 2) return null;
	return (
		<label className="selection-manager__inline-option">
			<Checkbox checked={value} onChange={(e) => onChange(e.target.checked)} />
			{t("from each of {n} selections", { n: count })}
		</label>
	);
}

function RandomPickPanel() {
	const [value, setValue] = useState("");
	const [perSelection, setPerSelection] = useState(false);
	const total = useMapState((s) => s.selectedLocationIds).size;
	const parsed = Math.floor(Number(value));
	const valid = value.trim() !== "" && Number.isFinite(parsed) && parsed > 0;
	const count = valid ? (perSelection ? parsed : Math.min(parsed, total)) : 0;
	return (
		<form
			className="selection-manager__inline-form"
			onSubmit={(e) => {
				e.preventDefault();
				if (!valid) return;
				selectRandomFromSelection(count, perSelection)
					.then((picked) => {
						if (picked === 0) return;
						toast(
							perSelection
								? t(
										{
											one: "Selected {n} random location from each selection",
											other: "Selected {n} random locations from each selection",
										},
										{ n: picked },
									)
								: t(
										{
											one: "Selected {n} random location",
											other: "Selected {n} random locations",
										},
										{ n: picked },
									),
						);
					})
					.catch((err) => toast(String(err)));
			}}
		>
			<TextInput
				type="number"
				min={1}
				style={{ width: "7rem" }}
				placeholder={t("Count")}
				value={value}
				onChange={(e) => setValue(e.target.value)}
			/>
			<span style={{ opacity: 0.6 }}>{t("of {total}", { total: fmt.format(total) })}</span>
			<PerSelectionToggle value={perSelection} onChange={setPerSelection} />
			<Button type="submit" disabled={!valid}>
				{t("Pick")}
			</Button>
		</form>
	);
}

function SpacedPickPanel() {
	const [mode, setMode] = useState<"count" | "distance">("count");
	const [value, setValue] = useState("");
	const [perSelection, setPerSelection] = useState(false);
	const total = useMapState((s) => s.selectedLocationIds).size;
	useSetting("units");
	const unit = distanceUnit("m");
	const parsed = Number(value);
	const valid = value.trim() !== "" && Number.isFinite(parsed) && parsed > 0;
	const stored = mode === "distance" ? unit.fromDisplay(parsed) : Math.floor(parsed);

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (!valid) return;
		const count = perSelection ? Math.floor(stored) : Math.min(Math.floor(stored), total);
		const opts = mode === "count" ? { count } : { minDistanceM: stored };
		selectSpacedFromSelection(opts, perSelection)
			.then(({ picked, distanceM }) => {
				if (picked === 0) return;
				const base = perSelection
					? t(
							{
								one: "Selected {n} location from each selection",
								other: "Selected {n} locations from each selection",
							},
							{ n: picked },
						)
					: t({ one: "Selected {n} location", other: "Selected {n} locations" }, { n: picked });
				const spacing =
					distanceM > 0
						? t(", at least {distance} apart", { distance: formatDistance(distanceM) })
						: "";
				toast(base + spacing);
			})
			.catch((err) => toast(String(err)));
	};

	return (
		<form className="selection-manager__inline-form" onSubmit={handleSubmit}>
			<NSelect value={mode} onChange={(e) => setMode(e.target.value as "count" | "distance")}>
				<option value="count">{t("Count")}</option>
				<option value="distance">{t("Min distance ({unit})", { unit: unit.label })}</option>
			</NSelect>
			<TextInput
				type="number"
				min={mode === "count" ? 1 : 0}
				step={mode === "count" ? 1 : "any"}
				style={{ width: "7rem" }}
				placeholder={mode === "count" ? t("Count") : unit.label}
				value={value}
				onChange={(e) => setValue(e.target.value)}
			/>
			{mode === "count" && (
				<span style={{ opacity: 0.6 }}>{t("of {total}", { total: fmt.format(total) })}</span>
			)}
			<PerSelectionToggle value={perSelection} onChange={setPerSelection} />
			<Button type="submit" disabled={!valid}>
				{t("Pick")}
			</Button>
		</form>
	);
}

function RankedPanel({
	field: fieldProp,
	setField,
	count,
	setCount,
	ascending,
	setAscending,
}: {
	field: string;
	setField: (v: string) => void;
	count: number;
	setCount: (v: number) => void;
	ascending: boolean;
	setAscending: (v: boolean) => void;
}) {
	const fields = useExtraFieldKeys();
	const field = fieldProp || fields[0]?.key || "";
	const [exprMode, setExprMode] = useState(false);
	const problem = useExprProblem(field);
	return (
		<form
			className="selection-manager__inline-form"
			onSubmit={(e) => {
				e.preventDefault();
				if (!field || count < 1) return;
				if (exprMode && !exprReady(problem)) return;
				addSelections([
					{
						type: "Ranked",
						selection: exprMode
							? null
							: buildSelection({ type: "Filter", field, op: "has", value: true }),
						expr: exprMode ? field : fieldExpr(field),
						k: count,
						ascending,
					},
				]);
			}}
		>
			{exprMode ? (
				<ExprInput value={field} onChange={setField} problem={problem} />
			) : (
			<NSelect value={field} onChange={(e) => setField(e.target.value)}>
				{fields.map((f) => (
					<option key={f.key} value={f.key}>
						{t(f.label)}
					</option>
				))}
			</NSelect>
			)}
			<label style={{ display: "flex", alignItems: "center", gap: 4 }}>
				<Checkbox checked={exprMode} onChange={(e) => setExprMode(e.target.checked)} />
				{t("Expression")}
			</label>
			<NSelect
				value={ascending ? "bottom" : "top"}
				onChange={(e) => setAscending(e.target.value === "bottom")}
			>
				<option value="top">{t("Top")}</option>
				<option value="bottom">{t("Bottom")}</option>
			</NSelect>
			<TextInput
				type="number"
				min={1}
				style={{ width: "5rem" }}
				value={count}
				onChange={(e) => setCount(Math.max(1, Number(e.target.value)))}
			/>
			<Button type="submit" disabled={!field}>
				{t("Select")}
			</Button>
		</form>
	);
}

function SelectedCount({ className }: { className?: string }) {
	const total = useMapState((s) => s.selectedLocationIds.size);
	return (
		<span className={className}>
			<Trans msg="{count} selected" count={<span className="mono">{fmt.format(total)}</span>} />
		</span>
	);
}

function SelectionList() {
	const selections = useMapState((s) => s.selections);
	if (selections.length === 0) return null;
	return (
		<div className="selection-manager__selections">
			{selections.map((sel) => (
				<SelectionRow key={sel.key} selection={sel} />
			))}
		</div>
	);
}

function BulkTagForm() {
	const [bulkTagInput, setBulkTagInput] = useState("");
	const hasSelection = useMapState((s) => s.selectedLocationIds.size > 0);
	const visibleTags = useMapState(getVisibleTags);
	const tagCounts = useMapState((s) => s.tagCounts);
	const tagSortMode = useSetting("tagSortMode");

	const handleBulkAddTag = async (e: React.FormEvent) => {
		e.preventDefault();
		const name = bulkTagInput.trim();
		const selected = getMapState().selectedLocationIds;
		if (!name || selected.size === 0) return;
		await createTags([name], currentSelection());
		setBulkTagInput("");
	};

	const bulkSuggestions = search(
		sortTagsByMode(visibleTags, tagSortMode, tagCounts),
		bulkTagInput,
		(t) => [t.name],
	).slice(0, 15);

	const handleBulkPick = (t: Tag) => {
		const selected = getMapState().selectedLocationIds;
		if (selected.size === 0) return;
		addTagToLocations(t.id, [...selected]);
		setBulkTagInput("");
	};

	return (
		<form className="selection-manager__bulk-tag" onSubmit={handleBulkAddTag}>
			<span className="tag-input">
				<button type="submit" className="button tag-input__button" disabled={!hasSelection}>
					+
				</button>
				<SuggestInput
					containerClassName="tag-input__suggest"
					inputClassName="tag-input__value"
					placeholder={t("Bulk-add tag...")}
					disabled={!hasSelection}
					value={bulkTagInput}
					onChange={setBulkTagInput}
					suggestions={bulkSuggestions}
					getKey={(t) => t.id}
					onPick={handleBulkPick}
					renderItem={(t) => t.name}
					pickOnEnter={false}
					listStyle={{ top: "100%", right: 0, zIndex: 10 }}
				/>
			</span>
		</form>
	);
}

export function MapOverview({ hidden }: { hidden?: boolean }) {
	const map = useMapState((s) => s.map);
	const [selectionsCollapsed, setSelectionsCollapsed] = useState(false);
	const [dupDistance, setDupDistance] = useState(1);
	const [rankField, setRankField] = useState("");
	const [rankCount, setRankCount] = useState(10);
	const [rankAscending, setRankAscending] = useState(false);
	const [showTagFindReplace, setShowTagFindReplace] = useDialogState("tag-find-replace");
	const [showMergeDuplicates, setShowMergeDuplicates] = useDialogState("merge-duplicates");
	const [showReviews, setShowReviews] = useDialogState("review-sessions");
	const [showApplyFieldAsTags, setShowApplyFieldAsTags] = useDialogState("apply-field-as-tags");
	const [showSaveSelections, setShowSaveSelections] = useDialogState("save-selections");
	const [showApplySaved, setShowApplySaved] = useDialogState("apply-saved-selection");
	const [showSetView, setShowSetView] = useDialogState("set-selection-view");
	const [saveSelName, setSaveSelName] = useState("");

	useDialog("review-selected", () => {
		const { selectedLocationIds, selections } = getMapState();
		if (selectedLocationIds.size === 0) return;
		const source = selections.length === 1 ? selections[0] : undefined;
		beginReview(Array.from(selectedLocationIds), source);
	});

	if (!map) return null;

	return (
		<section className="map-overview" hidden={hidden}>
			<TagManager />

			<ToolBlock
				className="selection-manager"
				title={t("Selections")}
				isCollapsed={selectionsCollapsed}
				onCollapse={setSelectionsCollapsed}
				collapsedAddons={<SelectedCount />}
				addons={
					<>
						<SelectedCount className="selection-manager__count" />
						<span className="selection-manager__space" />
						<PluginToolbar />
						<Button onClick={() => openDialog("command-palette")}>{t("Commands...")}</Button>
					</>
				}
			>
				<SelectionList />

				<PinnedToolbar
					left={<SetSelectionViewButton onOpen={() => setShowSetView(true)} />}
					insertAfter={{ commandId: "bulk-enrich", node: <ExpandSvLinksButton /> }}
					right={<BulkTagForm />}
					panels={{
						"select-random": {
							render: () => <RandomPickPanel />,
						},
						"select-spaced": {
							render: () => <SpacedPickPanel />,
						},
						"find-duplicates": {
							render: () => (
								<form
									className="selection-manager__inline-form"
									onSubmit={(e) => {
										e.preventDefault();
										addSelections([{ type: "Duplicates", distance: dupDistance }]);
									}}
								>
									<label>
										{t("Distance (m):")}{" "}
										<TextInput
											type="number"
											min="0"
											style={{ width: "5rem" }}
											value={dupDistance}
											onChange={(e) => setDupDistance(Number(e.target.value))}
										/>
									</label>
									<Button type="submit">{t("Find")}</Button>
									<Button onClick={() => setShowMergeDuplicates(true)}>{t("Merge")}</Button>
								</form>
							),
						},
						"filter-by-metadata": {
							render: () => (
								<FilterForm
									persistKey={map.meta.id}
									submitLabel={t("Add filter")}
									onSubmit={(field, op, value, value2, tzLocal) => {
										addSelections([{ type: "Filter", field, op, value, value2, tzLocal }]);
									}}
									onSubmitExpr={(expr) => addSelections([{ type: "Where", expr }])}
								/>
							),
						},
						"top-k": {
							render: () => (
								<RankedPanel
									field={rankField}
									setField={setRankField}
									count={rankCount}
									setCount={setRankCount}
									ascending={rankAscending}
									setAscending={setRankAscending}
								/>
							),
						},
					}}
				/>
			</ToolBlock>

			{showTagFindReplace && <TagFindReplaceDialog open onOpenChange={setShowTagFindReplace} />}
			{showApplyFieldAsTags && (
				<ApplyFieldAsTagsDialog open onOpenChange={setShowApplyFieldAsTags} />
			)}
			{showMergeDuplicates && (
				<MergeDuplicatesModal open onOpenChange={setShowMergeDuplicates} distance={dupDistance} />
			)}
			{showReviews && <ReviewSessionsModal open onOpenChange={setShowReviews} />}

			{showSaveSelections && (
				<SaveSelectionsDialog
					open
					onOpenChange={setShowSaveSelections}
					name={saveSelName}
					onNameChange={setSaveSelName}
				/>
			)}
			{showApplySaved && <ApplySavedSelectionDialog open onOpenChange={setShowApplySaved} />}
			{showSetView && <SetSelectionViewDialog onClose={() => setShowSetView(false)} />}
		</section>
	);
}
