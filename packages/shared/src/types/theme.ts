// packages/shared/src/types/theme.ts

export const FACTION_IDS = [
  "faction_01",
  "faction_02",
  "faction_03",
  "faction_04",
  "faction_05",
  "faction_06",
] as const;
export type FactionId = (typeof FACTION_IDS)[number];

export const TARGET_TYPE_IDS = [
  "major_city",
  "minor_city",
  "silo",
  "infra",
] as const;
export type TargetTypeId = (typeof TARGET_TYPE_IDS)[number];

export const FOOTNOTE_KEYS = [
  "fn_map_territory",
  "fn_megatonnage",
  "fn_spasex",
  "fn_promo",
] as const;
export type CoreFootnoteKey = (typeof FOOTNOTE_KEYS)[number];

export const PERK_IDS = [
  "bilateral_ceasefire",
  "dead_hand_retaliation",
  "quiet_second_strike",
  "appeal_to_god",
  "spoiler_utility",
  "dorm_grudge",
] as const;
export type PerkId = (typeof PERK_IDS)[number];

export const NEUROSIS_IDS = [
  "performance_anxiety",
  "hair_trigger_escalation",
  "zero_diplomatic_clout",
  "map_territory_blindness",
  "the_taboo_shot",
  "bunker_mentality",
] as const;
export type NeurosisId = (typeof NEUROSIS_IDS)[number];

export const FACTION_BARK_EVENTS = [
  "round_start",
  "lob_launch",
  "lob_hit",
  "wind_whiff",
  "take_damage",
  "perk_used",
  "dispute_filed",
  "dispute_won",
  "dispute_lost",
  "body_shot_attacker",
  "body_shot_victim",
  "high_tilt",
  "meltdown_start",
  "victory",
  "defeat",
] as const;
export type FactionBarkEvent = (typeof FACTION_BARK_EVENTS)[number];

export const GAMESTAT_BARK_EVENTS = [
  "round_open",
  "calculating",
  "white_beanie_on",
  "dispute_prompt",
  "high_global_tilt",
  "meltdown_panic",
] as const;
export type GamestatBarkEvent = (typeof GAMESTAT_BARK_EVENTS)[number];

export const TUTORIAL_INTERJECTION_EVENTS = [
  "map_territory_violation",
  "foot_fault",
  "body_shot",
] as const;
export type TutorialInterjectionEvent =
  (typeof TUTORIAL_INTERJECTION_EVENTS)[number];

export const COMMENTATOR_EVENTS = [
  "airball",
  "direct_hit",
  "betrayal",
  "body_shot",
  "meltdown",
  "faculty_shutdown",
] as const;
export type CommentatorEvent = (typeof COMMENTATOR_EVENTS)[number];

export const FACULTY_WARNING_EVENTS = ["approaching", "shutdown"] as const;
export type FacultyWarningEvent = (typeof FACULTY_WARNING_EVENTS)[number];

export const DISPUTE_IDS = [
  "dispute_snow_winter",
  "dispute_karachi_graze",
  "dispute_player_gear",
  "dispute_wind_drift",
  "dispute_foot_fault",
  "dispute_bald_dud",
  "dispute_white_beanie",
  "dispute_umbrella_typo",
] as const;
export type DisputeId = (typeof DISPUTE_IDS)[number];

export const HAZARD_IDS = [
  "hazard_crosswind_squall",
  "hazard_melting_snow",
  "hazard_flat_bucket",
  "hazard_faculty_footsteps",
  "hazard_pavilion_clatter",
] as const;
export type HazardId = (typeof HAZARD_IDS)[number];

export const BULLETIN_IDS = [
  "bulletin_albania",
  "bulletin_flat_tire",
  "bulletin_provo",
  "bulletin_refrigerator",
  "bulletin_red_sea",
] as const;
export type BulletinId = (typeof BULLETIN_IDS)[number];

export const ENDING_IDS = [
  "strategic_victory",
  "nuclear_winter_gambit",
  "meltdown_survivor",
  "faculty_shutdown",
] as const;
export type EndingId = (typeof ENDING_IDS)[number];

