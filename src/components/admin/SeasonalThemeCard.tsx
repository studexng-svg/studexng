// src/components/admin/SeasonalThemeCard.tsx
// Admin switches for the storefront season themes. Backed by
// PlatformSettings.christmas_theme_enabled / easter_theme_enabled; the backend
// keeps them exclusive (switching one on switches the other off).
"use client";

import { useEffect, useState } from "react";
import { Flower2, Snowflake, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useSiteConfig, type SiteConfig } from "@/lib/seasonal";

type Key = keyof SiteConfig;

const ROWS: { key: Key; label: string; desc: string; icon: LucideIcon; tile: string; iconColor: string; on: string; name: string }[] = [
  {
    key: "christmas_theme_enabled", name: "Christmas",
    label: "Christmas season theme",
    desc: "Santa hat on the logo, light snowfall and a greetings ribbon.",
    icon: Snowflake, tile: "#14532D", iconColor: "#F4D58D", on: "#C8102E",
  },
  {
    key: "easter_theme_enabled", name: "Easter",
    label: "Easter season theme",
    desc: "Bunny ears on the logo, drifting spring petals and an Easter ribbon.",
    icon: Flower2, tile: "#F3E8FF", iconColor: "#DB2777", on: "#8B5CF6",
  },
];

export default function SeasonalThemeCard() {
  const [state, setState] = useState<SiteConfig | null>(null);
  const [saving, setSaving] = useState<Key | null>(null);
  const setSiteConfig = useSiteConfig(s => s.set);

  useEffect(() => {
    api.admin.platformSettings()
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d && typeof d.christmas_theme_enabled === "boolean") {
          setState({ christmas_theme_enabled: d.christmas_theme_enabled, easter_theme_enabled: !!d.easter_theme_enabled });
        }
      })
      .catch(() => {});
  }, []);

  const toggle = async (row: (typeof ROWS)[number]) => {
    if (!state || saving) return;
    const next = !state[row.key];
    setSaving(row.key);
    try {
      const r = await api.admin.updatePlatformSettings({ [row.key]: next });
      const d = await r.json().catch(() => null);
      if (!r.ok || typeof d?.[row.key] !== "boolean") {
        toast.error(d?.error || `Could not update the ${row.name} theme.`);
        return;
      }
      const updated: SiteConfig = { christmas_theme_enabled: d.christmas_theme_enabled, easter_theme_enabled: d.easter_theme_enabled };
      setState(updated);
      setSiteConfig(updated);
      toast.success(next ? `${row.name} theme is live on the site.` : `${row.name} theme switched off.`);
    } catch {
      toast.error("Network error.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="bg-white border border-stone-200 rounded-2xl shadow-sm divide-y divide-stone-100">
      <div className="px-4 pt-3 pb-2">
        <p className="text-teal-600 text-xs tracking-[0.2em] uppercase font-semibold">Seasonal themes</p>
        <p className="text-[11px] text-stone-400 mt-0.5">One season at a time. Turning one on turns the other off.</p>
      </div>
      {ROWS.map(row => {
        const enabled = !!state?.[row.key];
        const Icon = row.icon;
        return (
          <div key={row.key} className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: row.tile }}>
              <Icon className="w-5 h-5" style={{ color: row.iconColor }} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-stone-900 text-sm">{row.label}</p>
              <p className="text-xs text-stone-500 mt-0.5">{row.desc}</p>
            </div>
            <button
              type="button" role="switch" aria-checked={enabled} aria-label={row.label}
              onClick={() => toggle(row)} disabled={!state || saving !== null}
              className="relative w-12 h-7 rounded-full transition-colors flex-shrink-0 disabled:opacity-50"
              style={{ background: enabled ? row.on : "#D6D3D1" }}
            >
              <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-5" : ""}`} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
