// src/components/admin/OrderImage.tsx
// Product photo for admin order views. Tapping it opens the full image so an
// admin can see exactly what was ordered (a fan, a plate of food) before
// assigning a rider or settling a dispute.
"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Package, X } from "lucide-react";

/** First usable image for an order: the single listing's, else the first item's. */
export function orderImageUrl(order: {
  listing?: { image?: string | null } | null;
  items?: { image?: string | null }[] | null;
}): string | null {
  const fromListing = order.listing?.image;
  if (fromListing) return fromListing;
  return order.items?.find(i => i.image)?.image ?? null;
}

export default function OrderImage({
  src, alt, size = 56, rounded = "rounded-xl", zoomable = true,
}: {
  src?: string | null;
  alt: string;
  size?: number;
  rounded?: string;
  zoomable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const usable = !!src && !broken;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const box = { width: size, height: size };

  if (!usable) {
    return (
      <div style={box} className={`${rounded} bg-stone-100 border border-stone-200 flex items-center justify-center flex-shrink-0`}>
        <Package className="w-1/2 h-1/2 text-stone-300" />
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        style={box}
        onClick={e => { if (!zoomable) return; e.stopPropagation(); setOpen(true); }}
        className={`${rounded} overflow-hidden bg-stone-100 border border-stone-200 flex-shrink-0 ${zoomable ? "cursor-zoom-in" : "cursor-default"}`}
        aria-label={zoomable ? `View photo of ${alt}` : alt}
        tabIndex={zoomable ? 0 : -1}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src!} alt={alt} loading="lazy" onError={() => setBroken(true)} className="w-full h-full object-cover" />
      </button>

      {open && typeof document !== "undefined" && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          onClick={e => { e.stopPropagation(); setOpen(false); }}
          className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
            aria-label="Close photo"
          >
            <X className="w-5 h-5 text-white" />
          </button>
          <figure onClick={e => e.stopPropagation()} className="max-w-3xl w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src!} alt={alt} className="w-full max-h-[80vh] object-contain rounded-2xl" />
            <figcaption className="text-white/80 text-sm text-center mt-3">{alt}</figcaption>
          </figure>
        </div>,
        document.body,
      )}
    </>
  );
}
