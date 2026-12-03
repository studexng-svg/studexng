// src/lib/season.ts
// Pure season resolution, kept free of React/zustand so it is unit-testable.

export interface SiteConfig {
  christmas_theme_enabled: boolean;
  easter_theme_enabled: boolean;
}

export type Season = "christmas" | "easter";

/** The active season. The backend keeps them exclusive; Christmas wins if both ever arrive. */
export function seasonFromConfig(c: Partial<SiteConfig>): Season | null {
  if (c.christmas_theme_enabled) return "christmas";
  if (c.easter_theme_enabled) return "easter";
  return null;
}
