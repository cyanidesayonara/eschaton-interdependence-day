// packages/shared/src/engine/awards.ts

import type { MatchState } from "../types/state";
import { FACTION_IDS, type FactionId, type ThemeConfig } from "../types/theme";

export interface MatchStatsTracker {
  disputesFiledBy: Partial<Record<FactionId, number>>;
  bodyShotsLandedBy: Partial<Record<FactionId, number>>;
  chatMessagesSentBy: Partial<Record<FactionId, number>>;
  nuclearWinterRuled: boolean;
  meltdownOccurred: boolean;
  totalBallsLaunched: number;
}

export function createMatchStatsTracker(): MatchStatsTracker {
  return {
    disputesFiledBy: {},
    bodyShotsLandedBy: {},
    chatMessagesSentBy: {},
    nuclearWinterRuled: false,
    meltdownOccurred: false,
    totalBallsLaunched: 0,
  };
}

function fill(template: string, n: number): string {
  return template.replace("{n}", String(n));
}

export interface FootnoteAward {
  readonly footnoteNum: number;
  readonly id: string;
  readonly title: string;
  readonly recipientCode: string;
  readonly recipientName: string;
  readonly description: string;
}

/**
 * Computes humorous Infinite Jest-style post-match Footnote Awards
 * using loaded theme labels so canon.json and original.json stay decoupled.
 */
export function computeFootnoteAwards(
  state: MatchState,
  stats: MatchStatsTracker,
  theme: ThemeConfig,
): FootnoteAward[] {
  const awards: FootnoteAward[] = [];
  let fn = 12;

  const factionInfo = (fid: FactionId) => ({
    code: theme.factions[fid].code,
    name: theme.factions[fid].leaderName,
  });

  // 1. Most Disputes Filed ("Full Rules-Lawyer")
  let topLawyer: FactionId | null = null;
  let maxDisputes = 0;
  for (const fid of FACTION_IDS) {
    const count = stats.disputesFiledBy[fid] ?? 0;
    if (count > maxDisputes) {
      maxDisputes = count;
      topLawyer = fid;
    }
  }
  if (topLawyer && maxDisputes > 0) {
    const info = factionInfo(topLawyer);
    awards.push({
      footnoteNum: fn++,
      id: "award_rules_lawyer",
      title: theme.ui.award_lawyer_title,
      recipientCode: info.code,
      recipientName: info.name,
      description: fill(theme.ui.award_lawyer_text, maxDisputes),
    });
  }

  // 2. Apparatus Hazard (Landed a direct body shot)
  let topBodyShooter: FactionId | null = null;
  let maxBody = 0;
  for (const fid of FACTION_IDS) {
    const count = stats.bodyShotsLandedBy[fid] ?? 0;
    if (count > maxBody) {
      maxBody = count;
      topBodyShooter = fid;
    }
  }
  if (topBodyShooter && maxBody > 0) {
    const info = factionInfo(topBodyShooter);
    awards.push({
      footnoteNum: fn++,
      id: "award_apparatus_hazard",
      title: theme.ui.award_body_shot_title,
      recipientCode: info.code,
      recipientName: info.name,
      description: fill(theme.ui.award_body_shot_text, maxBody),
    });
  }

  // 3. Most Unhinged (Highest final Tilt)
  const highestTiltFaction = [...FACTION_IDS].sort(
    (a, b) => state.factions[b].tilt - state.factions[a].tilt,
  )[0];
  if (highestTiltFaction && state.factions[highestTiltFaction].tilt >= 50) {
    const info = factionInfo(highestTiltFaction);
    awards.push({
      footnoteNum: fn++,
      id: "award_most_unhinged",
      title: theme.ui.award_tilt_title,
      recipientCode: info.code,
      recipientName: info.name,
      description: fill(theme.ui.award_tilt_text, state.factions[highestTiltFaction].tilt),
    });
  }

  // 4. Quiet Kids (Winner who sent 0 chat messages)
  if (
    state.winnerFactionId &&
    (stats.chatMessagesSentBy[state.winnerFactionId] ?? 0) === 0
  ) {
    const info = factionInfo(state.winnerFactionId);
    awards.push({
      footnoteNum: fn++,
      id: "award_quiet_kids",
      title: theme.ui.award_quiet_title,
      recipientCode: info.code,
      recipientName: info.name,
      description: theme.ui.award_quiet_text,
    });
  }

  // 5. Hoarder Award (Most tennis balls still sitting in hopper)
  const topHoarder = [...FACTION_IDS].sort(
    (a, b) => state.factions[b].ballsRemaining - state.factions[a].ballsRemaining,
  )[0];
  if (topHoarder) {
    const info = factionInfo(topHoarder);
    awards.push({
      footnoteNum: fn++,
      id: "award_hoarder",
      title: theme.ui.award_hoarder_title,
      recipientCode: info.code,
      recipientName: info.name,
      description: fill(theme.ui.award_hoarder_text, state.factions[topHoarder].ballsRemaining),
    });
  }

  return awards.slice(0, 4);
}

