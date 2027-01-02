// Leaderboards over DailyGamePlay and SeafarerVoyage. Players' names, avatars and privacy choices live
// on the study site's User table (one login across both sites), so these queries join to
// "public"."User" with raw SQL. They need these columns there: id, name, avatarColor, avatarIcon,
// hideFromLeaderboards, globalLeaderboards. The viewer's friends are the host's business: it passes
// them in as `audience.circle`.

import type { GameId } from "../core/types.js";
import { holesOn } from "../games/putty/day.js";
import type { KeptCourse, KeptRound, PuttyBestRound } from "../games/putty/ghost.js";
import type { GamesDb } from "./client.js";
import { Prisma } from "./generated/client.js";
import { LEADERBOARD_SCOPE, hintWord } from "./play.js";
import { type PlayerStats, competitionRanks, playerStats } from "./stats.js";

export type { PlayerStats };

export const LEADERBOARD_SIZE = 5;
/** Days of Assumption Drift a player needs before the all-time board ranks them. */
export const DRIFT_MIN_DAYS = 3;

/** Who sees a player's scores: everyone, only friends, or only the player. */
export type LeaderboardSharing = "global" | "friends" | "hidden";
/** Which board the viewer is looking at. */
export type LeaderboardView = "global" | "friends";

export interface LeaderboardAudience {
  view: LeaderboardView;
  /** The viewer's id and their accepted friends' ids. */
  circle: string[];
}

export interface LeaderRow {
  rank: number;
  userId: string;
  name: string;
  avatarColor: string | null;
  avatarIcon: string | null;
  primary: string;
  secondary: string;
  isMe: boolean;
}

export interface LeaderboardData {
  /** "daily": one day's puzzle; "allTime": every day played (Assumption Drift); "pack": a Seafarer expedition. */
  kind: "daily" | "allTime" | "pack" | "event";
  view: LeaderboardView;
  /** The viewer's own sharing setting (explains why others may not see them). */
  sharing: LeaderboardSharing;
  rows: LeaderRow[];
  /** The viewer's own row when it isn't already in `rows`. */
  me: LeaderRow | null;
  /** Ranked players (visible ones, plus the viewer). */
  players: number;
  /** Viewer opted out: they see their rank, others don't see them. */
  hidden: boolean;
  /** Why the viewer isn't ranked yet, if they aren't. */
  note: string | null;
  /** Timed games only. */
  stats?: PlayerStats;
}

interface UserInfo {
  id: string;
  name: string | null;
  avatarColor: string | null;
  avatarIcon: string | null;
  hideFromLeaderboards: boolean;
  globalLeaderboards: boolean;
}

export function sharingOf(
  user: { hideFromLeaderboards: boolean; globalLeaderboards: boolean } | null,
): LeaderboardSharing {
  if (!user) return "global";
  if (user.hideFromLeaderboards) return "hidden";
  return user.globalLeaderboards ? "global" : "friends";
}

/** "Jordan Kim" → "Jordan K." */
export function displayName(name: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ATLAS player";
  const first = parts[0];
  return parts.length > 1 ? `${first} ${parts[parts.length - 1][0].toUpperCase()}.` : first;
}

