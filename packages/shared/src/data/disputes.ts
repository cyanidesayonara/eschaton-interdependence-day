// packages/shared/src/data/disputes.ts

import type { BulletinId, DisputeId, HazardId } from "../types/theme";

export interface DisputeMechanicSpec {
  readonly id: DisputeId;
  readonly chaosRuling: "A" | "B";
  readonly strictRuling: "A" | "B";
  /** The outcome whoever files this dispute is hoping for. */
  readonly filerRuling: "A" | "B";
}

export const DISPUTE_MECHANICS: Record<DisputeId, DisputeMechanicSpec> = {
  dispute_snow_winter: { id: "dispute_snow_winter", strictRuling: "A", chaosRuling: "B", filerRuling: "B" },
  dispute_karachi_graze: { id: "dispute_karachi_graze", strictRuling: "A", chaosRuling: "B", filerRuling: "B" },
  dispute_player_gear: { id: "dispute_player_gear", strictRuling: "A", chaosRuling: "B", filerRuling: "A" },
  dispute_wind_drift: { id: "dispute_wind_drift", strictRuling: "A", chaosRuling: "B", filerRuling: "A" },
  dispute_foot_fault: { id: "dispute_foot_fault", strictRuling: "A", chaosRuling: "B", filerRuling: "A" },
  dispute_bald_dud: { id: "dispute_bald_dud", strictRuling: "A", chaosRuling: "B", filerRuling: "A" },
  dispute_white_beanie: { id: "dispute_white_beanie", strictRuling: "A", chaosRuling: "B", filerRuling: "A" },
  dispute_umbrella_typo: { id: "dispute_umbrella_typo", strictRuling: "A", chaosRuling: "B", filerRuling: "B" },
};

export const ALL_HAZARD_IDS: readonly HazardId[] = [
  "hazard_crosswind_squall",
  "hazard_melting_snow",
  "hazard_flat_bucket",
  "hazard_faculty_footsteps",
  "hazard_pavilion_clatter",
];

export const ALL_BULLETIN_IDS: readonly BulletinId[] = [
  "bulletin_albania",
  "bulletin_flat_tire",
  "bulletin_provo",
  "bulletin_refrigerator",
  "bulletin_red_sea",
];
