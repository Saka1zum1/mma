import type { ReactNode } from "react";
import {
	CompassControl,
	CompassTape as CompassTapeView,
} from "@/components/editor/location/PanoControls";
import { usePano } from "./panoHost";

export function Compass() {
	const panorama = usePano().panorama();
	if (!panorama) return null;
	return <CompassControl panorama={panorama} />;
}

export function CompassTape() {
	const panorama = usePano().panorama();
	if (!panorama) return null;
	return <CompassTapeView panorama={panorama} />;
}

export function EntryCard({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
	return (
		<li
			className="entry-list__card"
			style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}
		>
			<div style={{ minWidth: 0, flex: 1 }}>{children}</div>
			{actions && <div style={{ display: "flex", gap: "0.25rem" }}>{actions}</div>}
		</li>
	);
}

export function EntryList({ children }: { children: ReactNode }) {
	return (
		<ul
			className="entry-list"
			style={{
				listStyle: "none",
				margin: 0,
				padding: 0,
				display: "flex",
				flexDirection: "column",
				gap: "0.5rem",
			}}
		>
			{children}
		</ul>
	);
}
