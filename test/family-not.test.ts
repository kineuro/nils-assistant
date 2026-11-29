// SPDX-License-Identifier: AGPL-3.0-only
// Provenance and family, with an invented family and invented counts
// (2026-11-29). An image's provenance says what made it; the stack field of
// its acquisition family says which acquisition it belongs to, and a stack
// of no family is part of none, never unknown. Held here:
// - a set that leaves a family out keeps the stacks of no family: a draft
//   that keeps `not_null` on the field in an `or` with the family left out
//   (every stack of a family holds a value, that family's own too) goes
//   back, and so does a comparison that drops the stacks of no family on a
//   registry that serves no value for them; `is_null` beside it in an `or`,
//   or a registry that lists the value `none`, passes;
// - a family whose own clause kept no stack this turn may be looked for by
//   the provenance of its images in a later draft of the turn;
// - what a field holds is read with what the catalog says of it, and the
//   stacks of no family are said to be part of none;
// - a table of groups is read whole up to fifty rows;
// - the find skill says what provenance and family each are.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "family-not-"));
process.env.ASSISTANT_LEDGER = join(dir, "seam.sqlite");

const { stubEngine } = await import("./child/stub-engine.ts");
const { probeEngineAuth, registerStation } = await import("../src/seam/for.ts");
const { loadManifests } = await import("../src/stations/manifest.ts");
const { conversationOf, newTurn } = await import("../src/one/state.ts");
const { GROUP_PREVIEW_ROWS, noFamilyItem, previewRows, TOOLS, valuesSaid } = await import(
  "../src/one/tools.ts"
);
const { familiesEmptied, familyFaults, familyNegationFaults, listsNoFamily } = await import(
  "../src/one/family-guard.ts"
);
const { readDraft, sendDraftBack } = await import("../src/one/readings.ts");
const { loadSkills } = await import("../src/one/skills.ts");
const { forgetPrelude } = await import("../src/stations/prelude.ts");
type Catalog = import("../src/stations/prelude.ts").Catalog;
type Family = import("../src/stations/prelude.ts").Family;

const OF_GLOW = ["=", {}, ["field", {}, "acquisition_family"], "glow"];
const GLOW: Family = {
  family: "glow",
  label: "Glow-weighted imaging (GLW)",
  terms: ["GLW", "glow weighted"],
  products: [
    { id: "tilt", acquired: true, where: [OF_GLOW, ["has", {}, ["axis", {}, "modifier"], "STIR"]] },
    { id: "map", acquired: false, where: [OF_GLOW, ["=", {}, ["axis", {}, "provenance"], "GlowRecon"]] },
  ],
};
const FAMILY_ABOUT =
  "the acquisition family the stack is an image of: glow, ripple; no value where it is of none";
const FIXTURE = JSON.parse(readFileSync("test/vectors/catalog-vocabulary.json", "utf8")) as Catalog;
/** A catalog whose family field lists the families it holds, with or without the value of a stack of none. */
const catalogWith = (values: string[]): Catalog => ({
  ...FIXTURE,
  levels: FIXTURE.levels?.map((l) =>
    l.level === "stack"
      ? {
          ...l,
          fields: [
            ...l.fields,
            { path: "acquisition_family", type: "text", class: "plain", description: FAMILY_ABOUT, values },
          ],
        }
      : l,
  ),
  families: [GLOW],
});
/** A registry that serves no value for a stack of no family. */
const OLDER = catalogWith(["glow", "ripple"]);
/** A registry that lists `none` for it. */
const NEWER = catalogWith(["glow", "ripple", "none"]);

const draft = (where: string, name = "x"): string => `ast_version: 1
name: ${name}
scheme: default
sets:
  visits: {grain: session}
  t2s: {grain: stack, of: visits, where: [["=", {}, ["axis", {}, "base"], "T2w"], ${where}]}
  answer: {grain: session, from: visits, has: [{set: t2s, min: 1}]}
out: {set: answer, level: count}
`;
const F = '["field", {}, "acquisition_family"]';
const negation = (cat: Catalog, where: string) => familyNegationFaults(readDraft(draft(where)) ?? {}, cat);

