// src/components/admin/ChristmasThemeCard.tsx
// Admin switch for the storefront Christmas theme (Santa hat on the logo,
// snowfall, greetings ribbon). Backed by PlatformSettings.christmas_theme_enabled.
"use client";

import { useEffect, useState } from "react";
import { Snowflake } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useSiteConfig } from "@/lib/seasonal";

export default function ChristmasThemeCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const setSiteConfig = useSiteConfig(s => s.set);

  useEffect(() => {
    api.admin.platformSettings()
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d && typeof d.christmas_theme_enabled === "boolean") setEnabled(d.christmas_theme_enabled); })
      .catch(() => {});
  }, []);

  const toggle = async () => {
    if (enabled === null || saving) return;
    const next = !enabled;
    setSaving(true);
    try {
      const r = await api.admin.updatePlatformSettings({ christmas_theme_enabled: next });
      const d = await r.json().catch(() => null);
      if (!r.ok || typeof d?.christmas_theme_enabled !== "boolean") {
        toast.error(d?.error || "Could not update the Christmas theme.");
        return;
      }
      setEnabled(d.christmas_theme_enabled);
      setSiteConfig({ christmas_theme_enabled: d.christmas_theme_enabled });
      toast.success(d.christmas_theme_enabled ? "Christmas theme is live on the site." : "Christmas theme switched off.");
    } catch {
      toast.error("Network error.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "#14532D" }}>
        <Snowflake className="w-5 h-5 text-[#F4D58D]" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-stone-900 text-sm">Christmas season theme</p>
        <p className="text-xs text-stone-500 mt-0.5">
          Santa hat on the logo, light snowfall and a greetings ribbon across the storefront.
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={!!enabled}
        aria-label="Christmas season theme"
        onClick={toggle}
        disabled={enabled === null || saving}
        className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 disabled:opacity-50 ${enabled ? "bg-[#C8102E]" : "bg-stone-300"}`}
      >
        <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-5" : ""}`} />
      </button>
    </div>
  );
}
