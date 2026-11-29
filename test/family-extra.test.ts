// SPDX-License-Identifier: AGPL-3.0-only
// A set asked under a family holds its image's own clauses, with an
// invented family (2026-11-29). The magnitude of an acquisition was once
// asked with a construct beside the family's own clauses for it, a value
// some makers never write, and the count left their images out. Held here:
// - a set that holds the family's clause and a value of an axis that tells
//   images apart, which no image it matches holds, while without it the set
//   matches an image, goes back once a turn with that image's own clauses;
// - a value that is the matched image's own, or that singles out what the
//   words ask (no image is matched without it), passes.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { familyExtraFaults } from "../src/one/family-guard.ts";
import { readDraft, sendDraftBack } from "../src/one/readings.ts";
import { newTurn } from "../src/one/state.ts";
import type { Catalog, Family } from "../src/stations/prelude.ts";

const OF = ["=", {}, ["field", {}, "acquisition_family"], "glow"];
const GLOW: Family = {
  family: "glow",
  label: "Glow imaging",
  terms: ["GLW"],
  products: [
    {
      id: "bright",
      what: "the bright image as acquired",
      acquired: true,
      where: [
        OF,
        ["=", {}, ["axis", {}, "base"], "T2starw"],
        ["=", {}, ["axis", {}, "disposition"], "acquisition"],
        ["not", {}, ["has", {}, ["axis", {}, "construct"], "Phase"]],
      ],
    },
    {
      id: "tilt",
      what: "the tilt image as acquired",
      acquired: true,
      where: [
        OF,
        ["has", {}, ["axis", {}, "construct"], "Phase"],
        ["=", {}, ["axis", {}, "disposition"], "acquisition"],
      ],
    },
    {
      id: "map",
      what: "a map computed from the two",
      acquired: false,
      where: [OF, ["has", {}, ["axis", {}, "construct"], "GlowMap"]],
    },
  ],
};
const FIXTURE = JSON.parse(readFileSync("test/vectors/catalog-vocabulary.json", "utf8")) as Catalog;
const CATALOG: Catalog = {
  ...FIXTURE,
  levels: FIXTURE.levels?.map((l) =>
    l.level === "stack"
      ? { ...l, fields: [...l.fields, { path: "acquisition_family", type: "text", class: "plain" }] }
      : l,
  ),
  axes: FIXTURE.axes?.map((a) =>
    a.name === "disposition"
      ? {
          ...a,
          ask_default: ["acquisition", "scanner_derived"],
          values: [{ id: "acquisition" }, { id: "scanner_derived" }],
        }
      : a,
  ),
  families: [GLOW],
};

const draft = (where: string): string => `ast_version: 1
name: x
scheme: default
sets:
  visits: {grain: session}
  img: {grain: stack, of: visits, where: [${where}]}
  answer: {grain: session, from: visits, has: [{set: img, min: 1}]}
out: {set: answer, level: count}
`;
const FAMILY = JSON.stringify(OF);
const BASE = '["=", {}, ["axis", {}, "base"], "T2starw"]';
const NOT_PHASE = '["not", {}, ["has", {}, ["axis", {}, "construct"], "Phase"]]';
const ACQ = '["=", {}, ["axis", {}, "disposition"], "acquisition"]';
const extra = (where: string, cat: Catalog = CATALOG) =>
  familyExtraFaults(readDraft(draft(where)) ?? {}, cat);

describe("a set asked under a family with a value its image does not hold", () => {
  it("goes back with the image's own clauses", () => {
    const [f, ...more] = extra(
      `${FAMILY}, ${BASE}, ["has", {}, ["axis", {}, "construct"], "Magnitude"], ${NOT_PHASE}, ${ACQ}`,
    );
    expect(more).toEqual([]);
    expect(f?.key).toBe("family-extra:glow:img");
    expect(f?.why).toBe(
      'the set img asks the Glow imaging image bright with ["has", {}, ["axis", {}, "construct"], "Magnitude"], which its family\'s own clauses for that image do not hold: some makers write no such value, so it leaves out their images',
    );
    expect(f?.next).toBe(
      'Write the image\'s own clauses in img: `["=", {}, ["field", {}, "acquisition_family"], "glow"]`, `["=", {}, ["axis", {}, "base"], "T2starw"]`, beside the kinds of scan and the other conditions the words ask; keep ["has", {}, ["axis", {}, "construct"], "Magnitude"] only if the person asks for that value itself.',
    );
    // a technique the image does not hold goes back the same way
    expect(extra(`${FAMILY}, ${BASE}, ["=", {}, ["axis", {}, "technique"], "GRE"]`)).toHaveLength(1);
  });

  it("passes where the value is the image's own, or singles out what is asked", () => {
    expect(extra(`${FAMILY}, ${BASE}, ${NOT_PHASE}, ${ACQ}`)).toEqual([]);
    expect(extra(`${FAMILY}, ["has", {}, ["axis", {}, "construct"], "Phase"], ${ACQ}`)).toEqual([]);
    expect(extra(`${FAMILY}, ["has", {}, ["axis", {}, "construct"], "GlowMap"]`)).toEqual([]);
    // a value no image of the family is matched without: what the words ask, and it stays
    expect(extra(`${FAMILY}, ["has", {}, ["axis", {}, "construct"], "Magnitude"]`)).toEqual([]);
    // a set not asked under the family, and a registry with no family field, are held to nothing
    expect(extra(`${BASE}, ["has", {}, ["axis", {}, "construct"], "Magnitude"]`)).toEqual([]);
    expect(
      extra(`${FAMILY}, ${BASE}, ["has", {}, ["axis", {}, "construct"], "Magnitude"]`, {
        ...CATALOG,
        levels: FIXTURE.levels,
      }),
    ).toEqual([]);
  });

  it("is sent back once a turn by the draft guard", () => {
    const turn = newTurn("extra-1", "How many sessions hold the GLW bright image?");
    const text = draft(`${FAMILY}, ${BASE}, ["has", {}, ["axis", {}, "construct"], "Magnitude"]`);
    expect(sendDraftBack(text, turn, null, CATALOG)?.next).toContain("keep");
    expect(sendDraftBack(text, turn, null, CATALOG)).toBeNull();
  });
});