describe("a family left out", () => {
  it("goes back where not_null in an or keeps every stack of a family, the one left out too", () => {
    const [f, ...more] = negation(
      OLDER,
      `["or", {}, ["not_null", {}, ${F}], ["not", {}, ["=", {}, ${F}, "glow"]]]`,
    );
    expect(more).toEqual([]);
    expect(f?.key).toBe("family-not:t2s");
    expect(f?.why).toContain("keeps the family it means to leave out and drops every stack of no family");
    expect(f?.next).toContain(
      '`["or", {}, ["is_null", {}, ["field", {}, "acquisition_family"]], ["<>", {}, ["field", {}, "acquisition_family"], "glow"]]` in t2s',
    );
    expect(f?.next).toContain("part of no such acquisition, never unknown");
    // on a registry that lists the value of none, the plain comparison is the clause to write
    expect(
      negation(NEWER, `["or", {}, ["not_null", {}, ${F}], ["<>", {}, ${F}, "glow"]]`)[0]?.next,
    ).toContain('`["<>", {}, ["field", {}, "acquisition_family"], "glow"]` in t2s');
  });

  it("goes back where a comparison drops the stacks of no family on a registry that serves no value for them", () => {
    for (const c of [
      `["<>", {}, ${F}, "glow"]`,
      `["not", {}, ["=", {}, ${F}, "glow"]]`,
      `["not_in", {}, ${F}, ["glow", "ripple"]]`,
    ]) {
      const [f] = negation(OLDER, c);
      expect(f?.why, c).toContain("also drops every stack of no family");
    }
    // the same comparison keeps them where the registry lists none
    expect(negation(NEWER, `["<>", {}, ${F}, "glow"]`)).toEqual([]);
    expect(listsNoFamily(NEWER)).toBe(true);
    expect(listsNoFamily(OLDER)).toBe(false);
  });

  it("passes with is_null beside it in an or, a family asked for, or no family field", () => {
    expect(negation(OLDER, `["or", {}, ["is_null", {}, ${F}], ["<>", {}, ${F}, "glow"]]`)).toEqual([]);
    expect(negation(OLDER, `["=", {}, ${F}, "glow"]`)).toEqual([]);
    expect(negation(OLDER, `["is_null", {}, ${F}]`)).toEqual([]);
    expect(negation(FIXTURE, `["<>", {}, ${F}, "glow"]`)).toEqual([]);
  });

  it("is sent back once a turn, beside the other faults", () => {
    const turn = newTurn("not-1", "How many sessions hold a T2w that is not part of a GLW acquisition?");
    const text = draft(`["<>", {}, ${F}, "glow"]`);
    expect(sendDraftBack(text, turn, null, OLDER)?.next).toContain("is_null");
    expect(sendDraftBack(text, turn, null, OLDER)).toBeNull();
  });
});

describe("a family whose own clause kept no stack", () => {
  const diagnosis = {
    zero_rows: "no stack of t2s survives where acquisition_family = glow; everything after it is empty",
    drops: [
      { set: "t2s", clause: "where acquisition_family = glow", before: 120, after: 0, nulls: 80 },
      { set: "t2s", clause: "where base = T2w", before: 900, after: 120, nulls: 0 },
    ],
  };
  it("is read from the steps that kept none and from zero_rows", () => {
    expect(familiesEmptied(diagnosis)).toEqual(["glow"]);
    expect(
      familiesEmptied({ zero_rows: null, drops: [{ clause: "where acquisition_family = glow", after: 3 }] }),
    ).toEqual([]);
    expect(familiesEmptied(null)).toEqual([]);
  });

  it("may be looked for by provenance alone in a later draft of the turn", () => {
    const words = "How many sessions hold a GLW acquisition?";
    const byProvenance = draft('["=", {}, ["axis", {}, "provenance"], "GlowRecon"]');
    const doc = readDraft(byProvenance) ?? {};
    expect(familyFaults(doc, words, NEWER)).toHaveLength(1);
    expect(familyFaults(doc, words, NEWER, new Set(), new Set(["glow"]))).toEqual([]);
  });
});

// ------------------------------------------------------------------ the tools

