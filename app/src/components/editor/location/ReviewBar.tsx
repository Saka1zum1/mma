import { memo, useState } from "react";
import {
	useReviewSession,
	reviewIndex,
	isCurrentReviewed,
	cancelReview,
	reviewJump,
} from "@/lib/review/review";
import { Icon } from "@/components/primitives/Icon";
import { Tooltip } from "@/components/primitives/Tooltip";
import { TextInput } from "@/components/primitives/TextInput";
import { mdiClose } from "@mdi/js";
import { t } from "@/lib/i18n";
import { Trans } from "@/components/primitives/Trans";

/** Header shown above the pano during a review pass. Single point of review-UI in the
 *  preview; the rest of LocationPreview only calls reviewNext/Prev/Delete. */
export const ReviewBar = memo(function ReviewBar() {
	const s = useReviewSession();
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");
	if (!s) return null;

	const pos = reviewIndex(s) + 1;
	const reviewedHere = isCurrentReviewed(s);

	const commitJump = () => {
		const n = Number.parseInt(draft, 10);
		setEditing(false);
		if (!Number.isFinite(n)) return;
		void reviewJump(n - 1);
	};

	return (
		<div className="review-header">
			<span>
				{t("Reviewing")}{" "}
				{editing ? (
					<TextInput
						className="review-header__jump"
						type="number"
						min={1}
						max={s.order.length}
						value={draft}
						autoFocus
						aria-label={t("Jump to location")}
						onChange={(e) => setDraft(e.target.value)}
						onBlur={commitJump}
						onKeyDown={(e) => {
							if (e.key === "Enter") commitJump();
							if (e.key === "Escape") setEditing(false);
						}}
					/>
				) : (
					<button
						type="button"
						className="mono"
						style={{
							color: reviewedHere ? "var(--constructive)" : undefined,
							fontWeight: 600,
							background: "none",
							border: 0,
							padding: 0,
							cursor: "pointer",
						}}
						aria-label={t("Jump to location")}
						onClick={() => {
							setDraft(String(pos));
							setEditing(true);
						}}
					>
						{pos} / {s.order.length}
					</button>
				)}{" "}
				&middot;{" "}
				<Trans msg="{count} reviewed" count={<span className="mono">{s.reviewed.length}</span>} />
			</span>
			<span style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
				<Tooltip content={t("Exit review")} side="bottom">
					<button
						className="icon-button"
						aria-label={t("Exit review")}
						onClick={cancelReview}
						data-qa="review-cancel"
					>
						<Icon path={mdiClose} size={16} />
					</button>
				</Tooltip>
			</span>
		</div>
	);
});
