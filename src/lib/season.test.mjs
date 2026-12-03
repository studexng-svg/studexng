// Gate tests for src/lib/season.ts (npm test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonFromConfig } from "./season.ts";

test("no season when both off or missing", () => {
  assert.equal(seasonFromConfig({ christmas_theme_enabled: false, easter_theme_enabled: false }), null);
  assert.equal(seasonFromConfig({}), null);
});

test("each season on its own", () => {
  assert.equal(seasonFromConfig({ christmas_theme_enabled: true, easter_theme_enabled: false }), "christmas");
  assert.equal(seasonFromConfig({ christmas_theme_enabled: false, easter_theme_enabled: true }), "easter");
});

test("older cached config without the easter key still works", () => {
  assert.equal(seasonFromConfig({ christmas_theme_enabled: true }), "christmas");
});

test("christmas wins if both ever arrive", () => {
  assert.equal(seasonFromConfig({ christmas_theme_enabled: true, easter_theme_enabled: true }), "christmas");
});