/**
 * Generates a compact Wordle-style daily EndStat report suitable for
 * pasting straight into Reddit, Discord, or X.
 */
export function formatDailyShareCard(
  state: MatchState,
  stats: MatchStatsTracker,
  theme: ThemeConfig,
  playerFactionId: FactionId | null,
  dateLabel?: string,
): string {
  const isDaily = state.seed.startsWith("DAILY-");
  const dateTag = dateLabel ?? (isDaily ? state.seed.replace("DAILY-", "") : state.roomCode);
  const modeHeader = isDaily
    ? `${theme.terminology.matchName.toUpperCase()} DAILY ${dateTag}`
    : `${theme.terminology.matchName.toUpperCase()} // ROOM ${state.roomCode}`;

  const playerCode = playerFactionId
    ? theme.factions[playerFactionId].code
    : theme.terminology.refereeTitle;
  const winnerCode = state.winnerFactionId
    ? theme.factions[state.winnerFactionId].code
    : "NONE";

  const outcomeLine =
    state.winnerFactionId && state.winnerFactionId === playerFactionId
        ? `🏆 Victory as ${playerCode} (Round ${state.round}/${state.maxRounds})`
        : `🎾 Played ${playerCode} · Winner: ${winnerCode} (Round ${state.round}/${state.maxRounds})`;

  // Visual row representing intact targets per faction
  const targetSquares = FACTION_IDS.map((fid) => {
    const owned = state.targets.filter((t) => t.ownerId === fid);
    const intact = owned.filter((t) => t.intact).length;
    if (intact === owned.length) return "🟩";
    if (intact >= 2) return "🟨";
    if (intact === 1) return "🟧";
    return "🟥";
  }).join("");

  const snowTag = stats.nuclearWinterRuled
    ? `❄️ ${theme.ui.share_snow_ruled}`
    : `🌨️ ${fill(theme.ui.share_snow_map, state.snowLevel)}`;
  const tiltTag = stats.meltdownOccurred
    ? `💥 ${theme.ui.share_meltdown}`
    : `🌡️ ${theme.terminology.tiltMeterLabel} ${state.globalTilt}%`;

  const scoreLine = playerFactionId
    ? `📊 Score: ${state.finalScores?.[playerFactionId] ?? state.factions[playerFactionId].strategicScore} | Balls Left: ${state.factions[playerFactionId].ballsRemaining}`
    : `🖥️ Adjudicated as ${theme.terminology.refereeTitle}`;

  return [
    modeHeader,
    outcomeLine,
    `${targetSquares}  ${scoreLine}`,
    `${snowTag} · ${tiltTag}`,
  ].join("\n");
}

export function getTodayDailySeed(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `DAILY-${y}-${m}-${d}`;
}
