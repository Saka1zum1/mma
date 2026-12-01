import { countryName } from "@/lib/util/format";
import {
	bestStreak,
	pastTotal,
	scoreGuess,
	streakHit,
	type MovementMode,
	type PastGame,
} from "./game";
import { clearHistory, getHistory, removeHistoryGame } from "./storage";

export interface StatsOverview {
	gamesPlayed: number;
	totalRounds: number;
	averageScore: number;
	bestScore: number;
	bestStreak: number;
	perfectRounds: number;
}

export interface CountryStat {
	countryCode: string;
	countryName: string;
	rounds: number;
	hits: number;
	accuracy: number;
	avgScore: number;
}

export interface MapStat {
	mapId: string;
	mapName: string;
	games: number;
	avgScore: number;
	bestScore: number;
}

export interface ModeStat {
	mode: MovementMode;
	games: number;
	avgScore: number;
}

export interface ProviderStat {
	provider: string;
	rounds: number;
	avgScore: number;
}

export interface StatsSession {
	id: string;
	mapId: string;
	mapName: string;
	config: PastGame["config"];
	startedAt: number;
	finishedAt: number;
	rounds: PastGame["rounds"];
	totalScore: number;
	firstDistance: number | null;
}

export interface StatsData {
	overview: StatsOverview;
	byCountry: CountryStat[];
	byMap: MapStat[];
	byMode: ModeStat[];
	byProvider: ProviderStat[];
	recent: StatsSession[];
	scoreTrend: {
		at: number;
		avgScore: number;
		totalScore: number;
		roundCount: number;
		mapName: string;
		mapId: string;
		countryCodes: string[];
		providers: string[];
		mode: string;
	}[];
}

function sessionId(game: PastGame): string {
	return `${game.mapId}:${game.startedAt}`;
}

function toSession(game: PastGame): StatsSession {
	const scores = game.rounds.map((r) => scoreGuess(r.guess, r.location, game.maxError));
	return {
		id: sessionId(game),
		mapId: game.mapId,
		mapName: game.mapName,
		config: game.config,
		startedAt: game.startedAt,
		finishedAt: game.finishedAt,
		rounds: game.rounds,
		totalScore: pastTotal(game),
		firstDistance: scores[0]?.distanceMeters ?? null,
	};
}

export function computeStats(filterMapId?: string | null): StatsData {
	let games = getHistory(null);
	if (filterMapId) games = games.filter((g) => g.mapId === filterMapId);

	const overview: StatsOverview = {
		gamesPlayed: games.length,
		totalRounds: 0,
		averageScore: 0,
		bestScore: 0,
		bestStreak: 0,
		perfectRounds: 0,
	};

	let scoreSum = 0;
	const countryMap = new Map<string, { name: string; rounds: number; hits: number; scoreSum: number }>();
	const mapMap = new Map<string, { name: string; games: number; scoreSum: number; best: number }>();
	const modeMap = new Map<MovementMode, { games: number; scoreSum: number }>();
	const providerMap = new Map<string, { rounds: number; scoreSum: number }>();

	for (const game of games) {
		const total = pastTotal(game);
		const scores = game.rounds.map((r) => scoreGuess(r.guess, r.location, game.maxError).score);
		overview.totalRounds += game.rounds.length;
		scoreSum += total;
		overview.bestScore = Math.max(overview.bestScore, total);

		const hits = game.rounds.map((r) => ({
			streakHit: streakHit(
				game.config.streakMode,
				r.truth ?? null,
				r.guessed ?? null,
			),
		}));
		if (game.config.streakMode !== "off") {
			overview.bestStreak = Math.max(overview.bestStreak, bestStreak(hits));
		}

		const mm = mapMap.get(game.mapId) ?? {
			name: game.mapName,
			games: 0,
			scoreSum: 0,
			best: 0,
		};
		mm.games++;
		mm.scoreSum += total;
		mm.best = Math.max(mm.best, total);
		mapMap.set(game.mapId, mm);

		const mode = game.config.movementMode;
		const md = modeMap.get(mode) ?? { games: 0, scoreSum: 0 };
		md.games++;
		md.scoreSum += total;
		modeMap.set(mode, md);

		game.rounds.forEach((round, i) => {
			const score = scores[i] ?? 0;
			if (score >= 5000) overview.perfectRounds++;
			const code = round.truth?.country_code ?? "??";
			const name = countryName(code) || code;
			const c = countryMap.get(code) ?? { name, rounds: 0, hits: 0, scoreSum: 0 };
			c.rounds++;
			c.scoreSum += score;
			if (streakHit("country", round.truth ?? null, round.guessed ?? null)) c.hits++;
			countryMap.set(code, c);

			const prov = round.location.provider || "unknown";
			const pv = providerMap.get(prov) ?? { rounds: 0, scoreSum: 0 };
			pv.rounds++;
			pv.scoreSum += score;
			providerMap.set(prov, pv);
		});
	}

	overview.averageScore = games.length > 0 ? Math.round(scoreSum / games.length) : 0;

	const byCountry: CountryStat[] = [...countryMap.entries()]
		.map(([countryCode, v]) => ({
			countryCode,
			countryName: v.name,
			rounds: v.rounds,
			hits: v.hits,
			accuracy: v.rounds > 0 ? Math.round((v.hits / v.rounds) * 100) : 0,
			avgScore: v.rounds > 0 ? Math.round(v.scoreSum / v.rounds) : 0,
		}))
		.sort((a, b) => b.rounds - a.rounds);

	const byMap: MapStat[] = [...mapMap.entries()]
		.map(([mapId, v]) => ({
			mapId,
			mapName: v.name,
			games: v.games,
			avgScore: Math.round(v.scoreSum / v.games),
			bestScore: v.best,
		}))
		.sort((a, b) => b.games - a.games);

	const byMode: ModeStat[] = [...modeMap.entries()].map(([mode, v]) => ({
		mode,
		games: v.games,
		avgScore: Math.round(v.scoreSum / v.games),
	}));

	const byProvider: ProviderStat[] = [...providerMap.entries()]
		.map(([provider, v]) => ({
			provider,
			rounds: v.rounds,
			avgScore: Math.round(v.scoreSum / v.rounds),
		}))
		.sort((a, b) => b.rounds - a.rounds);

	const chronological = [...games].toReversed();
	const scoreTrend = chronological.map((game) => {
		const total = pastTotal(game);
		const countryCodes = [
			...new Set(
				game.rounds
					.map((r) => r.truth?.country_code)
					.filter((code): code is string => !!code),
			),
		];
		const providers = [
			...new Set(
				game.rounds
					.map((r) => r.location.provider)
					.filter((p): p is string => !!p),
			),
		];
		return {
			at: game.finishedAt || game.startedAt,
			avgScore: game.rounds.length > 0 ? Math.round(total / game.rounds.length) : 0,
			totalScore: total,
			roundCount: game.rounds.length,
			mapName: game.mapName,
			mapId: game.mapId,
			countryCodes,
			providers,
			mode: game.config.movementMode,
		};
	});

	return {
		overview,
		byCountry,
		byMap,
		byMode,
		byProvider,
		recent: games.slice(0, 20).map(toSession),
		scoreTrend,
	};
}

export function deleteStatsSession(id: string): void {
	const [mapId, startedRaw] = id.split(":");
	const startedAt = Number(startedRaw);
	if (!mapId || !Number.isFinite(startedAt)) return;
	removeHistoryGame(mapId, startedAt);
}

export function clearStatsHistory(mapId?: string | null): void {
	if (mapId) clearHistory(mapId);
	else {
		for (const game of getHistory(null)) clearHistory(game.mapId);
	}
}
