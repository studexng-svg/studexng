// src/components/seasonal/LogoSeasonAccent.tsx
// Seasonal accent that sits on the StudEx logo: a Santa hat at Christmas,
// bunny ears at Easter, nothing otherwise. Place inside a `relative` wrapper
// around the logo box (the box itself clips with overflow-hidden, so the
// accent must live outside it). `className` positions/sizes it per logo.
"use client";

import { useSeason } from "@/lib/seasonal";

function SantaHat({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 64 56" aria-hidden="true"
      className={`absolute pointer-events-none z-10 drop-shadow-sm -rotate-[22deg] ${className}`}>
      <path d="M10 40 C 14 20, 30 6, 46 8 C 54 9, 58 16, 56 26 L 52 40 Z" fill="#C8102E" />
      <path d="M46 8 C 54 9, 58 16, 56 26 L 52 40 L 44 40 C 48 30, 50 18, 46 8 Z" fill="#9B0B22" opacity="0.55" />
      <path d="M46 8 C 54 6, 60 12, 58 24" stroke="#C8102E" strokeWidth="6" fill="none" strokeLinecap="round" />
      <rect x="4" y="36" width="54" height="13" rx="6.5" fill="#FFFFFF" />
      <rect x="4" y="36" width="54" height="13" rx="6.5" fill="none" stroke="#E7E5E4" strokeWidth="1" />
      <circle cx="58" cy="26" r="6" fill="#FFFFFF" stroke="#E7E5E4" strokeWidth="1" />
    </svg>
  );
}

function BunnyEars({ className }: { className: string }) {
  // Two soft ears with pastel inner ear, one slightly tilted for character.
  return (
    <svg viewBox="0 0 64 56" aria-hidden="true"
      className={`absolute pointer-events-none z-10 drop-shadow-sm ${className}`}>
      <g transform="rotate(-14 22 52)">
        <ellipse cx="22" cy="28" rx="9" ry="24" fill="#FFFFFF" stroke="#E7E5E4" strokeWidth="1.2" />
        <ellipse cx="22" cy="30" rx="4.5" ry="17" fill="#F9C6D3" />
      </g>
      <g transform="rotate(12 42 52)">
        <ellipse cx="42" cy="28" rx="9" ry="24" fill="#FFFFFF" stroke="#E7E5E4" strokeWidth="1.2" />
        <ellipse cx="42" cy="30" rx="4.5" ry="17" fill="#F9C6D3" />
      </g>
    </svg>
  );
}

export default function LogoSeasonAccent({ className = "-top-3 -left-2.5 w-6" }: { className?: string }) {
  const season = useSeason();
  if (season === "christmas") return <SantaHat className={className} />;
  // Ears stand upright and centred over the logo rather than tipped on a corner.
  if (season === "easter") return <BunnyEars className={`${className} !left-1/2 -translate-x-1/2 !-top-4`} />;
  return null;
}
