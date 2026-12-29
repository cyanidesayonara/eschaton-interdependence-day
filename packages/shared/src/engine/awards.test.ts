import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateThemeConfig } from "../types/theme";
import {
  computeFootnoteAwards,
  createMatchStatsTracker,
  formatDailyShareCard,
  getTodayDailySeed,
} from "./awards";
import { createInitialMatchState } from "./rules";

const currentDir = dirname(fileURLToPath(import.meta.url));

describe("Footnote Awards & Daily Share Card", () => {
  const canon = validateThemeConfig(
    JSON.parse(
      readFileSync(
        resolve(currentDir, "../../../../apps/client/public/themes/canon.json"),
        "utf-8",
      ),
    ),
  );

  it("computes relevant footnote awards and formats a Daily EndStat share card", () => {
    const state = createInitialMatchState("DAILY", "DAILY-2026-12-28", canon);
    state.round = 8;
    state.globalTilt = 72;
    state.endingId = "strategic_victory";
    state.winnerFactionId = "faction_03";
    state.factions.faction_02.tilt = 88;

    const stats = createMatchStatsTracker();
    stats.disputesFiledBy.faction_04 = 3;
    stats.bodyShotsLandedBy.faction_05 = 1;
    stats.nuclearWinterRuled = true;

    const awards = computeFootnoteAwards(state, stats, canon);
    expect(awards.some((a) => a.id === "award_rules_lawyer" && a.recipientCode === "INDPAK")).toBe(true);
    expect(awards.some((a) => a.id === "award_apparatus_hazard" && a.recipientCode === "IRLIBSYR")).toBe(true);
    expect(awards.some((a) => a.id === "award_quiet_kids" && a.recipientCode === "REDCHI")).toBe(true);

    const card = formatDailyShareCard(state, stats, canon, "faction_03");
    expect(card).toContain("ESCHATON DAILY 2026-12-28");
    expect(card).toContain("REDCHI");
    expect(card).toContain("Snow Ruled Nuclear Winter");
    expect(getTodayDailySeed(new Date("2026-12-28T04:00:00Z"))).toBe("DAILY-2026-12-28");
  });
});