export const BUILD_IDS = ["slight", "average", "stocky", "muscular"] as const;
export const HAIR_IDS = ["buzz", "short", "part", "shaggy", "curls", "cowlicks", "bob"] as const;
export const HEADGEAR_IDS = [
  "none",
  "beanie",
  "propeller_beanie",
  "yachting_cap",
  "headset",
] as const;
export const PROP_IDS = ["none", "racquet", "clipboard", "binder", "microphone", "cup"] as const;
export const TARGET_PROP_IDS = [
  "tshirt",
  "towel",
  "socks",
  "shoe",
  "parka",
  "beanie",
  "duffel",
] as const;
export const TEMPERAMENT_IDS = ["absorbed", "furious", "commentating", "relaxed"] as const;

/** Every themed interface string. `{x}` placeholders are filled in by the client. */
export const UI_KEYS = [
  "award_body_shot_text",
  "award_body_shot_title",
  "award_hoarder_text",
  "award_hoarder_title",
  "award_lawyer_text",
  "award_lawyer_title",
  "award_quiet_text",
  "award_quiet_title",
  "award_tilt_text",
  "award_tilt_title",
  "share_meltdown",
  "share_snow_map",
  "share_snow_ruled",
  "impact_direct",
  "impact_graze",
  "impact_fallout",
  "impact_body_shot",
  "phase_briefing",
  "phase_diplomacy",
  "phase_lob_input",
  "phase_simulation_playback",
  "phase_dispute",
  "phase_audit",
  "phase_meltdown",
  "score_label",
  "score_help",
  "launch_now",
  "next_phase",
  "queue_lob",
  "clear_lobs",
  "yield_label",
  "yield_help",
  "faculty_label",
  "faculty_help",
  "hazard_label",
  "nuclear_winter_label",
  "wind_hint",
  "wind_solved_hint",
  "foot_fault_warning",
  "lob_hint",
  "diplomacy_hint",
  "wait_hint",
  "spectating",
  "meltdown_hint",
  "wire_title",
  "wire_empty",
  "wire_scrambled",
  "chat_placeholder",
  "trade_title",
  "trade_hint",
  "trade_button",
  "pill_truce",
  "pill_rival",
  "pill_bunker",
  "pill_neutral",
  "pill_favor",
  "file_dispute",
  "picker_title",
  "picker_filings",
  "picker_empty",
  "picker_no_filings",
  "picker_against",
  "picker_weather",
  "dispute_header",
  "dispute_vote_prompt",
  "dispute_final_prompt",
  "dispute_you_filed",
  "dispute_you_accused",
  "dispute_ruled",
  "error_no_filings",
  "error_no_grounds",
  "recap_title",
  "recap_empty",
  "recap_hit",
  "recap_destroyed",
  "recap_body_shot",
  "recap_your_lobs",
  "standings_title",
  "awards_title",
  "winner_label",
  "board_footnotes_title",
  "board_sources_title",
  "board_invented_title",
  "default_room_code",
] as const;
export type UiKey = (typeof UI_KEYS)[number];

/** Everything the 3D client needs to draw one kid. */
export interface CharacterAppearance {
  readonly build: (typeof BUILD_IDS)[number];
  /** Relative to an average player; 0.7 to 1.3. */
  readonly height: number;
  readonly skin: string;
  readonly top: string;
  readonly trim: string;
  readonly pants: string;
  readonly hair: (typeof HAIR_IDS)[number];
  readonly hairColor: string;
  readonly eyebrows: boolean;
  readonly glasses: boolean;
  readonly headgear: (typeof HEADGEAR_IDS)[number];
  readonly headgearColor: string;
  readonly prop: (typeof PROP_IDS)[number];
}

export interface CompanionTheme {
  readonly name: string;
  readonly appearance: CharacterAppearance;
}

export interface SpectatorTheme {
  readonly id: string;
  readonly name: string;
  readonly temperament: (typeof TEMPERAMENT_IDS)[number];
  readonly appearance: CharacterAppearance;
}

export interface PromoLink {
  readonly label: string;
  readonly url: string;
  readonly footnoteNum: number;
}

export type FootnotesMap = Record<CoreFootnoteKey, string> &
  Record<string, string>;

