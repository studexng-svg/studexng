// src/components/seasonal/SantaHat.tsx
// Santa hat that sits on the corner of the StudEx logo while the Christmas
// theme is on. Place inside a `relative` wrapper around the logo box (the box
// itself clips with overflow-hidden, so the hat must live outside it).
"use client";

import { useChristmas } from "@/lib/seasonal";

export default function SantaHat({ className = "-top-3 -left-2.5 w-6" }: { className?: string }) {
  const on = useChristmas();
  if (!on) return null;
  return (
    <svg
      viewBox="0 0 64 56"
      aria-hidden="true"
      className={`absolute pointer-events-none z-10 drop-shadow-sm -rotate-[22deg] ${className}`}
    >
      {/* body */}
      <path d="M10 40 C 14 20, 30 6, 46 8 C 54 9, 58 16, 56 26 L 52 40 Z" fill="#C8102E" />
      <path d="M46 8 C 54 9, 58 16, 56 26 L 52 40 L 44 40 C 48 30, 50 18, 46 8 Z" fill="#9B0B22" opacity="0.55" />
      {/* tip drooping to the pom */}
      <path d="M46 8 C 54 6, 60 12, 58 24" stroke="#C8102E" strokeWidth="6" fill="none" strokeLinecap="round" />
      {/* fur trim */}
      <rect x="4" y="36" width="54" height="13" rx="6.5" fill="#FFFFFF" />
      <rect x="4" y="36" width="54" height="13" rx="6.5" fill="none" stroke="#E7E5E4" strokeWidth="1" />
      {/* pom-pom */}
      <circle cx="58" cy="26" r="6" fill="#FFFFFF" stroke="#E7E5E4" strokeWidth="1" />
    </svg>
  );
}
