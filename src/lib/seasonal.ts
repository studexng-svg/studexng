// src/lib/seasonal.ts
// Storefront seasonal switches set by admins (Christmas, Easter). One fetch per
// page load, shared by every component, mirrored to localStorage so a returning
// visitor sees the theme on first paint instead of after the request lands.
import { create } from "zustand";
import { BASE_URL } from "@/lib/api";

const STORAGE_KEY = "studex:site-config";

import { type SiteConfig, type Season, seasonFromConfig } from "@/lib/season";
export type { SiteConfig, Season };

const DEFAULTS: SiteConfig = { christmas_theme_enabled: false, easter_theme_enabled: false };

function readCached(): SiteConfig {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

interface SiteConfigState extends SiteConfig {
  loaded: boolean;
  load: () => Promise<void>;
  set: (patch: Partial<SiteConfig>) => void;
}

let inflight: Promise<void> | null = null;

export const useSiteConfig = create<SiteConfigState>((setState, getState) => ({
  ...DEFAULTS,
  loaded: false,
  load: () => {
    if (getState().loaded) return Promise.resolve();
    if (inflight) return inflight;
    setState(readCached());
    inflight = fetch(`${BASE_URL}/api/site-config/`)
      .then(r => (r.ok ? r.json() : null))
      .then((data: Partial<SiteConfig> | null) => {
        if (data) getState().set(data);
        setState({ loaded: true });
      })
      .catch(() => { /* offline: keep the cached value */ })
      .finally(() => { inflight = null; });
    return inflight;
  },
  // Also used by the admin switches so a change is visible without a reload.
  set: (patch) => {
    const s = getState();
    const next: SiteConfig = {
      christmas_theme_enabled: s.christmas_theme_enabled,
      easter_theme_enabled: s.easter_theme_enabled,
      ...patch,
    };
    setState(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  },
}));

/** The season the admin has switched on, or null. */
export function useSeason(): Season | null {
  return useSiteConfig(s => seasonFromConfig(s));
}