export interface ThemeMeta {
  readonly themeId: string;
  readonly version: string;
  readonly gameTitle: string;
  readonly subtitle: string;
  readonly dateLabel: string;
  readonly disclaimer: string;
  readonly promoBoardTitle: string;
  readonly promoLinks: readonly PromoLink[];
  /** What comes from the source material, and what this game made up. */
  readonly fromTheSource: readonly string[];
  readonly houseRules: readonly string[];
  readonly footnotes: FootnotesMap;
}

export interface TargetTypeTheme {
  readonly label: string;
  readonly code: string;
  readonly prop: (typeof TARGET_PROP_IDS)[number];
  readonly description: string;
}

export interface ThemeTerminology {
  readonly matchName: string;
  readonly refereeTitle: string;
  readonly terminalTitle: string;
  readonly ammoUnitSingular: string;
  readonly ammoUnitPlural: string;
  readonly tiltMeterLabel: string;
  readonly meltdownLabel: string;
  readonly breakButtonLabel: string;
  readonly truceCapLabel?: string;
  readonly ledgerTitle?: string;
  readonly targetTypes: Record<TargetTypeId, TargetTypeTheme>;
}

export interface FactionPalette {
  readonly primary: string;
  readonly secondary: string;
  readonly accent: string;
  readonly skin: string;
}

export interface FactionFeature<TId extends string> {
  readonly id: TId;
  readonly name: string;
  readonly description: string;
}

export interface FactionTheme {
  readonly id: FactionId;
  readonly code: string;
  readonly displayName: string;
  readonly leaderName: string;
  readonly subordinates: readonly string[];
  readonly startingBalls: number;
  readonly turnLaunchCap: number;
  readonly archetype: string;
  readonly palette: FactionPalette;
  readonly appearance: CharacterAppearance;
  /** A teammate who stands with the leader. */
  readonly companion: CompanionTheme | null;
  /** Which of the two swings the racquet. */
  readonly launcher: "leader" | "companion";
  readonly perk: FactionFeature<PerkId>;
  readonly neurosis: FactionFeature<NeurosisId>;
  readonly barks: Record<FactionBarkEvent, readonly string[]>;
}

export interface SidelinePalette {
  readonly primary: string;
  readonly accent: string;
  readonly skin: string;
}

export interface GamestatTheme {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly palette: SidelinePalette;
  readonly appearance: CharacterAppearance;
  readonly barks: Record<GamestatBarkEvent, readonly string[]>;
}

export interface TutorialStepTheme {
  readonly step: number;
  readonly title: string;
  readonly text: string;
}

export interface TutorialGuideTheme {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly palette: SidelinePalette;
  readonly tutorialSteps: readonly TutorialStepTheme[];
  readonly interjections: Record<TutorialInterjectionEvent, readonly string[]>;
}

export interface CommentatorTheme {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly playByPlay: Record<CommentatorEvent, readonly string[]>;
}

export interface FacultyThreatTheme {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly warnings: Record<FacultyWarningEvent, readonly string[]>;
}

export interface SidelineCastTheme {
  readonly gamestat: GamestatTheme;
  readonly tutorialGuide: TutorialGuideTheme;
  readonly commentator: CommentatorTheme;
  readonly facultyThreat: FacultyThreatTheme;
  readonly spectators: readonly SpectatorTheme[];
}

export interface DisputeRulingTheme {
  readonly label: string;
  readonly effectSummary: string;
  readonly verdictText: string;
}

export interface DisputeTheme {
  readonly id: DisputeId;
  readonly title: string;
  readonly triggerHint: string;
  readonly flavor: string;
  readonly rulingA: DisputeRulingTheme;
  readonly rulingB: DisputeRulingTheme;
  readonly pemulisComment: string;
}

export interface HazardTheme {
  readonly id: HazardId;
  readonly title: string;
  readonly announcement: string;
  readonly effectSummary: string;
  readonly troeltschComment: string;
}

export interface BulletinTheme {
  readonly id: BulletinId;
  readonly headline: string;
  readonly flavor: string;
  readonly effectSummary: string;
}

export interface EndingTheme {
  readonly title: string;
  readonly subtitle: string;
  readonly epilogue: string;
}

