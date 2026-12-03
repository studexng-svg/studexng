// Gate tests for src/lib/adminShieldPosition.ts (npm test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cornerFromPoint, parseSavedCorner, DEFAULT_CORNER } from "./adminShieldPosition.ts";

test("nearest corner by centre point", () => {
  assert.deepEqual(cornerFromPoint(10, 10, 44, 44, 1000, 800), { h: "left", v: "top" });
  assert.deepEqual(cornerFromPoint(900, 700, 44, 44, 1000, 800), { h: "right", v: "bottom" });
  assert.deepEqual(cornerFromPoint(900, 10, 44, 44, 1000, 800), { h: "right", v: "top" });
  assert.deepEqual(cornerFromPoint(10, 700, 44, 44, 1000, 800), { h: "left", v: "bottom" });
});

test("the bug: full-screen pixel position read in a small window maps to a corner, not off-screen", () => {
  // Saved at bottom-right of a 1920x1080 window, read in a 800x600 window.
  const raw = JSON.stringify({ x: 1850, y: 1010 });
  assert.deepEqual(parseSavedCorner(raw, 800, 600), { h: "right", v: "bottom" });
});

test("old top-left pixel position stays top-left", () => {
  assert.deepEqual(parseSavedCorner(JSON.stringify({ x: 14, y: 14 }), 800, 600), { h: "left", v: "top" });
});

test("new corner format round-trips", () => {
  const c = { h: "left", v: "bottom" };
  assert.deepEqual(parseSavedCorner(JSON.stringify(c), 800, 600), c);
});

test("missing or garbage storage falls back to bottom-right", () => {
  assert.deepEqual(parseSavedCorner(null, 800, 600), DEFAULT_CORNER);
  assert.deepEqual(parseSavedCorner("not json", 800, 600), DEFAULT_CORNER);
  assert.deepEqual(parseSavedCorner(JSON.stringify({ h: "middle", v: "top" }), 800, 600), DEFAULT_CORNER);
  assert.deepEqual(parseSavedCorner(JSON.stringify({ x: "1", y: 2 }), 800, 600), DEFAULT_CORNER);
});
