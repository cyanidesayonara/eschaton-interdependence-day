import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FACTION_IDS, validateThemeConfig } from "./theme";

const currentDir = dirname(fileURLToPath(import.meta.url));

describe("Theme JSON validation (canon.json & original.json)", () => {
  for (const filename of ["canon.json", "original.json"]) {
    it(`strictly validates ${filename} and confirms the 400-ball pool`, () => {
      const raw = JSON.parse(
        readFileSync(
          resolve(currentDir, `../../../../apps/client/public/themes/${filename}`),
          "utf-8",
        ),
      );
      const theme = validateThemeConfig(raw);
      const totalBalls = FACTION_IDS.reduce(
        (sum, id) => sum + theme.factions[id].startingBalls,
        0,
      );
      expect(totalBalls).toBe(400);
    });
  }
});
