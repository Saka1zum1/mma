import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { createPortal } from "react-dom";
import {
	mdiDeleteOutline,
	mdiEarth,
	mdiEyeOutline,
	mdiHistory,
	mdiPlay,
	mdiRestart,
} from "@mdi/js";
import { Icon } from "@/components/primitives/Icon";
import { Editor, pluginSetting, Store } from "./runtime";
import { EntryCard, EntryList } from "./ui";
import { Sidebar, Section, Field, SegmentedControl, EmptyState } from "@/components/primitives/Sidebar";
import { SelectorPicker } from "@/components/primitives/SelectorPicker";
import { Button } from "@/components/primitives/Button";
import {
	Dialog,
	DialogActions,
	DialogContent,
	type DialogProps,
} from "@/components/primitives/Dialog";
import { Slider } from "@/components/primitives/Slider";
import { NSelect } from "@/components/primitives/NSelect";
import { SwitchRow } from "@/components/primitives/SwitchRow";
import { TextInput } from "@/components/primitives/TextInput";
import { useSelectorPick } from "@/store/selectorPick";
import { useScoreMaxError } from "@/lib/geo/scoring";
import { toast } from "@/lib/util/toast";
import { dateTimeFmt, fmt, relativeTime } from "@/lib/util/format";
import { t } from "@/lib/i18n";
import {
	DEFAULT_CONFIG,
	drawRounds,
	formatElapsed,
	INFINITE_BATCH,
	hydrateSession,
	locate,
	movementLabels,
	pastTotal,
	reduce,
	toPastGame,
	type Game,
	type GameConfig,
	type GeocodeBackend,
	type MovementMode,
	type PastGame,
	type RoundMode,
	type Session,
	type StreakMode,
	type TimerMode,
	type View,
} from "./game";
import {
	appendHistory,
	clearHistory,
	getGlobalStreak,
	getHistory,
	getSavedGames,
	removeSavedGame,
	useStartingThumbnails,
	saveGame,
	setGlobalStreak,
} from "./storage";
import { RoundPlayer } from "./RoundPlayer";
import { Summary } from "./Summary";
import { StatsPage } from "./StatsPage";
import "./localguessr.css";
import { IconButton } from "@/components/primitives/IconButton";

function SavedGameCard({
	game,
	onResume,
	onDiscard,
}: {
	game: Game;
	onResume: (game: Game) => void;
	onDiscard: (game: Game) => void;
}) {
	const round =
		game.config.roundMode === "infinite"
			? `${game.index + 1}`
			: `${game.index + 1}/${game.locations.length}`;
	return (
		<EntryCard
			actions={
				<>
					<IconButton
						icon={mdiDeleteOutline}
						label={t("Discard")}
						onClick={() => onDiscard(game)}
					/>
					<IconButton icon={mdiPlay} label={t("Resume")} onClick={() => onResume(game)} />
				</>
			}
		>
			<div className="entry-list__name truncate">{t("Round {n}", { n: round })}</div>
			<div className="entry-list__meta">
				<span>{movementLabels()[game.config.movementMode]}</span>
				<span title={dateTimeFmt.format(game.roundStartedAt)}>
					{relativeTime(game.roundStartedAt / 1000)}
				</span>
			</div>
		</EntryCard>
	);
}

function PastGameCard({
	game,
	thumbnail,
	onOpen,
	onReplay,
}: {
	game: PastGame;
	thumbnail: string | null | undefined;
	onOpen: (game: PastGame) => void;
	onReplay: (game: PastGame) => void;
}) {
	return (
		<EntryCard
			actions={
				<>
					<IconButton
						icon={mdiEyeOutline}
						label={t("Open summary")}
						onClick={() => onOpen(game)}
					/>
					<IconButton
						icon={mdiRestart}
						label={t("Play again with these rules")}
						onClick={() => onReplay(game)}
					/>
				</>
			}
		>
			{thumbnail && (
				<img className="lg-row-thumb" src={`data:image/jpeg;base64,${thumbnail}`} alt="" />
			)}
			<div className="entry-list__name truncate">{fmt.format(pastTotal(game))}</div>
			<div className="entry-list__meta">
				<span>{t("{n} rounds", { n: game.rounds.length })}</span>
				<span>{movementLabels()[game.config.movementMode]}</span>
				<span>{formatElapsed(game.rounds.reduce((sum, r) => sum + r.elapsedMs, 0))}</span>
				<span title={dateTimeFmt.format(game.finishedAt)}>
					{relativeTime(game.finishedAt / 1000)}
				</span>
			</div>
		</EntryCard>
	);
}