let served: Catalog = OLDER;
const engine = await stubEngine((c) => {
  const p = c.path.split("?")[0];
  const body = (c.body ?? {}) as { text?: string; rows?: number };
  const text = String(body.text ?? "");
  if (p === "/api/capabilities") return { body: { auth: "off", detail: "sensitive" } };
  if (p === "/api/ask/catalog") return { body: served };
  if (p === "/api/ask/catalog/stack/acquisition_family/values")
    return {
      body: {
        level: "stack",
        field: "acquisition_family",
        kind: "values",
        items: [
          ["null", 700],
          ["glow", 30],
          ["ripple", 4],
        ],
        distinct: 3,
        truncated: false,
      },
    };
  if (p === "/api/ask/draft")
    return {
      body: {
        document: 500 + Number(/number (\d+)/u.exec(text)?.[1] ?? 0),
        hash: "h",
        diagnosis: text.includes("emptied")
          ? {
              valid: true,
              issues: [],
              repairs: [],
              warnings: [],
              funnel: [],
              zero_rows:
                "no stack of t2s survives where acquisition_family = glow; everything after it is empty",
              drops: [
                { set: "t2s", clause: "where acquisition_family = glow", before: 40, after: 0, nulls: 30 },
              ],
            }
          : { valid: true, issues: [], repairs: [], warnings: [], funnel: [], zero_rows: null },
        repairs: [],
      },
    };
  if (p === "/api/ask/preview") {
    // a table of 23 groups, cut to the rows asked for
    const all = Array.from({ length: 23 }, (_, i) => [`kind-${i + 1}`, i + 1]);
    const n = Number(body.rows ?? 10);
    if (n > 10)
      return {
        body: { level: "record", columns: ["kind", "n"], rows: all.slice(0, n), truncated: n < all.length },
      };
    return {
      body: {
        level: "count",
        columns: ["rows", "subjects"],
        rows: [[text.includes("emptied") ? 0 : 31, 20]],
      },
    };
  }
  return null;
});
afterAll(() => engine.close());
process.env.NILS_URL = engine.url;
await probeEngineAuth(engine.url);
for (const m of loadManifests(["./stations"]).values())
  registerStation({
    id: m.id,
    version: "t",
    grant: m.grant,
    ceiling: m.ceiling,
    content: m.content,
    model: "m",
  });

type Output = Record<string, unknown>;
async function turnOf(id: string, message: string, subject = "anna@lab") {
  const convo = conversationOf(id);
  const turn = newTurn(id, message);
  const run = async (tool: keyof typeof TOOLS, args: Record<string, unknown>): Promise<Output> => {
    const r = await TOOLS[tool].run(args, {
      conversation: id,
      subject,
      toolCallId: `call-${Math.random().toString(36).slice(2, 8)}`,
      turn,
      convo,
      mounted: { tools: [], skills: [], detail: "sensitive" },
      write: {
        progress: () => {},
        approval: () => {},
        clarification: () => {},
        plan: () => {},
        memory: () => {},
        chart: () => {},
        file: () => {},
      },
    } as never);
    return r.output as Output;
  };
  await run("registry_summary", {});
  return { turn, run, draft: (text: string) => run("query_draft", { text }) };
}

describe("the draft tool", () => {
  it("records a family its own clause emptied, and lets the turn look by provenance after it", async () => {
    served = NEWER;
    forgetPrelude();
    const t = await turnOf("not-tool-1", "How many sessions hold a GLW acquisition?");
    const first = await t.draft(draft(`${JSON.stringify(OF_GLOW)}`, "emptied number 1"));
    expect(first.document).toBe(501);
    expect([...t.turn.familyEmptied]).toEqual(["glow"]);
    const second = await t.draft(
      draft('["=", {}, ["axis", {}, "provenance"], "GlowRecon"]', "by provenance number 2"),
    );
    expect(second.document).toBe(502);
    served = OLDER;
    forgetPrelude();
  });

  it("reads a table of groups whole up to fifty rows, and a count by its first rows", async () => {
    const t = await turnOf("not-tool-2", "How many stacks of each kind?");
    const groups = `ast_version: 1
name: kinds number 3
scheme: default
sets:
  st: {grain: stack}
  kinds:
    grain: group
    group: {of: st, by: [["axis", {}, "base"]]}
    bind: {n: ["count", {set: st}]}
out: {set: kinds, level: record, columns: [["field", {}, "base"], ["field", {}, "n"]]}
`;
    expect(previewRows(readDraft(groups))).toBe(GROUP_PREVIEW_ROWS);
    expect(previewRows(readDraft(draft(`${JSON.stringify(OF_GLOW)}`)))).toBe(10);
    const out = await t.draft(groups);
    const preview = out.preview as { registry_data?: { rows?: unknown[]; truncated?: boolean } };
    expect(preview.registry_data?.rows).toHaveLength(23);
    expect(preview.registry_data?.truncated).toBe(false);
    const asked = engine.seen.filter((c) => c.path.split("?")[0] === "/api/ask/preview").at(-1);
    expect((asked?.body as { rows?: number } | undefined)?.rows).toBe(GROUP_PREVIEW_ROWS);
  });
});