const clock = (sec: number | null) => {
  const s = Math.max(0, sec ?? 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** "3 hints", "1 check"; "" when the game doesn't record it. */
const count = (n: number | null, word: string) =>
  n === null ? "" : `${n} ${word}${n === 1 ? "" : "s"}`;

async function usersById(db: GamesDb, ids: string[]): Promise<Map<string, UserInfo>> {
  if (!ids.length) return new Map();
  const rows = await db.$queryRaw<UserInfo[]>`
    SELECT "id", "name", "avatarColor", "avatarIcon", "hideFromLeaderboards", "globalLeaderboards"
    FROM "public"."User" WHERE "id" = ANY(${ids}::text[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

/** Whether this audience may see a loaded user (same rule as the SQL below). */
function isVisible(audience: LeaderboardAudience, userId: string, user: UserInfo | undefined) {
  if (!user || user.hideFromLeaderboards) return false;
  if (audience.circle.includes(userId)) return true;
  return audience.view === "global" && user.globalLeaderboards;
}

/** The SQL form of isVisible, over plays `p` joined to users `u`. */
function visibleSql(audience: LeaderboardAudience) {
  const circle = Prisma.sql`p."userId" = ANY(${audience.circle}::text[])`;
  return audience.view === "friends"
    ? Prisma.sql`NOT u."hideFromLeaderboards" AND ${circle}`
    : Prisma.sql`NOT u."hideFromLeaderboards" AND (u."globalLeaderboards" OR ${circle})`;
}

interface PlayRow {
  userId: string;
  durationSec: number | null;
  moves: number | null;
  hints: number | null;
  /** Putty: holes played, on a day of three. */
  total: number | null;
  /** Putty: strokes on each hole, on a day of three. */
  holes: number[] | null;
  score: number | null;
  rarity: number | null;
  name: string | null;
  avatarColor: string | null;
  avatarIcon: string | null;
  hideFromLeaderboards: boolean;
  globalLeaderboards: boolean;
}

/** One day's board for a game that ranks plays by a column order. */
interface DailySpec {
  game: GameId;
  date: string;
  /** Plays that count, as SQL over `p` (e.g. solved plays). */
  counts: Prisma.Sql;
  /** Best first, over `p`. */
  order: Prisma.Sql;
  /** SQL over `p`: plays strictly better than `mine`. */
  better: (mine: PlayRow) => Prisma.Sql;
  /** SQL over `p` for the strokes on each hole (Putty). */
  holes?: Prisma.Sql;
  /** Value whose equal neighbours share a place (lower = better), or null to rank by position. */
  tieKey: ((p: PlayRow) => number | null) | null;
  primary: (p: PlayRow) => string;
  secondary: (p: PlayRow) => string;
  note: string;
  withStats?: boolean;
}

async function dailyBoard(
  db: GamesDb,
  spec: DailySpec,
  viewerId: string,
  audience: LeaderboardAudience,
): Promise<LeaderboardData> {
  const base = Prisma.sql`p."gameId" = ${spec.game} AND p."scope" = ${LEADERBOARD_SCOPE} AND p."puzzleDate" = ${spec.date} AND p."completedAt" IS NOT NULL AND ${spec.counts}`;
  const cols = Prisma.sql`p."userId", p."durationSec", p."moves", p."hints", p."total", ${spec.holes ?? Prisma.sql`NULL::jsonb`} AS "holes", p."score", p."rarity", u."name", u."avatarColor", u."avatarIcon", u."hideFromLeaderboards", u."globalLeaderboards"`;
  const from = Prisma.sql`FROM "games"."DailyGamePlay" p JOIN "public"."User" u ON u."id" = p."userId"`;
  const visible = Prisma.sql`${base} AND ${visibleSql(audience)}`;

  const [top, mineRows, visibleCount, viewers] = await Promise.all([
    db.$queryRaw<
      PlayRow[]
    >`SELECT ${cols} ${from} WHERE ${visible} ORDER BY ${spec.order}, p."completedAt" ASC LIMIT ${LEADERBOARD_SIZE}`,
    db.$queryRaw<PlayRow[]>`SELECT ${cols} ${from} WHERE ${base} AND p."userId" = ${viewerId}`,
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${from} WHERE ${visible}`,
    usersById(db, [viewerId]),
  ]);
  const mine = mineRows[0] ?? null;

  const toRow = (p: PlayRow, rank: number): LeaderRow => ({
    rank,
    userId: p.userId,
    name: displayName(p.name),
    avatarColor: p.avatarColor,
    avatarIcon: p.avatarIcon,
    primary: spec.primary(p),
    secondary: spec.secondary(p),
    isMe: p.userId === viewerId,
  });

  const ranks = spec.tieKey
    ? competitionRanks(top.map((p) => spec.tieKey?.(p) ?? null))
    : top.map((_, i) => i + 1);
  const rows = top.map((p, i) => toRow(p, ranks[i]));
  let me: LeaderRow | null = null;
  if (mine && !rows.some((r) => r.isMe)) {
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n ${from} WHERE ${visible} AND p."userId" <> ${viewerId} AND ${spec.better(mine)}`;
    me = toRow(mine, n + 1);
  }
  const hidden = !!mine?.hideFromLeaderboards;

  let stats: PlayerStats | undefined;
  if (spec.withStats) {
    const past = await db.dailyGamePlay.findMany({
      where: {
        gameId: spec.game,
        scope: LEADERBOARD_SCOPE,
        userId: viewerId,
        solved: true,
        completedAt: { not: null },
        puzzleDate: { lte: spec.date },
      },
      select: { puzzleDate: true, durationSec: true },
    });
    stats = playerStats(past, spec.date);
  }
  return {
    kind: "daily",
    view: audience.view,
    sharing: sharingOf(viewers.get(viewerId) ?? null),
    rows,
    me,
    players: visibleCount[0].n + (hidden ? 1 : 0),
    hidden,
    note: mine ? null : spec.note,
    ...(stats ? { stats } : {}),
  };
}

/** Games whose board ranks by solve time alone. */
export type TimedGame = Exclude<
  GameId,
  "assumption-drift" | "black-swan" | "doodle" | "putty" | "sleight"
>;

/** A timed game's board: fastest first; equal times share a place (1, 2, 2, 4). */
export const dailyLeaderboard = (
  db: GamesDb,
  game: TimedGame,
  date: string,
  viewerId: string,
  audience: LeaderboardAudience,
) =>
  dailyBoard(
    db,
    {
      game,
      date,
      counts: Prisma.sql`p."solved"`,
      order: Prisma.sql`p."durationSec" ASC`,
      better: (m) => Prisma.sql`p."durationSec" < ${m.durationSec ?? 0}`,
      tieKey: (p) => p.durationSec,
      primary: (p) => clock(p.durationSec),
      secondary: (p) =>
        game === "cube-rush" ? count(p.moves, "move") : count(p.hints, hintWord(game)),
      note: "Finish today's puzzle to get your rank.",
      withStats: true,
    },
    viewerId,
    audience,
  );

/** Outlier: most points, then rarest answers on average, then fastest. */
export const blackSwanLeaderboard = (
  db: GamesDb,
  date: string,
  viewerId: string,
  audience: LeaderboardAudience,
) =>
  dailyBoard(
    db,
    {
      game: "black-swan",
      date,
      counts: Prisma.sql`p."score" IS NOT NULL`,
      order: Prisma.sql`p."score" DESC, p."rarity" DESC, p."durationSec" ASC`,
      better: (m) => {
        const score = m.score ?? 0;
        const rarity = m.rarity ?? 0;
        return Prisma.sql`(p."score" > ${score} OR (p."score" = ${score} AND p."rarity" > ${rarity}) OR (p."score" = ${score} AND p."rarity" = ${rarity} AND p."durationSec" < ${m.durationSec ?? 0}))`;
      },
      tieKey: null,
      primary: (p) => `${p.score} pts`,
      secondary: (p) => `avg rarity ${Math.round((p.rarity ?? 0) * 100)}%`,
      note: "Finish today's five to get your rank.",
    },
    viewerId,
    audience,
  );

/** Doodle: highest % match. Equal scores share a place; time never breaks a tie. */
export const doodleLeaderboard = (
  db: GamesDb,
  date: string,
  viewerId: string,
  audience: LeaderboardAudience,
) =>
  dailyBoard(
    db,
    {
      game: "doodle",
      date,
      counts: Prisma.sql`p."score" IS NOT NULL`,
      order: Prisma.sql`p."score" DESC`,
      better: (m) => Prisma.sql`p."score" > ${m.score ?? 0}`,
      tieKey: (p) => -(p.score ?? 0),
      primary: (p) => `${p.score ?? 0}%`,
      secondary: () => "match",
      note: "Submit today's Doodle to get your rank.",
    },
    viewerId,
    audience,
  );

/**
 * Putty: fewest strokes over the day's holes. On a day of three everyone who has played them all
 * ranks (a hole not holed out counts its cap); the few who played the one hole an older engine had
 * for the first of those days come after them. On earlier days only holed rounds rank.
 */
export const puttyLeaderboard = (
  db: GamesDb,
  date: string,
  viewerId: string,
  audience: LeaderboardAudience,
) =>
  dailyBoard(
    db,
    {
      game: "putty",
      date,
      counts: Prisma.sql`p."solved" AND p."moves" IS NOT NULL`,
      order: Prisma.sql`coalesce(p."total", 1) DESC, p."moves" ASC`,
      better: (m) =>
        Prisma.sql`(coalesce(p."total", 1) > ${m.total ?? 1} OR (coalesce(p."total", 1) = ${m.total ?? 1} AND p."moves" < ${m.moves ?? 99}))`,
      tieKey: (p) => (p.moves ?? 99) - (p.total ?? 1) * 1000,
      holes: Prisma.sql`jsonb_path_query_array(p."round", '$.holes[*].strokes')`,
      primary: (p) => count(p.moves, "stroke"),
      secondary: (p) =>
        (p.total ?? 1) > 1 ? (p.holes ?? []).join(" · ") : holesOn(date) > 1 ? "1 hole" : "",
      note:
        holesOn(date) > 1
          ? "Play today's three Putty holes to get your rank."
          : "Hole out today's Putty to get your rank.",
    },
    viewerId,
    audience,
  );

/**
 * The day's best Putty round that can be watched, by the board's own order and privacy rules. It
 * gives the hole away, so it's null until the viewer's own round for the date is in, however old
 * the date.
 */
export async function puttyBestRound(
  db: GamesDb,
  date: string,
  viewerId: string,
  audience: LeaderboardAudience,
): Promise<PuttyBestRound | null> {
  if (!viewerId) return null;
  const mine = await db.dailyGamePlay.findUnique({
    where: {
      userId_gameId_scope_puzzleDate: {
        userId: viewerId,
        gameId: "putty",
        scope: LEADERBOARD_SCOPE,
        puzzleDate: date,
      },
    },
    select: { completedAt: true },
  });
  if (!mine?.completedAt) return null;
  const [top] = await db.$queryRaw<
    { userId: string; name: string | null; moves: number; round: KeptRound | KeptCourse }[]
  >`
    SELECT p."userId", u."name", p."moves", p."round"
    FROM "games"."DailyGamePlay" p JOIN "public"."User" u ON u."id" = p."userId"
    WHERE p."gameId" = 'putty' AND p."scope" = ${LEADERBOARD_SCOPE} AND p."puzzleDate" = ${date}
      AND p."completedAt" IS NOT NULL AND p."solved" AND p."moves" IS NOT NULL
      AND (p."round"->>'whole' = 'true' OR p."round"->>'log' IS NOT NULL) AND ${visibleSql(audience)}
    ORDER BY coalesce(p."total", 1) DESC, p."moves" ASC, p."completedAt" ASC, p."id" ASC LIMIT 1`;
  if (!top) return null;
  const { round, moves } = top;
  return {
    name: displayName(top.name),
    mine: top.userId === viewerId,
    strokes: moves,
    holes:
      "holes" in round ? (round.holes as PuttyBestRound["holes"]) : [{ strokes: moves, ...round }],
  };
}

/**
 * Putty long drive: each player's longest first shot over the daily rounds dated `from` to `to`
 * (inclusive). Equal distances (to a tenth of a metre) share a place.
 */
export async function puttyLongDriveLeaderboard(
  db: GamesDb,
  { from, to }: { from: string; to: string },
  viewerId: string,
  audience: LeaderboardAudience,
): Promise<LeaderboardData> {
  const best = Prisma.sql`
    SELECT p."userId", round(max(p."firstShot")::numeric, 1)::float8 AS "best"
    FROM "games"."DailyGamePlay" p
    WHERE p."gameId" = 'putty' AND p."scope" = ${LEADERBOARD_SCOPE}
      AND p."puzzleDate" >= ${from} AND p."puzzleDate" <= ${to} AND p."firstShot" IS NOT NULL
    GROUP BY p."userId"`;
  const me = await db.$queryRaw<{ best: number }[]>`
    SELECT "best" FROM (${best}) b WHERE "userId" = ${viewerId}`;
  const mine = me[0]?.best;
  const [top, counted, ahead, users] = await Promise.all([
    db.$queryRaw<{ userId: string; best: number }[]>`
      SELECT p."userId", p."best" FROM (${best}) p
      JOIN "public"."User" u ON u."id" = p."userId"
      WHERE ${visibleSql(audience)}
      ORDER BY p."best" DESC, p."userId" LIMIT ${LEADERBOARD_SIZE}`,
    db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS "n" FROM (${best}) p
      JOIN "public"."User" u ON u."id" = p."userId"
      WHERE ${visibleSql(audience)} AND p."userId" <> ${viewerId}`,
    db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS "n" FROM (${best}) p
      JOIN "public"."User" u ON u."id" = p."userId"
      WHERE ${visibleSql(audience)} AND p."userId" <> ${viewerId} AND p."best" > ${mine ?? 0}`,
    usersById(db, [viewerId]),
  ]);
  const info = await usersById(
    db,
    top.map((r) => r.userId),
  );
  const ranks = competitionRanks(top.map((r) => -r.best));
  const row = (userId: string, value: number, rank: number, user?: UserInfo): LeaderRow => ({
    rank,
    userId,
    name: displayName(user?.name ?? null),
    avatarColor: user?.avatarColor ?? null,
    avatarIcon: user?.avatarIcon ?? null,
    primary: `${value.toFixed(1)} m`,
    secondary: "",
    isMe: userId === viewerId,
  });
  const rows = top.map((r, i) => row(r.userId, r.best, ranks[i], info.get(r.userId)));
  const sharing = sharingOf(users.get(viewerId) ?? null);
  return {
    kind: "event",
    view: audience.view,
    sharing,
    rows,
    me:
      mine === undefined || rows.some((r) => r.isMe)
        ? null
        : row(viewerId, mine, (ahead[0]?.n ?? 0) + 1, users.get(viewerId)),
    players: (counted[0]?.n ?? 0) + (mine === undefined ? 0 : 1),
    hidden: sharing === "hidden",
    note:
      viewerId && mine === undefined
        ? "Finish a Putty round during the event to get on the board."
        : null,
  };
}

/** Lower bound of the 95% Wilson interval: accuracy, discounted for small samples. */
function wilsonLower(correct: number, total: number): number {
  if (total <= 0) return 0;
  const z = 1.96;
  const p = correct / total;
  const d = 1 + (z * z) / total;
  return (
    (p +
      (z * z) / (2 * total) -
      z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) /
    d
  );
}

/**
 * Assumption Drift: all-time accuracy. Players are ranked by their accuracy discounted for how much
 * they've played (Wilson lower bound), so one perfect day can't top a long record.
 */
export async function driftAllTimeLeaderboard(
  db: GamesDb,
  viewerId: string,
  audience: LeaderboardAudience,
): Promise<LeaderboardData> {
  const grouped = await db.dailyGamePlay.groupBy({
    by: ["userId"],
    where: {
      gameId: "assumption-drift",
      scope: LEADERBOARD_SCOPE,
      completedAt: { not: null },
      correct: { not: null },
      ...(audience.view === "friends" ? { userId: { in: audience.circle } } : {}),
    },
    _sum: { correct: true, total: true },
    _count: { _all: true },
  });
  const byId = await usersById(db, [...new Set([viewerId, ...grouped.map((g) => g.userId)])]);
  const players = grouped
    .map((g) => {
      const correct = g._sum.correct ?? 0;
      const total = Math.max(g._sum.total ?? 0, correct);
      return {
        userId: g.userId,
        correct,
        total,
        days: g._count._all,
        score: wilsonLower(correct, total),
      };
    })
    .filter((p) => p.days >= DRIFT_MIN_DAYS && p.total > 0)
    .filter((p) => p.userId === viewerId || isVisible(audience, p.userId, byId.get(p.userId)))
    .sort((a, b) => b.score - a.score || b.total - a.total);

  const toRow = (p: (typeof players)[number], rank: number): LeaderRow => {
    const u = byId.get(p.userId);
    return {
      rank,
      userId: p.userId,
      name: displayName(u?.name ?? null),
      avatarColor: u?.avatarColor ?? null,
      avatarIcon: u?.avatarIcon ?? null,
      primary: `${Math.round((p.correct / p.total) * 100)}% correct`,
      secondary: `${p.correct}/${p.total} · ${p.days} days`,
      isMe: p.userId === viewerId,
    };
  };
  const ranked = players.map((p, i) => toRow(p, i + 1));
  const rows = ranked.slice(0, LEADERBOARD_SIZE);
  const mineRow = ranked.find((r) => r.isMe) ?? null;
  const me = mineRow && !rows.some((r) => r.isMe) ? mineRow : null;
  const myDays = grouped.find((g) => g.userId === viewerId)?._count._all ?? 0;
  const hidden = !!byId.get(viewerId)?.hideFromLeaderboards;
  const need = DRIFT_MIN_DAYS - myDays;
  return {
    kind: "allTime",
    view: audience.view,
    sharing: sharingOf(byId.get(viewerId) ?? null),
    rows,
    me,
    players: players.length,
    hidden,
    note: mineRow
      ? null
      : myDays > 0
        ? `Play ${need} more ${need === 1 ? "day" : "days"} to join the all-time board.`
        : `Play ${DRIFT_MIN_DAYS} days to join the all-time board.`,
  };
}

/** Seafarer: an expedition's board, ranked by challenges charted, then total stars, then fewest days. */
export async function seafarerLeaderboard(
  db: GamesDb,
  packId: string,
  viewerId: string,
  audience: LeaderboardAudience,
): Promise<LeaderboardData> {
  const groups = await db.seafarerVoyage.groupBy({
    by: ["userId"],
    where: { packId },
    _count: { _all: true },
    _sum: { stars: true, days: true },
  });
  const byId = await usersById(db, [...new Set([viewerId, ...groups.map((g) => g.userId)])]);
  const viewer = byId.get(viewerId) ?? null;
  const standing = (g: (typeof groups)[number]) => ({
    userId: g.userId,
    charted: g._count._all,
    stars: g._sum.stars ?? 0,
    days: g._sum.days ?? 0,
  });
  type Standing = ReturnType<typeof standing>;
  const better = (a: Standing, b: Standing) =>
    b.charted - a.charted || b.stars - a.stars || a.days - b.days;
  const visible = groups
    .filter((g) => isVisible(audience, g.userId, byId.get(g.userId)))
    .map(standing)
    .sort(better);
  const mine = groups.find((g) => g.userId === viewerId);
  const rankOf = (s: Standing) => 1 + visible.filter((o) => better(o, s) < 0).length;
  const toRow = (s: Standing): LeaderRow => {
    const u = byId.get(s.userId) ?? viewer;
    return {
      rank: rankOf(s),
      userId: s.userId,
      name: displayName(u?.name ?? null),
      avatarColor: u?.avatarColor ?? null,
      avatarIcon: u?.avatarIcon ?? null,
      primary: `${s.charted} charted`,
      secondary: `${s.stars}★ · ${s.days} days`,
      isMe: s.userId === viewerId,
    };
  };
  const rows = visible.slice(0, LEADERBOARD_SIZE).map(toRow);
  const me = mine && !rows.some((r) => r.isMe) ? toRow(standing(mine)) : null;
  const hidden = !!viewer?.hideFromLeaderboards;
  return {
    kind: "pack",
    view: audience.view,
    sharing: sharingOf(viewer),
    rows,
    me,
    players: visible.length + (hidden && mine ? 1 : 0),
    hidden,
    note: mine ? null : "Chart your first challenge to join this expedition's board.",
  };
}