export interface ThemeConfig {
  readonly meta: ThemeMeta;
  readonly terminology: ThemeTerminology;
  readonly ui: Record<UiKey, string>;
  readonly factions: Record<FactionId, FactionTheme>;
  readonly sideline: SidelineCastTheme;
  readonly disputes: readonly DisputeTheme[];
  readonly hazards: readonly HazardTheme[];
  readonly bulletins: readonly BulletinTheme[];
  readonly endings: Record<EndingId, EndingTheme>;
}

export class ThemeValidationError extends Error {
  public readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(
      `Invalid ThemeConfig (${issues.length} issue(s)):\n- ${issues.join("\n- ")}`,
    );
    this.name = "ThemeValidationError";
    this.issues = issues;
  }
}

type UnknownRecord = Record<string, unknown>;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isRecord(v: unknown): v is UnknownRecord {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkString(
  obj: UnknownRecord,
  key: string,
  path: string,
  issues: string[],
  allowEmpty = false,
): void {
  const val = obj[key];
  if (typeof val !== "string" || (!allowEmpty && val.trim().length === 0)) {
    issues.push(`${path}.${key} must be a non-empty string`);
  }
}

function checkHex(
  obj: UnknownRecord,
  key: string,
  path: string,
  issues: string[],
): void {
  const val = obj[key];
  if (typeof val !== "string" || !HEX_COLOR_RE.test(val)) {
    issues.push(`${path}.${key} must be a 6-digit hex color (e.g. "#2563eb")`);
  }
}

function checkPositiveInt(
  obj: UnknownRecord,
  key: string,
  path: string,
  issues: string[],
): void {
  const val = obj[key];
  if (typeof val !== "number" || !Number.isInteger(val) || val <= 0) {
    issues.push(`${path}.${key} must be a positive integer`);
  }
}

function checkOneOf(
  obj: UnknownRecord,
  key: string,
  allowed: readonly string[],
  path: string,
  issues: string[],
): void {
  const val = obj[key];
  if (typeof val !== "string" || !allowed.includes(val)) {
    issues.push(`${path}.${key} must be one of: ${allowed.join(", ")}`);
  }
}

function checkAppearance(raw: unknown, path: string, issues: string[]): void {
  if (!isRecord(raw)) {
    issues.push(`${path} must be an object`);
    return;
  }
  checkOneOf(raw, "build", BUILD_IDS, path, issues);
  checkOneOf(raw, "hair", HAIR_IDS, path, issues);
  checkOneOf(raw, "headgear", HEADGEAR_IDS, path, issues);
  checkOneOf(raw, "prop", PROP_IDS, path, issues);
  for (const k of ["skin", "top", "trim", "pants", "hairColor", "headgearColor"]) {
    checkHex(raw, k, path, issues);
  }
  for (const k of ["eyebrows", "glasses"]) {
    if (typeof raw[k] !== "boolean") issues.push(`${path}.${k} must be true or false`);
  }
  if (typeof raw.height !== "number" || raw.height < 0.7 || raw.height > 1.3) {
    issues.push(`${path}.height must be a number from 0.7 to 1.3`);
  }
}

function checkStringArray(
  val: unknown,
  path: string,
  issues: string[],
  minLength = 1,
): void {
  if (!Array.isArray(val) || val.length < minLength) {
    issues.push(`${path} must be an array of at least ${minLength} string(s)`);
    return;
  }
  val.forEach((item, idx) => {
    if (typeof item !== "string" || item.trim().length === 0) {
      issues.push(`${path}[${idx}] must be a non-empty string`);
    }
  });
}

function checkBarkMap(
  obj: unknown,
  keys: readonly string[],
  path: string,
  issues: string[],
): void {
  if (!isRecord(obj)) {
    issues.push(`${path} must be an object`);
    return;
  }
  for (const k of keys) {
    checkStringArray(obj[k], `${path}.${k}`, issues, 1);
  }
}

function checkIdSet<T extends string>(
  items: unknown,
  requiredIds: readonly T[],
  path: string,
  issues: string[],
  validateItem: (item: UnknownRecord, itemPath: string) => void,
): void {
  if (!Array.isArray(items)) {
    issues.push(`${path} must be an array`);
    return;
  }
  const seen = new Set<string>();
  const allowed = new Set<string>(requiredIds);

  items.forEach((rawItem, idx) => {
    const itemPath = `${path}[${idx}]`;
    if (!isRecord(rawItem)) {
      issues.push(`${itemPath} must be an object`);
      return;
    }
    const id = rawItem.id;
    if (typeof id !== "string" || !allowed.has(id)) {
      issues.push(`${itemPath}.id ("${String(id)}") is not a recognized ID`);
    } else if (seen.has(id)) {
      issues.push(`${itemPath}.id ("${id}") is duplicated`);
    } else {
      seen.add(id);
    }
    validateItem(rawItem, itemPath);
  });

  for (const reqId of requiredIds) {
    if (!seen.has(reqId)) {
      issues.push(`${path} is missing required entry "${reqId}"`);
    }
  }
}

export function validateThemeConfig(raw: unknown): ThemeConfig {
  const issues: string[] = [];

  if (!isRecord(raw)) {
    throw new ThemeValidationError(["Root theme payload must be a JSON object"]);
  }

  if (!isRecord(raw.meta)) {
    issues.push("meta must be an object");
  } else {
    const m = raw.meta;
    checkString(m, "themeId", "meta", issues);
    checkString(m, "version", "meta", issues);
    checkString(m, "gameTitle", "meta", issues);
    checkString(m, "subtitle", "meta", issues);
    checkString(m, "dateLabel", "meta", issues);
    checkString(m, "disclaimer", "meta", issues);
    checkString(m, "promoBoardTitle", "meta", issues);

    if (!Array.isArray(m.promoLinks)) {
      issues.push("meta.promoLinks must be an array");
    } else {
      m.promoLinks.forEach((link, idx) => {
        const p = `meta.promoLinks[${idx}]`;
        if (!isRecord(link)) {
          issues.push(`${p} must be an object`);
          return;
        }
        checkString(link, "label", p, issues);
        checkString(link, "url", p, issues);
        checkPositiveInt(link, "footnoteNum", p, issues);
      });
    }

    checkStringArray(m.fromTheSource, "meta.fromTheSource", issues);
    checkStringArray(m.houseRules, "meta.houseRules", issues);

    if (!isRecord(m.footnotes)) {
      issues.push("meta.footnotes must be an object");
    } else {
      for (const fk of FOOTNOTE_KEYS) {
        checkString(m.footnotes, fk, "meta.footnotes", issues);
      }
    }
  }

  if (!isRecord(raw.terminology)) {
    issues.push("terminology must be an object");
  } else {
    const t = raw.terminology;
    for (const field of [
      "matchName",
      "refereeTitle",
      "terminalTitle",
      "ammoUnitSingular",
      "ammoUnitPlural",
      "tiltMeterLabel",
      "meltdownLabel",
      "breakButtonLabel",
    ]) {
      checkString(t, field, "terminology", issues);
    }
    if (t.truceCapLabel !== undefined) {
      checkString(t, "truceCapLabel", "terminology", issues);
    }
    if (t.ledgerTitle !== undefined) {
      checkString(t, "ledgerTitle", "terminology", issues);
    }
    if (!isRecord(t.targetTypes)) {
      issues.push("terminology.targetTypes must be an object");
    } else {
      for (const tid of TARGET_TYPE_IDS) {
        const tt = t.targetTypes[tid];
        const p = `terminology.targetTypes.${tid}`;
        if (!isRecord(tt)) {
          issues.push(`${p} must be an object`);
        } else {
          checkString(tt, "label", p, issues);
          checkString(tt, "code", p, issues);
          checkOneOf(tt, "prop", TARGET_PROP_IDS, p, issues);
          checkString(tt, "description", p, issues);
        }
      }
    }
  }

  if (!isRecord(raw.ui)) {
    issues.push("ui must be an object");
  } else {
    for (const key of UI_KEYS) checkString(raw.ui, key, "ui", issues);
  }

  if (!isRecord(raw.factions)) {
    issues.push("factions must be an object");
  } else {
    const allowedPerks = new Set<string>(PERK_IDS);
    const allowedNeuroses = new Set<string>(NEUROSIS_IDS);

    for (const fid of FACTION_IDS) {
      const f = raw.factions[fid];
      const p = `factions.${fid}`;
      if (!isRecord(f)) {
        issues.push(`${p} must be an object`);
        continue;
      }
      if (f.id !== fid) issues.push(`${p}.id must equal "${fid}"`);
      checkString(f, "code", p, issues);
      checkString(f, "displayName", p, issues);
      checkString(f, "leaderName", p, issues);
      checkStringArray(f.subordinates, `${p}.subordinates`, issues, 0);
      checkPositiveInt(f, "startingBalls", p, issues);
      checkPositiveInt(f, "turnLaunchCap", p, issues);
      checkString(f, "archetype", p, issues);

      if (!isRecord(f.palette)) {
        issues.push(`${p}.palette must be an object`);
      } else {
        checkHex(f.palette, "primary", `${p}.palette`, issues);
        checkHex(f.palette, "secondary", `${p}.palette`, issues);
        checkHex(f.palette, "accent", `${p}.palette`, issues);
        checkHex(f.palette, "skin", `${p}.palette`, issues);
      }

      checkAppearance(f.appearance, `${p}.appearance`, issues);
      checkOneOf(f, "launcher", ["leader", "companion"], p, issues);
      if (f.companion !== null) {
        if (!isRecord(f.companion)) {
          issues.push(`${p}.companion must be an object or null`);
        } else {
          checkString(f.companion, "name", `${p}.companion`, issues);
          checkAppearance(f.companion.appearance, `${p}.companion.appearance`, issues);
        }
      } else if (f.launcher === "companion") {
        issues.push(`${p}.launcher is "companion" but there is no companion`);
      }

      if (!isRecord(f.perk)) {
        issues.push(`${p}.perk must be an object`);
      } else {
        if (typeof f.perk.id !== "string" || !allowedPerks.has(f.perk.id)) {
          issues.push(`${p}.perk.id ("${String(f.perk.id)}") is invalid`);
        }
        checkString(f.perk, "name", `${p}.perk`, issues);
        checkString(f.perk, "description", `${p}.perk`, issues);
      }

      if (!isRecord(f.neurosis)) {
        issues.push(`${p}.neurosis must be an object`);
      } else {
        if (
          typeof f.neurosis.id !== "string" ||
          !allowedNeuroses.has(f.neurosis.id)
        ) {
          issues.push(`${p}.neurosis.id ("${String(f.neurosis.id)}") is invalid`);
        }
        checkString(f.neurosis, "name", `${p}.neurosis`, issues);
        checkString(f.neurosis, "description", `${p}.neurosis`, issues);
      }

      checkBarkMap(f.barks, FACTION_BARK_EVENTS, `${p}.barks`, issues);
    }
  }

  if (!isRecord(raw.sideline)) {
    issues.push("sideline must be an object");
  } else {
    const s = raw.sideline;
    if (!isRecord(s.gamestat)) {
      issues.push("sideline.gamestat must be an object");
    } else {
      const g = s.gamestat;
      checkString(g, "id", "sideline.gamestat", issues);
      checkString(g, "name", "sideline.gamestat", issues);
      checkString(g, "title", "sideline.gamestat", issues);
      if (!isRecord(g.palette)) {
        issues.push("sideline.gamestat.palette must be an object");
      } else {
        checkHex(g.palette, "primary", "sideline.gamestat.palette", issues);
        checkHex(g.palette, "accent", "sideline.gamestat.palette", issues);
        checkHex(g.palette, "skin", "sideline.gamestat.palette", issues);
      }
      checkAppearance(g.appearance, "sideline.gamestat.appearance", issues);
      checkBarkMap(g.barks, GAMESTAT_BARK_EVENTS, "sideline.gamestat.barks", issues);
    }

    if (!isRecord(s.tutorialGuide)) {
      issues.push("sideline.tutorialGuide must be an object");
    } else {
      const tg = s.tutorialGuide;
      checkString(tg, "id", "sideline.tutorialGuide", issues);
      checkString(tg, "name", "sideline.tutorialGuide", issues);
      checkString(tg, "title", "sideline.tutorialGuide", issues);
      if (!isRecord(tg.palette)) {
        issues.push("sideline.tutorialGuide.palette must be an object");
      } else {
        checkHex(tg.palette, "primary", "sideline.tutorialGuide.palette", issues);
        checkHex(tg.palette, "accent", "sideline.tutorialGuide.palette", issues);
        checkHex(tg.palette, "skin", "sideline.tutorialGuide.palette", issues);
      }
      if (!Array.isArray(tg.tutorialSteps) || tg.tutorialSteps.length === 0) {
        issues.push("sideline.tutorialGuide.tutorialSteps must be a non-empty array");
      } else {
        tg.tutorialSteps.forEach((step, idx) => {
          const sp = `sideline.tutorialGuide.tutorialSteps[${idx}]`;
          if (!isRecord(step)) {
            issues.push(`${sp} must be an object`);
            return;
          }
          checkPositiveInt(step, "step", sp, issues);
          checkString(step, "title", sp, issues);
          checkString(step, "text", sp, issues);
        });
      }
      checkBarkMap(
        tg.interjections,
        TUTORIAL_INTERJECTION_EVENTS,
        "sideline.tutorialGuide.interjections",
        issues,
      );
    }

    if (!isRecord(s.commentator)) {
      issues.push("sideline.commentator must be an object");
    } else {
      const c = s.commentator;
      checkString(c, "id", "sideline.commentator", issues);
      checkString(c, "name", "sideline.commentator", issues);
      checkString(c, "title", "sideline.commentator", issues);
      checkBarkMap(c.playByPlay, COMMENTATOR_EVENTS, "sideline.commentator.playByPlay", issues);
    }

    if (!isRecord(s.facultyThreat)) {
      issues.push("sideline.facultyThreat must be an object");
    } else {
      const ft = s.facultyThreat;
      checkString(ft, "id", "sideline.facultyThreat", issues);
      checkString(ft, "name", "sideline.facultyThreat", issues);
      checkString(ft, "title", "sideline.facultyThreat", issues);
      checkBarkMap(ft.warnings, FACULTY_WARNING_EVENTS, "sideline.facultyThreat.warnings", issues);
    }

    if (!Array.isArray(s.spectators)) {
      issues.push("sideline.spectators must be an array");
    } else {
      s.spectators.forEach((spec, idx) => {
        const p = `sideline.spectators[${idx}]`;
        if (!isRecord(spec)) {
          issues.push(`${p} must be an object`);
          return;
        }
        checkString(spec, "id", p, issues);
        checkString(spec, "name", p, issues);
        checkOneOf(spec, "temperament", TEMPERAMENT_IDS, p, issues);
        checkAppearance(spec.appearance, `${p}.appearance`, issues);
      });
    }
  }

  checkIdSet(raw.disputes, DISPUTE_IDS, "disputes", issues, (d, p) => {
    checkString(d, "title", p, issues);
    checkString(d, "triggerHint", p, issues);
    checkString(d, "flavor", p, issues);
    checkString(d, "pemulisComment", p, issues);
    for (const rk of ["rulingA", "rulingB"] as const) {
      const r = d[rk];
      if (!isRecord(r)) {
        issues.push(`${p}.${rk} must be an object`);
      } else {
        checkString(r, "label", `${p}.${rk}`, issues);
        checkString(r, "effectSummary", `${p}.${rk}`, issues);
        checkString(r, "verdictText", `${p}.${rk}`, issues);
      }
    }
  });

  checkIdSet(raw.hazards, HAZARD_IDS, "hazards", issues, (h, p) => {
    checkString(h, "title", p, issues);
    checkString(h, "announcement", p, issues);
    checkString(h, "effectSummary", p, issues);
    checkString(h, "troeltschComment", p, issues);
  });

  checkIdSet(raw.bulletins, BULLETIN_IDS, "bulletins", issues, (b, p) => {
    checkString(b, "headline", p, issues);
    checkString(b, "flavor", p, issues);
    checkString(b, "effectSummary", p, issues);
  });

  if (!isRecord(raw.endings)) {
    issues.push("endings must be an object");
  } else {
    for (const eid of ENDING_IDS) {
      const e = raw.endings[eid];
      const p = `endings.${eid}`;
      if (!isRecord(e)) {
        issues.push(`${p} must be an object`);
      } else {
        checkString(e, "title", p, issues);
        checkString(e, "subtitle", p, issues);
        checkString(e, "epilogue", p, issues);
      }
    }
  }

  if (issues.length > 0) {
    throw new ThemeValidationError(issues);
  }

  return raw as unknown as ThemeConfig;
}