describe("what a field holds", () => {
  it("is said with what the catalog says of the field, and no family as part of none", async () => {
    served = OLDER;
    forgetPrelude();
    const t = await turnOf("not-values-1", "Which families are there?");
    const out = await t.run("registry_search", { level: "stack", field: "acquisition_family" });
    const said = out.registry_data as { items: unknown[][]; about?: string };
    expect(said.about).toBe(FAMILY_ABOUT);
    expect(said.items[0]).toEqual([noFamilyItem(["glow", "ripple"]), 700]);
    expect(noFamilyItem(["glow", "ripple"])).toBe(
      "no value: an image of no glow, ripple acquisition, part of none of them (never unknown)",
    );
    // a registry that lists none says it itself: the items are as it gave them
    expect(
      (valuesSaid({ items: [["none", 7]] }, NEWER, "stack", "acquisition_family") as { items: unknown[] })
        .items,
    ).toEqual([["none", 7]]);
  });

  it("a search that finds the field says its values and what they mean", async () => {
    const t = await turnOf("not-values-2", "Which families are there?");
    const out = await t.run("registry_search", { words: "acquisition_family" });
    const lines = JSON.stringify(out);
    expect(lines).toContain("field acquisition_family of stack (text), values glow, ripple: ");
    expect(lines).toContain("no value where it is of none");
  });
});

describe("the find skill", () => {
  it("says what provenance and family each are, and how a family is left out", () => {
    const find = loadSkills(["./stations"], ["find-data"]).get("find-data");
    if (!find) throw new Error("no find-data");
    const p = find.body.split("\n").find((x) => x.startsWith("**Provenance** and **family**")) ?? "";
    expect(p).toContain("`provenance` is what made this one image");
    expect(p).toContain("**none is part of no such acquisition, never unknown**");
    expect(p).toContain(
      '**Not part of an SWI acquisition** is `["<>", {}, ["field", {}, "acquisition_family"], "swi"]`',
    );
    expect(p.split(/\s+/u).length).toBeLessThan(330);
  });
});

// ------------------------------------------------------------------ a weighting written with a star

const { starredFaults } = await import("../src/one/starred.ts");

describe("a weighting the words write with a star", () => {
  const base = (v: string) => `["=", {}, ["axis", {}, "base"], "${v}"]`;
  const one = (where: string) => `ast_version: 1
name: x
scheme: default
sets:
  visits: {grain: session}
  t2s: {grain: stack, of: visits, where: [${where}]}
  answer: {grain: session, from: visits, has: [{set: t2s, min: 1}]}
out: {set: answer, level: count}
`;
  const starred = (where: string, words: string, cat: Catalog = OLDER) =>
    starredFaults(readDraft(one(where)) ?? {}, words, cat);

  it("goes back where the set asks the value named the same without the star", () => {
    for (const words of [
      "How many sessions have a T2*w image?",
      "How many sessions hold a T2* scan?",
      "sessions with a t2* w image",
    ]) {
      const [f, ...more] = starred(base("T2w"), words);
      expect(more, words).toEqual([]);
      expect(f?.key, words).toBe("starred:base:T2starw");
      expect(f?.next).toBe(
        'If t2s means the T2*w image, write `["=", {}, ["axis", {}, "base"], "T2starw"]` there in place of the clause that names T2w; a set that means another image stays as it is, and the T2*w image is asked by a set of its own.',
      );
    }
    // inside an or too
    expect(starred(`["or", {}, ${base("T2w")}, ${base("PDw")}]`, "a T2*w or PD image")).toHaveLength(1);
  });

  it("passes where a set asks the starred value, the words carry no star, or the catalog has no such pair", () => {
    expect(starred(base("T2starw"), "How many sessions have a T2*w image?")).toEqual([]);
    expect(starred(base("T2*w"), "How many sessions have a T2*w image?")).toEqual([]);
    expect(starred(base("T2w"), "How many sessions have a T2w image?")).toEqual([]);
    expect(starred(base("T2w"), "How many sessions have a T2 star image?")).toEqual([]);
    const invented: Catalog = {
      axes: [
        {
          name: "glow",
          values: [
            { id: "Qstarw", label: "Q*w", terms: ["Q*"] },
            { id: "Qw", label: "Qw" },
          ],
        },
      ],
    };
    const q = `["=", {}, ["axis", {}, "glow"], "Qw"]`;
    expect(starred(q, "a Q* image", invented)[0]?.next).toContain('"Qstarw"');
    expect(starred(q, "a Q* image", { axes: [] })).toEqual([]);
  });

  it("names only a set that asks the plain value alone, never one that asks another image beside it", () => {
    // the core sets of a longer request: a 3D T2w FLAIR is a FLAIR, and the T2*w image is asked by a set of its own
    const words =
      "Sessions with a 3D-FLAIR and a post-contrast T1w, and also a T2*w magnitude of the same exam.";
    const flair = `${base("T2w")}, ["has", {}, ["axis", {}, "modifier"], "FLAIR"], ["=", {}, ["derived", {}, "acquisition_type"], "3D"]`;
    expect(starred(flair, words)).toEqual([]);
    for (const other of [
      '["has", {}, ["axis", {}, "construct"], "Magnitude"]',
      '["=", {}, ["axis", {}, "technique"], "TSE"]',
    ])
      expect(starred(`${base("T2w")}, ${other}`, words), other).toEqual([]);
    // the filters a question writes on every set leave a set a misreading still
    const filtered = `${base("T2w")}, ["=", {}, ["axis", {}, "body_region"], "head"], ["in", {unset: true}, ["axis", {}, "disposition"], ["acquisition", "scanner_derived"]], ["=", {}, ${F}, "glow"]`;
    expect(starred(filtered, words)).toHaveLength(1);
    // a not on another image's value names no image
    expect(
      starred(`${base("T2w")}, ["not", {}, ["has", {}, ["axis", {}, "modifier"], "FLAIR"]]`, words),
    ).toHaveLength(1);
  });

  it("is sent back once a turn by the draft guard", () => {
    const turn = newTurn("star-1", "How many sessions have a T2*w image?");
    expect(sendDraftBack(one(base("T2w")), turn, null, OLDER)?.next).toContain("T2starw");
    expect(sendDraftBack(one(base("T2w")), turn, null, OLDER)).toBeNull();
  });
});

