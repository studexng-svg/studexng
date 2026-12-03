"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Shield } from "lucide-react";
import { GRAD } from "@/lib/tokens";
import { useAdminMode } from "@/hooks/useAdminMode";
import { type Corner, cornerFromPoint, parseSavedCorner } from "@/lib/adminShieldPosition";

const MARGIN = 14;
const STORAGE_KEY = "admin-shield-pos";

export default function DraggableAdminShield() {
  const { isAdmin } = useAdminMode();
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const dragOffset = useRef({ x: 0, y: 0 });
  const didDrag = useRef(false);
  // At rest the shield is pinned to a corner with CSS (right/bottom etc.), so
  // it stays on screen at every window size. Pixel coordinates are only used
  // while a drag is in progress.
  const [corner, setCorner] = useState<Corner | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch {}
    const c = parseSavedCorner(raw, window.innerWidth, window.innerHeight);
    setCorner(c);
    // Rewrite old pixel-format values once so they never need converting again.
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(c)); } catch {}
  }, []);

  const snapToCorner = useCallback((rawX: number, rawY: number) => {
    const el = ref.current;
    const c = cornerFromPoint(
      rawX, rawY, el ? el.offsetWidth : 44, el ? el.offsetHeight : 44, window.innerWidth, window.innerHeight,
    );
    setCorner(c);
    setPos(null);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(c)); } catch {}
  }, []);

  // ── Mouse ────────────────────────────────────────────────────────────────
  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    didDrag.current = false;
    const rect = ref.current!.getBoundingClientRect();
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setPos({ x: rect.left, y: rect.top });
    setDragging(true);
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      didDrag.current = true;
      setPos({ x: e.clientX - dragOffset.current.x, y: e.clientY - dragOffset.current.y });
    };
    const onUp = (e: MouseEvent) => {
      snapToCorner(e.clientX - dragOffset.current.x, e.clientY - dragOffset.current.y);
      setDragging(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging, snapToCorner]);

  // ── Touch ────────────────────────────────────────────────────────────────
  const onTouchStart = (e: React.TouchEvent) => {
    didDrag.current = false;
    const t = e.touches[0];
    const rect = ref.current!.getBoundingClientRect();
    dragOffset.current = { x: t.clientX - rect.left, y: t.clientY - rect.top };
    setPos({ x: rect.left, y: rect.top });
    setDragging(true);
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: TouchEvent) => {
      e.preventDefault();
      didDrag.current = true;
      const t = e.touches[0];
      setPos({ x: t.clientX - dragOffset.current.x, y: t.clientY - dragOffset.current.y });
    };
    const onEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      snapToCorner(t.clientX - dragOffset.current.x, t.clientY - dragOffset.current.y);
      if (!didDrag.current) router.push("/admin");
      setDragging(false);
    };
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    return () => {
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
    };
  }, [dragging, snapToCorner]);

  if (!isAdmin || corner === null) return null;

  const placement: React.CSSProperties = dragging && pos
    ? { left: pos.x, top: pos.y }
    : { [corner.h]: MARGIN, [corner.v]: MARGIN };

  return (
    <div
      ref={ref}
      onMouseDown={onMouseDown}
      onTouchStart={onTouchStart}
      onClick={() => { if (!didDrag.current) router.push("/admin"); }}
      className="fixed z-[9999] w-11 h-11 rounded-2xl flex items-center justify-center shadow-lg select-none"
      style={{
        ...placement,
        background: GRAD,
        cursor: dragging ? "grabbing" : "grab",
        touchAction: "none",
      }}
      title="Admin Panel"
    >
      <Shield className="w-5 h-5 text-white pointer-events-none" />
    </div>
  );
}
