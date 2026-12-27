import { useState } from "react";
import {
	mdiArrowLeftRight,
	mdiCalendarMonthOutline,
	mdiClockOutline,
	mdiCompassOutline,
	mdiDeleteOutline,
	mdiImageOffOutline,
	mdiStarOutline,
} from "@mdi/js";
import type { Location } from "@/bindings.gen";
import {
	useMapState,
	openDuplicateLocation,
	closeDuplicates,
	removeLocations,
	refreshDuplicates,
	mergeDuplicateGroup,
	rankDuplicates,
} from "@/store/useMapStore";
import { subscribe } from "@/lib/events";
import { svThumbnailUrl, resolvePano } from "@/lib/sv/lookup";
import { TagPill } from "@/components/primitives/TagPill";
import { Button } from "@/components/primitives/Button";
import { IconButton } from "@/components/primitives/IconButton";
import { Icon } from "@/components/primitives/Icon";
import { Tooltip } from "@/components/primitives/Tooltip";
import { Trans } from "@/components/primitives/Trans";
import { useAsyncSticky } from "@/lib/hooks/useAsync";
import { distMeters } from "@/lib/geo/geo";
import { fmt, formatDistance, locDate, shortDateFmt } from "@/lib/util/format";
import { t } from "@/lib/i18n";
import { useSetting } from "@/store/settings";
import { useEffect } from "react";

function Fact({ icon, label, children }: { icon: string; label: string; children: string }) {
	return (
		<Tooltip content={label}>
			<li className="duplicates__fact">
				<Icon path={icon} size={14} />
				<span className="mono">{children}</span>
			</li>
		</Tooltip>
	);
}

function Member({
	location,
	kept,
	score,
	tags,
	onMerge,
}: {
	location: Location;
	kept: Location | undefined;
	score: number | null | undefined;
	tags: Record<number, { name: string; color: string }>;
	onMerge: () => void;
}) {
	const pano = useAsyncSticky(
		() => resolvePano(location),
		[location.panoId, location.flags, location.lat, location.lng],
	);
	const [failed, setFailed] = useState<string | null>(null);
	const shown = pano;
	const isKept = location.id === kept?.id;
	const thumbId = shown?.pano?.location?.pano ?? location.panoId;
	const imageDate =
		(location.extra as { imageDate?: string } | null | undefined)?.imageDate ?? "-";

	return (
		<li className="duplicates__member">
			<button
				className="duplicates__view"
				aria-label={t("Open")}
				onClick={() => openDuplicateLocation(location)}
			>
				{thumbId && thumbId !== failed ? (
					<img
						src={svThumbnailUrl(thumbId, location.heading)}
						alt=""
						onError={() => setFailed(thumbId)}
					/>
				) : (
					<Icon path={mdiImageOffOutline} />
				)}
			</button>
			<div className="duplicates__tags">
				{location.tags.length > 0 ? (
					location.tags.map((id) => {
						const tag = tags[id];
						return tag && <TagPill key={id} small color={tag.color} label={tag.name} />;
					})
				) : (
					<span className="text-muted">{t("No tags")}</span>
				)}
			</div>
			<ul className="duplicates__facts">
				<Fact icon={mdiCalendarMonthOutline} label={t("Image date")}>
					{imageDate}
				</Fact>
				<Fact icon={mdiCompassOutline} label={t("Heading")}>
					{`${Math.round(location.heading)}°`}
				</Fact>
				{kept && !isKept && (
					<Fact icon={mdiArrowLeftRight} label={t("Distance from the one a merge keeps")}>
						{formatDistance(distMeters(location, kept), 1)}
					</Fact>
				)}
				<Fact icon={mdiClockOutline} label={t("Added")}>
					{shortDateFmt.format(locDate(location.createdAt))}
				</Fact>
				{score != null && (
					<Fact icon={mdiStarOutline} label={t("Score")}>
						{fmt.format(score)}
					</Fact>
				)}
			</ul>
			<div className="duplicates__actions">
				<Tooltip
					content={
						isKept
							? t("A merge keeps this location by default")
							: t("Merge the others into this one, combining their tags")
					}
				>
					<Button variant={isKept ? "primary" : undefined} onClick={onMerge}>
						{t("Merge here")}
					</Button>
				</Tooltip>
				<IconButton
					icon={mdiDeleteOutline}
					size={18}
					label={t("Delete location")}
					onClick={() => void removeLocations(new Set([location.id]))}
				/>
			</div>
		</li>
	);
}

/** The duplicates pane: the locations at one spot, the one a merge keeps marked. */
export default function SameLocation() {
	const locations = useMapState((s) => s.duplicateLocations);
	const score = useMapState((s) => s.map?.meta.settings.duplicateScore ?? null);
	const tags = useMapState((s) => s.tags);
	useSetting("units");
	useEffect(() => subscribe("store:changed", () => void refreshDuplicates()), []);
	const ids = locations.map((l) => l.id);
	const ranking =
		useAsyncSticky(() => rankDuplicates(ids, score), [locations, score]) ?? [];
	const kept = locations.find((l) => l.id === ranking[0]?.id);
	const scores = new Map(ranking.map((ranked) => [ranked.id, ranked.score]));
	return (
		<section className="duplicates">
			<h2>
				<Trans
					msg={{ one: "{count} location", other: "{count} locations" }}
					n={locations.length}
					count={<span className="mono">{locations.length}</span>}
				/>
			</h2>
			<ul className="duplicates__list">
				{locations.map((location) => (
					<Member
						key={location.id}
						location={location}
						kept={kept}
						score={scores.get(location.id)}
						tags={tags}
						onMerge={() => void mergeDuplicateGroup(ids, location.id)}
					/>
				))}
			</ul>
			<div className="duplicates__footer">
				<Button onClick={closeDuplicates}>{t("Cancel")}</Button>
			</div>
		</section>
	);
}
