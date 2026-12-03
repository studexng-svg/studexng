// src/components/seasonal/SeasonalLayer.tsx
// Site-wide seasonal layer, driven by the admin switches (PlatformSettings.
// christmas_theme_enabled / easter_theme_enabled via GET /api/site-config/).
// Renders nothing when no season is on.
//
//  - Greetings ribbon: a slim bar at the top of storefront pages, dismissible
//    for the rest of the browser session (per season).
//  - Ambient particles: one fixed canvas, pointer-events: none. Snow at
//    Christmas, pastel petals at Easter. Light by design: few particles, slow
//    drift. Skipped for prefers-reduced-motion, paused while the tab is hidden.
//
// The logo accent (Santa hat / bunny ears) is separate:
// components/seasonal/LogoSeasonAccent.tsx.
"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Flower2, Snowflake, X, type LucideIcon } from "lucide-react";
import { type Season, useSeason, useSiteConfig } from "@/lib/seasonal";

interface SeasonStyle {
  ribbonBg: string;
  ribbonRule: string;
  ribbonText: string;
  icon: LucideIcon;
  iconColor: string;
  message: React.ReactNode;
  particles: "snow" | "petals";
}

const SEASONS: Record<Season, SeasonStyle> = {
  christmas: {
    ribbonBg: "linear-gradient(90deg, #0F3D2E 0%, #14532D 50%, #0F3D2E 100%)",
    ribbonRule: "linear-gradient(90deg, transparent, #C8102E, transparent)",
    ribbonText: "#FFFFFF",
    icon: Snowflake,
    iconColor: "#F4D58D",
    message: <>Season&apos;s greetings from <span className="font-bold">StudEx</span>. Happy holidays and a bright new year.</>,
    particles: "snow",
  },
  easter: {
    ribbonBg: "linear-gradient(90deg, #F3E8FF 0%, #FCE7F3 50%, #ECFCCB 100%)",
    ribbonRule: "linear-gradient(90deg, transparent, #A78BFA, transparent)",
    ribbonText: "#4C1D95",
    icon: Flower2,
    iconColor: "#DB2777",
    message: <>Happy Easter from <span className="font-bold">StudEx</span>. Wishing you joy, peace and a fresh start.</>,
    particles: "petals",
  },
};

// Admin and focused flows (auth, maintenance, rider tools) stay undecorated.
// Cart and checkout are decorated: the canvas is pointer-events: none and sits
// below modals, so it never blocks paying (Paystack opens in its own iframe above).
function isQuietRoute(pathname: string | null): boolean {
  if (!pathname) return true;
  return (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/maintenance") ||
    pathname.startsWith("/rider")
  );
}

const PETAL_COLORS = ["#F9C6D3", "#E9D5FF", "#FDE68A", "#BBF7D0", "#FBCFE8"];

function Particles({ kind }: { kind: "snow" | "petals" }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let width = 0, height = 0, raf = 0, last = performance.now();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    type P = { x: number; y: number; r: number; vy: number; sway: number; phase: number; a: number; rot: number; spin: number; color: string };
    let items: P[] = [];

    const spawn = (anywhere: boolean): P => ({
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : -12,
      r: kind === "snow" ? 1.2 + Math.random() * 2.3 : 3 + Math.random() * 3,
      vy: kind === "snow" ? 18 + Math.random() * 28 : 14 + Math.random() * 18,
      sway: 10 + Math.random() * 22,
      phase: Math.random() * Math.PI * 2,
      a: kind === "snow" ? 0.35 + Math.random() * 0.4 : 0.55 + Math.random() * 0.3,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.6,
      color: PETAL_COLORS[Math.floor(Math.random() * PETAL_COLORS.length)],
    });

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const base = width < 640 ? 22 : 45;
      const count = kind === "snow" ? base : Math.round(base * 0.6); // petals are bigger; fewer of them
      items = Array.from({ length: count }, () => spawn(true));
    };

    const drawSnow = (p: P, x: number) => {
      // Slate-blue flake with a white core: visible on light and dark pages.
      ctx.beginPath();
      ctx.arc(x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(148, 163, 184, ${p.a})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, p.y, p.r * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${p.a + 0.2})`;
      ctx.fill();
    };

    const drawPetal = (p: P, x: number) => {
      ctx.save();
      ctx.translate(x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.a;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = "rgba(167, 139, 250, 0.35)";
      ctx.stroke();
      ctx.restore();
    };

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      ctx.clearRect(0, 0, width, height);
      for (const p of items) {
        p.y += p.vy * dt;
        p.phase += dt * 0.8;
        p.rot += p.spin * dt;
        if (p.y > height + 12) Object.assign(p, spawn(false));
        const x = p.x + Math.sin(p.phase) * p.sway;
        if (kind === "snow") drawSnow(p, x); else drawPetal(p, x);
      }
      raf = requestAnimationFrame(frame);
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
    };

    resize();
    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [kind]);

  return <canvas ref={canvasRef} aria-hidden="true" className="fixed inset-0 pointer-events-none z-[45]" />;
}

function GreetingsRibbon({ season }: { season: Season }) {
  const style = SEASONS[season];
  const dismissKey = `studex:${season}-ribbon-dismissed`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try { setHidden(sessionStorage.getItem(dismissKey) === "1"); } catch { setHidden(false); }
  }, [dismissKey]);
  if (hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try { sessionStorage.setItem(dismissKey, "1"); } catch { /* private mode */ }
  };
  const Icon = style.icon;

  return (
    <div role="note" className="relative w-full text-xs sm:text-[13px] font-medium"
      style={{ background: style.ribbonBg, color: style.ribbonText }}>
      <div className="absolute inset-x-0 bottom-0 h-[2px]" style={{ background: style.ribbonRule }} />
      <div className="max-w-7xl mx-auto px-10 py-2 flex items-center justify-center gap-2 text-center">
        <Icon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: style.iconColor }} />
        <span>{style.message}</span>
        <Icon className="w-3.5 h-3.5 flex-shrink-0 hidden sm:block" style={{ color: style.iconColor }} />
      </div>
      <button type="button" onClick={dismiss} aria-label="Dismiss holiday message"
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full opacity-70 hover:opacity-100 hover:bg-black/5 transition">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/** Mount once, in the root layout. Loads the switches for the whole app (logo accents included). */
export default function SeasonalLayer() {
  const load = useSiteConfig(s => s.load);
  const season = useSeason();
  const pathname = usePathname();

  useEffect(() => { load(); }, [load]);

  if (!season || isQuietRoute(pathname)) return null;
  return (
    <>
      <GreetingsRibbon season={season} />
      <Particles key={season} kind={SEASONS[season].particles} />
    </>
  );
}
