// apps/client/src/theme/ThemeLoader.ts

import {
  type BulletinId,
  type BulletinTheme,
  type CommentatorEvent,
  type DisputeId,
  type DisputeTheme,
  type EndingId,
  type EndingTheme,
  type FactionBarkEvent,
  type FactionId,
  type FactionTheme,
  type FacultyWarningEvent,
  type GamestatBarkEvent,
  type HazardId,
  type HazardTheme,
  type ThemeConfig,
  type TutorialInterjectionEvent,
  type UiKey,
  validateThemeConfig,
} from "@shared/types/theme";

const ALLOWED_THEMES = new Set(["canon", "original"] as const);
export type AvailableThemeId = "canon" | "original";

function resolveDefaultThemeId(): AvailableThemeId {
  if (typeof window !== "undefined") {
    const queryTheme = new URLSearchParams(window.location.search).get("theme");
    if (queryTheme && ALLOWED_THEMES.has(queryTheme as AvailableThemeId)) {
      return queryTheme as AvailableThemeId;
    }
  }
  const envTheme = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_THEME;
  if (envTheme && ALLOWED_THEMES.has(envTheme as AvailableThemeId)) {
    return envTheme as AvailableThemeId;
  }
  return "canon";
}

export function formatUi(
  theme: ThemeConfig,
  key: UiKey,
  vars: Record<string, string | number> = {},
): string {
  return theme.ui[key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

export class ThemeStore {
  public readonly config: ThemeConfig;
  private readonly disputesById: ReadonlyMap<DisputeId, DisputeTheme>;
  private readonly hazardsById: ReadonlyMap<HazardId, HazardTheme>;
  private readonly bulletinsById: ReadonlyMap<BulletinId, BulletinTheme>;
  private readonly lastPickedIndex = new Map<string, number>();

  constructor(config: ThemeConfig) {
    this.config = config;
    this.disputesById = new Map(config.disputes.map((d) => [d.id, d]));
    this.hazardsById = new Map(config.hazards.map((h) => [h.id, h]));
    this.bulletinsById = new Map(config.bulletins.map((b) => [b.id, b]));
  }

  /** A themed interface string with its `{placeholders}` filled in. */
  public t(key: UiKey, vars: Record<string, string | number> = {}): string {
    return formatUi(this.config, key, vars);
  }

  public getFaction(id: FactionId): FactionTheme {
    return this.config.factions[id];
  }

  public getDispute(id: DisputeId): DisputeTheme {
    const item = this.disputesById.get(id);
    if (!item) throw new Error(`Dispute "${id}" missing from loaded theme`);
    return item;
  }

  public getHazard(id: HazardId): HazardTheme {
    const item = this.hazardsById.get(id);
    if (!item) throw new Error(`Hazard "${id}" missing from loaded theme`);
    return item;
  }

  public getBulletin(id: BulletinId): BulletinTheme {
    const item = this.bulletinsById.get(id);
    if (!item) throw new Error(`Bulletin "${id}" missing from loaded theme`);
    return item;
  }

  public getEnding(id: EndingId): EndingTheme {
    return this.config.endings[id];
  }

  public pickFactionBark(
    factionId: FactionId,
    event: FactionBarkEvent,
    rng: () => number = Math.random,
  ): string {
    return this.pickWithoutRepeat(
      `faction:${factionId}:${event}`,
      this.config.factions[factionId].barks[event],
      rng,
    );
  }

  public pickGamestatBark(
    event: GamestatBarkEvent,
    rng: () => number = Math.random,
  ): string {
    return this.pickWithoutRepeat(
      `gamestat:${event}`,
      this.config.sideline.gamestat.barks[event],
      rng,
    );
  }

  public pickTutorialInterjection(
    event: TutorialInterjectionEvent,
    rng: () => number = Math.random,
  ): string {
    return this.pickWithoutRepeat(
      `guide:${event}`,
      this.config.sideline.tutorialGuide.interjections[event],
      rng,
    );
  }

  public pickCommentatorLine(
    event: CommentatorEvent,
    rng: () => number = Math.random,
  ): string {
    return this.pickWithoutRepeat(
      `commentator:${event}`,
      this.config.sideline.commentator.playByPlay[event],
      rng,
    );
  }

  public pickFacultyWarning(
    event: FacultyWarningEvent,
    rng: () => number = Math.random,
  ): string {
    return this.pickWithoutRepeat(
      `faculty:${event}`,
      this.config.sideline.facultyThreat.warnings[event],
      rng,
    );
  }

  private pickWithoutRepeat(
    cacheKey: string,
    pool: readonly string[],
    rng: () => number,
  ): string {
    if (pool.length === 0) return "";
    if (pool.length === 1) return pool[0] ?? "";
    const prevIdx = this.lastPickedIndex.get(cacheKey);
    let idx = Math.floor(rng() * pool.length);
    if (idx === prevIdx) idx = (idx + 1) % pool.length;
    this.lastPickedIndex.set(cacheKey, idx);
    return pool[idx] ?? pool[0] ?? "";
  }
}

let activeStore: ThemeStore | null = null;
const pendingLoads = new Map<string, Promise<ThemeStore>>();

export async function loadTheme(
  themeId: AvailableThemeId = resolveDefaultThemeId(),
): Promise<ThemeStore> {
  if (activeStore && activeStore.config.meta.themeId === themeId) {
    return activeStore;
  }
  const inFlight = pendingLoads.get(themeId);
  if (inFlight) return inFlight;

  const url = `./themes/${themeId}.json`;
  const loadPromise = (async () => {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`Failed to fetch theme "${themeId}" from ${url} (HTTP ${response.status})`);
    }
    const rawJson: unknown = await response.json();
    const store = new ThemeStore(validateThemeConfig(rawJson));
    activeStore = store;
    return store;
  })();

  pendingLoads.set(themeId, loadPromise);
  try {
    return await loadPromise;
  } finally {
    pendingLoads.delete(themeId);
  }
}

export function getThemeStore(): ThemeStore {
  if (!activeStore) {
    throw new Error("ThemeStore accessed before loadTheme() completed.");
  }
  return activeStore;
}