function PastGamesModal({
	open,
	onOpenChange,
	history,
	onOpen,
	onReplay,
	onClear,
}: DialogProps & {
	history: PastGame[];
	onOpen: (game: PastGame) => void;
	onReplay: (game: PastGame) => void;
	onClear: () => void;
}) {
	const [tab, setTab] = useState<"games" | "stats">("games");
	const mapId = history[0]?.mapId ?? "";
	const starts = history.flatMap((g) =>
		g.rounds[0] ? [{ locationId: g.rounds[0].location.id, startedAt: g.startedAt }] : [],
	);
	const thumbnails = useStartingThumbnails(mapId, starts);
	const thumbnailByStart = new Map(starts.map((s, i) => [s.startedAt, thumbnails[i]]));
	const findGame = (s: { mapId: string; startedAt: number }) =>
		history.find((g) => g.mapId === s.mapId && g.startedAt === s.startedAt);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent title={t("Past games")} className="lg-history" size="lg">
				<SegmentedControl
					className="lg-history__tabs"
					value={tab}
					onChange={setTab}
					options={[
						{ value: "games", label: t("Games") },
						{ value: "stats", label: t("Stats") },
					]}
				/>
				{tab === "stats" ? (
					<StatsPage
						mapId={mapId}
						onBack={() => setTab("games")}
						onOpenSummary={(s) => {
							const game = findGame(s);
							if (game) onOpen(game);
						}}
						onReplayRules={(s) => {
							const game = findGame(s);
							if (game) onReplay(game);
						}}
					/>
				) : (
					<>
						<EntryList>
							{history.map((g) => (
								<PastGameCard
									key={g.startedAt}
									game={g}
									thumbnail={thumbnailByStart.get(g.startedAt)}
									onOpen={onOpen}
									onReplay={onReplay}
								/>
							))}
						</EntryList>
						<DialogActions
							destructive={{ label: t("Clear history"), confirm: true, onClick: onClear }}
							cancel={{ label: t("Close") }}
						/>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}

const configSetting = pluginSetting<GameConfig>("localguessr", "config", DEFAULT_CONFIG);
const showTagsSetting = pluginSetting("localguessr", "showTags", true);
const guessAvatarSetting = pluginSetting("localguessr", "guessAvatarUrl", "");

export function LocalGuessrSidebar({ onClose }: { onClose: () => void }) {
	const [stored, setStored] = configSetting.use();
	const config = useMemo<GameConfig>(() => ({ ...DEFAULT_CONFIG, ...stored }), [stored]);
	const [showTags, setShowTags] = showTagsSetting.use();
	const [guessAvatarUrl, setGuessAvatarUrl] = guessAvatarSetting.use();
	const map = Store.use((s) => s.map);
	const locationCount = Store.use((s) => s.locationCount);
	const maxError = useScoreMaxError();
	const picker = useSelectorPick();
	const [view, dispatch] = useReducer(reduce, { phase: "config" } as View);
	const [starting, setStarting] = useState(false);
	const [saved, setSaved] = useState<Game[]>([]);
	const [history, setHistory] = useState<PastGame[]>([]);
	const [past, setPast] = useState<Session | null>(null);
	const [showHistory, setShowHistory] = useState(false);
	const [restartedAt, setRestartedAt] = useState<number | null>(null);

	const patch = (p: Partial<GameConfig>) => setStored({ ...config, ...p });

	useEffect(() => {
		if (view.phase === "playing" || view.phase === "result") {
			saveGame(view.game);
			setGlobalStreak(view.game.config.streakMode, view.game.streak);
		} else if (view.phase === "summary") {
			removeSavedGame(view.session);
			appendHistory(toPastGame(view.session));
		}
	}, [view]);

	useEffect(() => {
		const inConfig = map != null && view.phase === "config";
		setHistory(inConfig ? getHistory(map.id) : []);
		setSaved(inConfig ? getSavedGames(map.id) : []);
	}, [map?.id, view.phase]);

	const exitGame = useCallback(() => dispatch({ type: "exit" }), []);

	const discardGame = useCallback((game: Game) => {
		removeSavedGame(game);
		setSaved(getSavedGames(game.mapId));
	}, []);

	const start = useCallback(
		async (rules: GameConfig = config) => {
			const current = Store.get().map;
			if (!current || starting) return;
			setStarting(true);
			try {
				const count = rules.roundMode === "classic" ? rules.rounds : INFINITE_BATCH;
				const locations = await drawRounds(picker.selector, count);
				if (locations.length === 0) {
					toast(t("No locations to play"));
					return;
				}
				dispatch({
					type: "start",
					game: {
						config: rules,
						mapId: current.id,
						mapName: current.name,
						maxError,
						locations,
						index: 0,
						results: [],
						streak: getGlobalStreak(rules.streakMode),
						startedAt: Date.now(),
						roundStartedAt: Date.now(),
					},
				});
			} finally {
				setStarting(false);
			}
		},
		[config, picker.selector, maxError, starting],
	);

	// Infinite mode draws a fresh batch when the current one runs out.
	const next = useCallback(() => {
		if (view.phase !== "result") return;
		const { game } = view;
		const exhausted = game.index + 1 >= game.locations.length;
		if (game.config.roundMode === "infinite" && exhausted) {
			void drawRounds(picker.selector, INFINITE_BATCH).then((locations) =>
				dispatch({ type: "next", locations }),
			);
			return;
		}
		dispatch({ type: "next" });
	}, [view, picker.selector]);

	const playAgain = useCallback(() => {
		setPast(null);
		void start();
	}, [start]);

	const restart = useCallback(() => {
		if (view.phase !== "playing" && view.phase !== "result") return;
		setRestartedAt(Date.now());
		removeSavedGame(view.game);
		void start(view.game.config);
	}, [view, start]);

	const openPast = useCallback(async (game: PastGame) => {
		const backend = game.config.geocodeBackend ?? "local";
		const session = await hydrateSession(game, (at) => locate(at, backend));
		setPast(session);
		setShowHistory(false);
	}, []);

	const replayPast = useCallback(
		(game: PastGame) => {
			setPast(null);
			setShowHistory(false);
			void start({ ...DEFAULT_CONFIG, ...game.config });
		},
		[start],
	);

	const clearPast = useCallback(() => {
		const mapId = Store.get().map?.id;
		if (mapId) clearHistory(mapId);
		setHistory([]);
		setShowHistory(false);
	}, []);

	const inspecting = Editor.use((s) => s.workArea) === "location";

	const content =
		view.phase === "playing" || view.phase === "result" ? (
			<RoundPlayer
				key={view.game.startedAt}
				game={view.game}
				showResult={view.phase === "result"}
				selector={picker.selector}
				onResult={(result) => dispatch({ type: "result", result })}
				onNext={next}
				onFinish={() => dispatch({ type: "finish" })}
				onExit={exitGame}
				onRestart={restart}
				inspecting={inspecting}
			/>
		) : view.phase === "summary" ? (
			<Summary session={view.session} onPlayAgain={playAgain} onBack={exitGame} />
		) : past ? (
			<Summary
				session={past}
				onPlayAgain={playAgain}
				onBack={() => {
					setPast(null);
					setShowHistory(true);
				}}
			/>
		) : null;

	const overlay =
		content &&
		createPortal(
			<div
				className="lg-overlay"
				role="dialog"
				aria-modal="true"
				hidden={inspecting}
				data-plugin-overlay={inspecting ? undefined : true}
			>
				{content}
				{restartedAt !== null && (
					<div key={restartedAt} className="lg-restart" onAnimationEnd={() => setRestartedAt(null)}>
						<Icon path={mdiRestart} size={18} />
						{t("New game")}
					</div>
				)}
			</div>,
			document.body,
		);

	return (
		<>
			<Sidebar
				title={t("LocalGuessr")}
				onBack={onClose}
				className="lg-sidebar"
				actions={
					history.length > 0 && (
						<IconButton
							icon={mdiHistory}
							label={t("Past games")}
							tooltipSide="bottom"
							onClick={() => setShowHistory(true)}
						/>
					)
				}
				footer={
					map && (
						<Button
							variant="primary"
							disabled={locationCount === 0 || starting}
							onClick={() => void start()}
						>
							{starting ? t("Starting...") : t("Play")}
						</Button>
					)
				}
			>
				{!map ? (
					<EmptyState icon={mdiEarth}>{t("Open a map to play")}</EmptyState>
				) : (
					<>
						<Section title={t("Map pool")}>
							<Field label={t("Current map")}>
								<div className="lg-sidebar__map-name">{map.name}</div>
							</Field>
							<Field label={t("Locations in pool")}>
								<div>{locationCount.toLocaleString()}</div>
							</Field>
							<Field label={t("Locations")}>
								<SelectorPicker ctl={picker} />
							</Field>
						</Section>

						<Section title={t("Game mode")}>
							<Field label={t("Movement")}>
								<SegmentedControl<MovementMode>
									value={config.movementMode}
									onChange={(movementMode) => patch({ movementMode })}
									options={[
										{ value: "moving", label: t("Moving") },
										{ value: "noMove", label: t("No Move") },
										{ value: "nmpz", label: t("NMPZ") },
									]}
								/>
							</Field>
							<Field label={t("Rounds")}>
								<SegmentedControl<RoundMode>
									value={config.roundMode}
									onChange={(roundMode) => patch({ roundMode })}
									options={[
										{ value: "classic", label: t("Classic") },
										{ value: "infinite", label: t("Infinite") },
									]}
								/>
							</Field>
							{config.roundMode === "classic" && (
								<Field label={t("Rounds ({n})", { n: String(config.rounds) })}>
									<Slider
										min={1}
										max={10}
										step={1}
										value={config.rounds}
										onChange={(e) => patch({ rounds: Number(e.target.value) })}
									/>
								</Field>
							)}
							<Field label={t("Tags")}>
								<SegmentedControl<"on" | "off">
									value={showTags ? "on" : "off"}
									onChange={(value) => setShowTags(value === "on")}
									options={[
										{ value: "on", label: t("Show on result") },
										{ value: "off", label: t("Hide") },
									]}
								/>
							</Field>
							<Field label={t("Guess pin avatar")}>
								<TextInput
									value={guessAvatarUrl}
									placeholder={t("Image URL (optional)")}
									onChange={(e) => setGuessAvatarUrl(e.target.value.trim())}
								/>
								<p className="lg-sidebar__help">
									{t("Shown on the guess pin. Leave blank for the default figure.")}
								</p>
							</Field>
						</Section>

						<Section title={t("Timer")} collapsible>
							<Field label={t("Timer mode")}>
								<NSelect
									value={config.timerMode}
									onChange={(e) => patch({ timerMode: e.target.value as TimerMode })}
								>
									<option value="off">{t("Off")}</option>
									<option value="countdown">{t("Countdown")}</option>
									<option value="countup">{t("Count up")}</option>
								</NSelect>
							</Field>
							{config.timerMode === "countdown" && (
								<Field label={t("Time limit ({n}s)", { n: String(config.timeLimit) })}>
									<Slider
										min={5}
										max={300}
										step={5}
										value={config.timeLimit}
										onChange={(e) =>
											patch({ timeLimit: Math.max(5, Number(e.target.value)) })
										}
									/>
								</Field>
							)}
						</Section>

						<Section title={t("Learnable Meta")} collapsible>
							<SwitchRow
								className="lg-sidebar__switch"
								checked={config.learnableMeta}
								onChange={(learnableMeta) => patch({ learnableMeta })}
								label={t("Show clues after each round")}
							/>
							{config.learnableMeta && (
								<Field label={t("Map ID")}>
									<TextInput
										value={config.learnableMapId}
										placeholder={t("GeoGuessr map ID")}
										onChange={(e) =>
											patch({ learnableMapId: e.target.value.trim() })
										}
									/>
									<p className="lg-sidebar__help">
										{t("Clues load for panoramas that belong to this Learnable Meta map.")}
									</p>
								</Field>
							)}
						</Section>

						<Section title={t("Streak")} collapsible>
							<Field label={t("Streak mode")}>
								<NSelect
									value={config.streakMode}
									onChange={(e) => patch({ streakMode: e.target.value as StreakMode })}
								>
									<option value="off">{t("Off")}</option>
									<option value="country">{t("Country")}</option>
									<option value="state">{t("State / Province")}</option>
								</NSelect>
							</Field>
							{config.streakMode !== "off" && (
								<Field label={t("Reverse geocode")}>
									<SegmentedControl<GeocodeBackend>
										value={config.geocodeBackend}
										onChange={(geocodeBackend) => patch({ geocodeBackend })}
										options={[
											{ value: "local", label: t("Local") },
											{ value: "nominatim", label: t("Nominatim") },
										]}
									/>
								</Field>
							)}
						</Section>

						{saved.length > 0 && (
							<Section title={t("In progress")}>
								<div className="lg-sidebar__saved">
									<EntryList>
										{saved.map((game) => (
											<SavedGameCard
												key={game.startedAt}
												game={game}
												onResume={(game) => dispatch({ type: "start", game })}
												onDiscard={discardGame}
											/>
										))}
									</EntryList>
								</div>
							</Section>
						)}
					</>
				)}
			</Sidebar>
			{showHistory && (
				<PastGamesModal
					open
					onOpenChange={setShowHistory}
					history={history}
					onOpen={(game) => void openPast(game)}
					onReplay={replayPast}
					onClear={clearPast}
				/>
			)}
			{overlay}
		</>
	);
}