// ------------------------------------------------------------------ a step's count said for the question's

const { stageCountsOf } = await import("../src/one/tools.ts");
const { stageComplaint } = await import("../src/one/checks.ts");

describe("an answer that states a step's count and not the question's", () => {
  const diagnosis = {
    drops: [
      { set: "scans", clause: "where body_part = glow-only", before: 9000, after: 3017, nulls: 0 },
      {
        set: "scans",
        clause: "where disposition among [acquisition, scanner_derived] (or none yet)",
        before: 3017,
        after: 1204,
        nulls: 0,
      },
    ],
    funnel: [{ set: "scans", stage: "source", rows: 9000, subjects: 640 }],
  };
  const preview = { level: "count", columns: ["rows", "subjects"], rows: [[1204, 388]] };
  const turnWith = (id: string) => {
    const t = newTurn(id, "How many scans cover the glow alone?");
    t.drafted.push(731);
    const s = stageCountsOf(731, preview, diagnosis);
    if (s) t.stages.push(s);
    return t;
  };

  it("reads the question's own count and its steps' counts", () => {
    const s = stageCountsOf(731, preview, diagnosis);
    expect(s?.final).toEqual([1204, 388]);
    expect(s?.steps.map((x) => x.n)).toEqual([9000, 3017, 3017, 9000, 640]);
    expect(stageCountsOf(731, { level: "record", rows: [["a", 3]] }, diagnosis)).toBeNull();
  });

  it("goes back where the answer states a step's count and no question's count", () => {
    const t = turnWith("stage-1");
    expect(stageComplaint(t, "**3,017 scans** cover the glow alone (question 731).")).toBe(
      "the answer states 3,017, the count after the step where body_part = glow-only of scans, before the steps that follow it (document 731); the question's count is 1,204 and 388: answer with the question's own count, and name a step's count only beside it",
    );
  });

  it("passes where the answer states the question's count, beside a step's or alone", () => {
    const t = turnWith("stage-2");
    expect(stageComplaint(t, "1,204 scans of 388 subjects cover the glow alone.")).toBeNull();
    expect(stageComplaint(t, "1,204 scans (3,017 before reformats were left out).")).toBeNull();
    expect(stageComplaint(t, "None of the scans cover it.")).toBeNull();
    // a count of another stored question of the turn is no step's count said in its place
    const s2 = stageCountsOf(732, { level: "count", rows: [[3017, 900]] }, {});
    if (s2) t.stages.push(s2);
    t.drafted.push(732);
    expect(stageComplaint(t, "3,017 scans cover it (question 731).")).toBeNull();
  });
});
