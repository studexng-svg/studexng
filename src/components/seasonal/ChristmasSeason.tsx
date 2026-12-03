// src/components/seasonal/ChristmasSeason.tsx
// Site-wide Christmas layer, driven by the admin switch (PlatformSettings.
// christmas_theme_enabled via GET /api/site-config/). Renders nothing when off.
//
//  - Greetings ribbon: a slim evergreen bar at the top of storefront pages,
//    dismissible for the rest of the browser session.
//  - Snowfall: a single fixed canvas behind nothing interactive
//    (pointer-events: none). Light by design: few flakes, slow drift. Skipped
//    entirely for prefers-reduced-motion, paused while the tab is hidden.
//
// Santa hats on the logo are separate (components/seasonal/SantaHat.tsx).
"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Snowflake, X } from "lucide-react";
import { useChristmas, useSiteConfig } from "@/lib/seasonal";

const RIBBON_DISMISS_KEY = "studex:xmas-ribbon-dismissed";

// Admin and focused flows (auth, checkout, maintenance) stay undecorated.
function isQuietRoute(pathname: string | null): boolean {
  if (!pathname) return true;
  return (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/maintenance") ||
    pathname.startsWith("/rider")
  );
}

function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let width = 0, height = 0, raf = 0, last = performance.now();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    type Flake = { x: number; y: number; r: number; vy: number; sway: number; phase: number; a: number };
    let flakes: Flake[] = [];

    const spawn = (anywhere: boolean): Flake => ({
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : -10,
      r: 1.2 + Math.random() * 2.3,
      vy: 18 + Math.random() * 28,            // px per second
      sway: 10 + Math.random() * 18,
      phase: Math.random() * Math.PI * 2,
      a: 0.35 + Math.random() * 0.4,
    });

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = width < 640 ? 22 : 45;
      flakes = Array.from({ length: count }, () => spawn(true));
    };

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.y += f.vy * dt;
        f.phase += dt * 0.8;
        if (f.y > height + 10) Object.assign(f, spawn(false));
        const x = f.x + Math.sin(f.phase) * f.sway;
        // Soft slate-blue flakes with a white core: visible on the light
        // #F5F5F5 background and in dark mode alike.
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(148, 163, 184, ${f.a})`;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, f.y, f.r * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.a + 0.2})`;
        ctx.fill();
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
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="fixed inset-0 pointer-events-none z-[45]" />;
}

function GreetingsRibbon() {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try { setHidden(sessionStorage.getItem(RIBBON_DISMISS_KEY) === "1"); } catch { setHidden(false); }
  }, []);
  if (hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try { sessionStorage.setItem(RIBBON_DISMISS_KEY, "1"); } catch { /* private mode */ }
  };

  return (
    <div
      role="note"
      className="relative w-full text-white text-xs sm:text-[13px] font-medium"
      style={{ background: "linear-gradient(90deg, #0F3D2E 0%, #14532D 50%, #0F3D2E 100%)" }}
    >
      {/* thin festive red rule along the bottom edge */}
      <div className="absolute inset-x-0 bottom-0 h-[2px]" style={{ background: "linear-gradient(90deg, transparent, #C8102E, transparent)" }} />
      <div className="max-w-7xl mx-auto px-10 py-2 flex items-center justify-center gap-2 text-center">
        <Snowflake className="w-3.5 h-3.5 text-[#F4D58D] flex-shrink-0" />
        <span>
          Season&apos;s greetings from <span className="font-bold">StudEx</span>. Happy holidays and a bright new year.
        </span>
        <Snowflake className="w-3.5 h-3.5 text-[#F4D58D] flex-shrink-0 hidden sm:block" />
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss holiday message"
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-white/70 hover:text-white hover:bg-white/10 transition"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/** Mount once, in the root layout. Loads the switch for the whole app (hats included). */
export default function ChristmasSeason() {
  const load = useSiteConfig(s => s.load);
  const on = useChristmas();
  const pathname = usePathname();

  useEffect(() => { load(); }, [load]);

  if (!on || isQuietRoute(pathname)) return null;
  return (
    <>
      <GreetingsRibbon />
      <Snowfall />
    </>
  );
}
