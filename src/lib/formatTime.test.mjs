// Gate tests for src/lib/formatTime.ts. Run: npm test (node --test, no deps).
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatOpensAt, formatNextOpening, opensLabel } from "./formatTime.ts";

// 2024-01-06 is a Saturday. Lagos is UTC+1 all year (no DST).
const SAT_2PM = new Date("2024-01-06T14:00:00+01:00");

test("Saturday visitor to a Mon-Fri store sees Monday", () => {
  assert.equal(formatNextOpening("2024-01-08T09:00:00+01:00", SAT_2PM), "Mon, 9:00 AM");
});

test("opening tomorrow says tomorrow", () => {
  assert.equal(formatNextOpening("2024-01-07T09:00:00+01:00", SAT_2PM), "tomorrow, 9:00 AM");
});

test("opening later today shows just the time", () => {
  const sat7am = new Date("2024-01-06T07:00:00+01:00");
  assert.equal(formatNextOpening("2024-01-06T09:30:00+01:00", sat7am), "9:30 AM");
});

test("day boundary uses Lagos time, not UTC", () => {
  // 23:30 Lagos Saturday == 22:30 UTC Saturday; Sunday 00:30 Lagos is tomorrow.
  const sat2330 = new Date("2024-01-06T23:30:00+01:00");
  assert.equal(formatNextOpening("2024-01-07T00:30:00+01:00", sat2330), "tomorrow, 12:30 AM");
  // 00:30 Lagos Sunday is still Saturday in UTC; opening 09:00 Sunday is "today".
  const sun0030 = new Date("2024-01-07T00:30:00+01:00");
  assert.equal(formatNextOpening("2024-01-07T09:00:00+01:00", sun0030), "9:00 AM");
});

test("past or invalid timestamps return null", () => {
  assert.equal(formatNextOpening("2024-01-06T09:00:00+01:00", SAT_2PM), null);
  assert.equal(formatNextOpening("not-a-date", SAT_2PM), null);
  assert.equal(formatNextOpening(null, SAT_2PM), null);
  assert.equal(formatNextOpening(undefined, SAT_2PM), null);
});

test("PM times format correctly", () => {
  assert.equal(formatNextOpening("2024-01-09T17:00:00+01:00", SAT_2PM), "Tue, 5:00 PM");
});

test("opensLabel prefers next opening, falls back to opening time", () => {
  assert.equal(opensLabel("2024-01-08T09:00:00+01:00", "09:00", SAT_2PM), "Mon, 9:00 AM");
  assert.equal(opensLabel(null, "09:00", SAT_2PM), "9:00 AM");
  assert.equal(opensLabel("2020-01-01T09:00:00+01:00", "13:15", SAT_2PM), "1:15 PM");
  assert.equal(opensLabel(null, null, SAT_2PM), null);
});

test("formatOpensAt unchanged", () => {
  assert.equal(formatOpensAt("09:00"), "9:00 AM");
  assert.equal(formatOpensAt("00:05"), "12:05 AM");
  assert.equal(formatOpensAt("bad"), null);
});
