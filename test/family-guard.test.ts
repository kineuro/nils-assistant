// SPDX-License-Identifier: AGPL-3.0-only
// An image of a family is asked under that family, with invented families,
// terms and values. A person who names an acquisition family and asks for
// one of its images means the image of that family's own acquisition; asked
// by a weighting or a construct alone, the count also holds what other
// sequences share. Held here:
// - where the person's words name a family whose images carry a clause on
//   the family the registry recognised, a stack set that asks for one of
//   those images without it goes back before the registry is dialled, once
//   a turn, with the clause to add and the set it goes on;
// - every set that misses the family is named in one send-back, and a later
//   draft of the turn that mended one set and not another is held once more;
// - an image is matched by what it holds, never by what it says it does not;
// - a draft that asks under the family passes, as does one for words that
//   name the family only to leave it out;
// - a registry that serves no such field, or families without the clause,
//   is held to nothing.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "family-guard-"));
process.env.ASSISTANT_LEDGER = join(dir, "seam.sqlite");

const { stubEngine } = await import("./child/stub-engine.ts");
const { probeEngineAuth, registerStation } = await import("../src/seam/for.ts");
const { loadManifests } = await import("../src/stations/manifest.ts");
const { conversationOf, newTurn } = await import("../src/one/state.ts");
const { TOOLS } = await import("../src/one/tools.ts");
const { asksFor, FAMILY_FIELD, familyFaults } = await import("../src/one/family-guard.ts");
const { draftFaults, readDraft, sendDraftBack } = await import("../src/one/readings.ts");
const { loadSkills } = await import("../src/one/skills.ts");
const { forgetPrelude } = await import("../src/stations/prelude.ts");
type Catalog = import("../src/stations/prelude.ts").Catalog;
type Family = import("../src/stations/prelude.ts").Family;

const OF_GLOW = ["=", {}, ["field", {}, "acquisition_family"], "glow"];
/** An invented family whose images carry the clause on the family the registry recognised. */
const GLOW: Family = {
  family: "glow",
  label: "Glow-weighted imaging (GLW)",
  terms: ["GLW", "glow weighted", "Shimmer Map"],
  summary: "an invented family: one acquisition leaves a tilt image, a bright image and a map",
  products: [
    {
      id: "tilt",
      what: "the tilt image the scanner acquired",
      acquired: true,
      where: [
        OF_GLOW,
        ["has", {}, ["axis", {}, "modifier"], "STIR"],
        ["=", {}, ["axis", {}, "disposition"], "acquisition"],
      ],
    },
    {
      id: "bright",
      what: "the bright image the scanner acquired",
      acquired: true,
      where: [
        OF_GLOW,
        ["=", {}, ["axis", {}, "base"], "T2w"],
        ["=", {}, ["axis", {}, "disposition"], "acquisition"],
        ["not", {}, ["has", {}, ["axis", {}, "modifier"], "STIR"]],
        ["not", {}, ["has", {}, ["axis", {}, "modifier"], "FatSat"]],
      ],
    },
    {
      id: "map",
      what: "a map computed from the two",
      acquired: false,
      where: [OF_GLOW, ["=", {}, ["axis", {}, "disposition"], "scanner_derived"]],
    },
  ],
};
/** A second invented family, recognised under its own value, that leaves a tilt image too. */
const RIPPLE: Family = {
  family: "ripple",
  label: "Ripple imaging",
  terms: ["RPL"],
  products: [
    {
      id: "tilt",
      what: "its tilt image",
      where: [
        ["=", {}, ["derived", {}, "acquisition_family"], "ripple"],
        ["has", {}, ["axis", {}, "modifier"], "STIR"],
      ],
    },
  ],
};
/** A family of an older pack: its images carry no clause on the family. */
const PLAIN: Family = {
  family: "plain",
  label: "Plain imaging",
  terms: ["PLN"],
  products: [
    { id: "tilt", what: "its tilt image", where: [["has", {}, ["axis", {}, "modifier"], "FatSat"]] },
  ],
};

const FIXTURE = JSON.parse(readFileSync("test/vectors/catalog-vocabulary.json", "utf8")) as Catalog;
/** The fixture catalog of a registry that recognises the family of a stack, with the three invented families. */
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
          values: ["acquisition", "scanner_derived", "reformat", "scout"].map((id) => ({ id, label: id })),
        }
      : a,
  ),
  families: [GLOW, PLAIN, RIPPLE],
};
/** The same families served by a registry that lists no such field. */
const OLDER: Catalog = { ...FIXTURE, families: [GLOW, PLAIN, RIPPLE] };

/** A draft of sessions that hold the stack sets given, each by its `where`. */
const draft = (name: string, sets: Record<string, string>, extra = ""): string => `ast_version: 1
name: ${name}
scheme: default
sets:
  visits: {grain: session}
${Object.entries(sets)
  .map(([k, where]) => `  ${k}: {grain: stack, of: visits, where: [${where}]}`)
  .join("\n")}
${extra}  answer: {grain: session, from: visits, has: [${Object.keys(sets)
  .map((k) => `{set: ${k}, min: 1}`)
  .join(", ")}]}
out: {set: answer, level: count}
`;
const TILT = '["has", {}, ["axis", {}, "modifier"], "STIR"]';
const BRIGHT = '["=", {}, ["axis", {}, "base"], "T2w"]';
const FAMILY = '["=", {}, ["field", {}, "acquisition_family"], "glow"]';
const faults = (
  text: string,
  message: string,
  cat: Catalog | null = CATALOG,
  sent: ReadonlySet<string> = new Set(),
) => familyFaults(readDraft(text) ?? {}, message, cat, sent);

let served: Catalog = CATALOG;
const engine = await stubEngine((c) => {
  const p = c.path.split("?")[0];
  const text = String((c.body as { text?: string } | null)?.text ?? "");
  if (p === "/api/capabilities") return { body: { auth: "off", detail: "sensitive" } };
  if (p === "/api/ask/catalog") return { body: served };
  if (p === "/api/ask/draft")
    return {
      body: {
        document: 400 + Number(/number (\d+)/u.exec(text)?.[1] ?? 0),
        hash: "h",
        diagnosis: { valid: true, issues: [], repairs: [], warnings: [], funnel: [], zero_rows: null },
        repairs: [],
      },
    };
  if (p === "/api/ask/preview")
    return { body: { level: "count", columns: ["rows", "subjects"], rows: [[31, 20]] } };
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
/** One turn of a chat, with its tools; the registry's summary is read first, as a turn's facts do. */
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
  return { turn, convo, run, draft: (text: string) => run("query_draft", { text }) };
}
/** How many drafts whose text holds a word reached the registry. */
const draftsSent = (word: string): number =>
  engine.seen.filter(
    (c) =>
      c.path.split("?")[0] === "/api/ask/draft" &&
      String((c.body as { text?: string } | null)?.text ?? "").includes(word),
  ).length;

// ------------------------------------------------------------------ the fault

const WHY =
  'the person\'s words name Glow-weighted imaging (GLW), and the set tilted asks for its image tilt by ["has", {}, ["axis", {}, "modifier"], "STIR"] alone: other sequences share that, so the count would hold scans that are not of the family';
const NEXT =
  'Add the family\'s own clause, `["=", {}, ["field", {}, "acquisition_family"], "glow"]`, to the where of tilted, beside what is there. Leave it off a set only if that set asks for something that is not of the family.';
const NO_SET_WHY =
  "the person's words name Glow-weighted imaging (GLW), and no stack set of the draft asks for it by the family the registry recognised";
const NO_SET_NEXT =
  'An image of that family is asked with the family\'s own clause, `["=", {}, ["field", {}, "acquisition_family"], "glow"]`, in the where of the stack set that asks for it, beside the image\'s own clauses (registry_search with the family\'s word gives them; its images: tilt, bright, map). Add it there. Leave it out only if the question asks for no image of the family.';

describe("an image of a family the words name, asked without the family", () => {
  it("is found where a stack set holds an image's own clauses and not the family's", () => {
    expect(FAMILY_FIELD).toBe("acquisition_family");
    const found = faults(draft("x", { tilted: TILT }), "How many sessions hold a GLW tilt image?");
    expect(found).toEqual([{ key: "family:glow", why: WHY, next: NEXT }]);
    // the kinds of scan a question counts say nothing of which image it is: with or without them, the same
    expect(
      faults(
        draft("x", { tilted: `${TILT}, ["=", {}, ["axis", {}, "disposition"], "acquisition"]` }),
        "How many sessions hold a GLW tilt image?",
      ),
    ).toEqual(found);
    // by any of the family's words, folded as the lookup folds them
    for (const words of [
      "a glow-weighted tilt",
      "the Shimmer Map tilt",
      "Glow Weighted Imaging tilt",
      "glow tilt",
    ])
      expect(faults(draft("x", { tilted: TILT }), words), words).toHaveLength(1);
  });

  it("names each set, and the image a set asks for", () => {
    const [both] = faults(
      draft("x", { tilted: TILT, lit: BRIGHT }),
      "How many sessions hold the GLW tilt and bright images?",
    );
    expect(both?.why).toBe(
      'the person\'s words name Glow-weighted imaging (GLW), and the set tilted asks for its image tilt by ["has", {}, ["axis", {}, "modifier"], "STIR"] alone; the set lit asks for its image bright by ["=", {}, ["axis", {}, "base"], "T2w"] alone: other sequences share that, so the count would hold scans that are not of the family',
    );
    expect(both?.next).toContain("to the where of each of tilted and lit, beside what is there.");
    // one of the two asked under the family: the other still goes back
    const [one] = faults(
      draft("x", { tilted: `${FAMILY}, ${TILT}`, lit: BRIGHT }),
      "How many sessions hold the GLW tilt and bright images?",
    );
    expect(one?.why).toMatch(/and the set lit asks for its image bright by /u);
    expect(one?.why).not.toMatch(/the set tilted/u);
  });

  it("reads a set's clauses through the set it is drawn from, an `and`, a parameter and an `=` for a `has`", () => {
    const from = `ast_version: 1
name: x
sets:
  scans: {grain: stack, where: [${TILT}]}
  thin: {grain: stack, from: scans, where: [["<=", {}, ["field", {}, "slice_thickness"], 1.5]]}
out: {set: thin, level: count}
`;
    expect(faults(from, "GLW tilt images").map((f) => f.why)).toEqual([
      expect.stringMatching(
        /the set scans asks for its image tilt by .* alone; the set thin asks for its image tilt by /u,
      ),
    ]);
    // the family's clause in the set it is drawn from covers the set drawn
    expect(faults(from.replace(`[${TILT}]`, `[${FAMILY}, ${TILT}]`), "GLW tilt images")).toEqual([]);
    expect(
      faults(draft("x", { tilted: `["and", {}, ${TILT}, ${BRIGHT}]` }), "GLW tilt images").map((f) => f.key),
    ).toEqual(["family:glow"]);
    expect(
      faults(draft("x", { tilted: '["=", {}, ["axis", {}, "modifier"], "STIR"]' }), "GLW tilt images"),
    ).toHaveLength(1);
    const byParam = draft("x", { lit: '["in", {}, ["axis", {}, "base"], ["param", {}, "bases"]]' }).replace(
      "sets:",
      "params: {bases: {type: list, value: [T2w]}}\nsets:",
    );
    expect(faults(byParam, "GLW bright images")).toHaveLength(1);
    // a clause inside a `not` or an `or` is not what the set's rows hold
    expect(faults(draft("x", { other: `["not", {}, ${TILT}]`, glow: FAMILY }), "GLW tilt images")).toEqual(
      [],
    );
  });

  it("says so without a set where nothing of the draft asks under the family", () => {
    // the family asked by something that is no image's own clauses
    expect(
      faults(draft("x", { scans: '["=", {}, ["axis", {}, "base"], "PDw"]' }), "How many GLW scans?"),
    ).toEqual([{ key: "family:glow", why: NO_SET_WHY, next: NO_SET_NEXT }]);
    // a draft without a stack set asks for no image
    expect(
      faults("ast_version: 1\nsets:\n  visits: {grain: session}\nout: {set: visits, level: count}\n", "GLW"),
    ).toEqual([]);
  });

  it("passes a draft that asks under the family", () => {
    for (const where of [
      `${FAMILY}, ${TILT}`,
      FAMILY,
      `["=", {}, ["derived", {}, "acquisition_family"], "glow"], ${BRIGHT}`,
      `["in", {}, ["field", {}, "acquisition_family"], ["glow", "ripple"]], ${TILT}`,
    ])
      expect(faults(draft("x", { scans: where }), "How many sessions hold a GLW tilt image?"), where).toEqual(
        [],
      );
    // the image asked under the family in one set: a second set of the same clauses is another item
    expect(
      faults(
        draft("x", { tilted: `${FAMILY}, ${TILT}`, any_tilt: TILT }),
        "a GLW tilt image and any tilt image",
      ),
    ).toEqual([]);
  });

  it("holds each family the words name to its own clause", () => {
    const two = faults(draft("x", { tilted: TILT }), "sessions with a GLW tilt and an RPL tilt");
    expect(two.map((f) => f.key)).toEqual(["family:glow", "family:ripple"]);
    expect(two[1]?.next).toContain('`["=", {}, ["derived", {}, "acquisition_family"], "ripple"]`');
    // a set asked under one family is never told to take the other's clause too: the other goes back without a set
    const one = faults(
      draft("x", { tilted: `${FAMILY}, ${TILT}` }),
      "sessions with a GLW tilt and an RPL tilt",
    );
    expect(one.map((f) => f.key)).toEqual(["family:ripple"]);
    expect(one[0]?.why).toBe(
      "the person's words name Ripple imaging, and no stack set of the draft asks for it by the family the registry recognised",
    );
  });
});

// ------------------------------------------------------------------ every set, and a set left

/** A question of five items, two of them images of the family: the other three share nothing with it. */
const WORDS =
  "How many sessions hold a T1, a diffusion scan and a FLAIR, and also the GLW bright image and its tilt image?";
const NOT_TILT = '["not", {}, ["has", {}, ["axis", {}, "modifier"], "STIR"]]';
const ORIGINAL = '["=", {}, ["axis", {}, "disposition"], "acquisition"]';
const five = (name: string, lit: string, tilted: string): string =>
  draft(name, {
    t1: '["=", {}, ["axis", {}, "base"], "T1w"]',
    dwi: '["=", {}, ["axis", {}, "base"], "DWI"]',
    flair: '["has", {}, ["axis", {}, "modifier"], "FLAIR"]',
    lit,
    tilted,
  });
const LIT = `${BRIGHT}, ${ORIGINAL}, ${NOT_TILT}`;
const TILTED = `${TILT}, ${BRIGHT}, ${ORIGINAL}`;
const TILTED_EXTRA_WHY =
  'the set tilted asks the Glow-weighted imaging (GLW) image tilt with ["=", {}, ["axis", {}, "base"], "T2w"], which its family\'s own clauses for that image do not hold: some makers write no such value, so it leaves out their images';
const TILTED_EXTRA_NEXT =
  'Write the image\'s own clauses in tilted: `["=", {}, ["field", {}, "acquisition_family"], "glow"]`, `["has", {}, ["axis", {}, "modifier"], "STIR"]`, beside the kinds of scan and the other conditions the words ask; keep ["=", {}, ["axis", {}, "base"], "T2w"] only if the person asks for that value itself.';
const BOTH_WHY =
  'the person\'s words name Glow-weighted imaging (GLW), and the set lit asks for its image bright by ["=", {}, ["axis", {}, "base"], "T2w"] alone; the set tilted asks for its image tilt by ["has", {}, ["axis", {}, "modifier"], "STIR"] alone: other sequences share that, so the count would hold scans that are not of the family';
const BOTH_NEXT =
  'Add the family\'s own clause, `["=", {}, ["field", {}, "acquisition_family"], "glow"]`, to the where of each of lit and tilted, beside what is there. Leave it off a set only if that set asks for something that is not of the family.';
const LEFT_WHY =
  'the person\'s words name Glow-weighted imaging (GLW), and the set lit still asks for its image bright by ["=", {}, ["axis", {}, "base"], "T2w"] alone: other sequences share that, so the count would hold scans that are not of the family';
const LEFT_NEXT =
  'Add the family\'s own clause, `["=", {}, ["field", {}, "acquisition_family"], "glow"]`, to the where of lit, beside what is there. Leave it off a set only if that set asks for something that is not of the family.';

describe("a question of several items, two of them images of the family", () => {
  it("names every set that misses the family in one send-back, and no set of another item", () => {
    expect(faults(five("x", LIT, TILTED), WORDS)).toEqual([
      { key: "family:glow", why: BOTH_WHY, next: BOTH_NEXT },
    ]);
  });

  it("holds a later draft that mended one set and not the other, for the set that is left", () => {
    const sent = new Set(["family:glow"]);
    const mended = five("x", LIT, `${FAMILY}, ${TILTED}`);
    // the tilt image asked under the family holds what the bright image never holds: it does not stand for it
    expect(faults(mended, WORDS, CATALOG, sent)).toEqual([
      { key: "family:glow:lit", why: LEFT_WHY, next: LEFT_NEXT },
    ]);
    // the same in a first draft: the set that is left is named, by the family's own key
    expect(faults(mended, WORDS).map((f) => f.key)).toEqual(["family:glow"]);
    // both mended: nothing
    expect(faults(five("x", `${FAMILY}, ${LIT}`, `${FAMILY}, ${TILTED}`), WORDS, CATALOG, sent)).toEqual([]);
    // both left: named again together, under the key of the two
    expect(faults(five("x", LIT, TILTED), WORDS, CATALOG, sent).map((f) => f.key)).toEqual([
      "family:glow:lit,tilted",
    ]);
    // where nothing of the draft asks under the family and no set is found, it is said once and not again
    const none = draft("x", { scans: '["=", {}, ["axis", {}, "base"], "PDw"]' });
    expect(faults(none, WORDS)).toHaveLength(1);
    expect(faults(none, WORDS, CATALOG, sent)).toEqual([]);
  });

  it("goes through the draft so: both named, then the one left, then on as it is", async () => {
    const t = await turnOf("guard-five", WORDS);
    const first = await t.draft(five("five-bare number 6", LIT, TILTED));
    expect(first).toEqual({
      refused: true,
      why: `the draft was not sent to the registry: ${BOTH_WHY}`,
      next: `${BOTH_NEXT} Change only that and draft the whole document again.`,
      stored: false,
    });
    const second = await t.draft(five("five-one-mended number 7", LIT, `${FAMILY}, ${TILTED}`));
    // the set mended under the family also holds a base its tilt image does not hold (test/family-extra.test.ts)
    expect(second).toEqual({
      refused: true,
      why: `the draft was not sent to the registry: ${LEFT_WHY}; and ${TILTED_EXTRA_WHY}`,
      next: `${LEFT_NEXT} ${TILTED_EXTRA_NEXT} Change only that and draft the whole document again.`,
      stored: false,
    });
    expect(draftsSent("five-")).toBe(0);
    // mended: sent
    const third = await t.draft(five("five-mended number 8", `${FAMILY}, ${LIT}`, `${FAMILY}, ${TILTED}`));
    expect(third.document).toBe(408);
    expect(draftsSent("five-mended")).toBe(1);
    // and in another turn, a set named twice and left as it is goes on
    const other = await turnOf("guard-five-left", WORDS);
    await other.draft(five("left-bare number 9", LIT, TILTED));
    expect((await other.draft(five("left-one number 10", LIT, `${FAMILY}, ${TILTED}`))).refused).toBe(true);
    expect((await other.draft(five("left-one number 10", LIT, `${FAMILY}, ${TILTED}`))).document).toBe(410);
  });
});

describe("an image is matched by what it holds", () => {
  it("with the image's `not` clauses, without them, and with another `not` beside", () => {
    const words = "How many sessions hold the GLW bright image?";
    for (const where of [
      BRIGHT,
      `${BRIGHT}, ${NOT_TILT}`,
      `${BRIGHT}, ${NOT_TILT}, ["not", {}, ["has", {}, ["axis", {}, "modifier"], "FatSat"]]`,
      `${BRIGHT}, ["not", {}, ["has", {}, ["axis", {}, "modifier"], "FLAIR"]]`,
      `${BRIGHT}, ${ORIGINAL}, ["~=", {tol: 0.1}, ["derived", {}, "field_strength"], 3.0], ["=", {}, ["axis", {}, "body_region"], "head"]`,
    ]) {
      const found = faults(draft("x", { lit: where }), words);
      expect(
        found.map((f) => f.key),
        where,
      ).toEqual(["family:glow"]);
      expect(found[0]?.why, where).toContain("the set lit asks for its image bright by ");
    }
    // a set that holds what the image never holds still asks by what sequences share, and is named by the image
    // it can be
    const tilted = faults(draft("x", { odd: `${BRIGHT}, ${TILT}` }), words);
    expect(tilted[0]?.why).toContain("the set odd asks for its image tilt by ");
    // an image with no clause of its own left (the family and the kind of scan alone) matches no set
    expect(
      faults(
        draft("x", { derived: '["=", {}, ["axis", {}, "disposition"], "scanner_derived"]', glow: FAMILY }),
        words,
      ),
    ).toEqual([]);
  });

  it("reads a value by any name the catalog gives it", () => {
    const named: Catalog = {
      ...CATALOG,
      axes: CATALOG.axes?.map((a) =>
        a.name === "modifier"
          ? {
              ...a,
              values: a.values.map((v) =>
                v.id === "STIR" ? { ...v, label: "Short tau", aliases: ["ShortTau"], terms: ["tilted"] } : v,
              ),
            }
          : a,
      ),
    };
    for (const value of ["STIR", "stir", "Short tau", "shorttau", "tilted"])
      expect(
        faults(
          draft("x", { tilted: `["has", {}, ["axis", {}, "modifier"], "${value}"]` }),
          "GLW tilt",
          named,
        ),
        value,
      ).toHaveLength(1);
    // another value of the axis is no name of it, and the fault is then the one without a set
    expect(
      faults(draft("x", { tilted: '["has", {}, ["axis", {}, "modifier"], "FLAIR"]' }), "GLW tilt", named)[0]
        ?.why,
    ).toMatch(/no stack set of the draft asks for it/u);
  });
});

describe("words that do not ask for the family", () => {
  it("name it only to leave it out", () => {
    for (const words of [
      "How many T2 scans are not GLW?",
      "T2 scans without glow weighted imaging",
      "tilt images other than the Shimmer Map ones",
      "every tilt image, excluding GLW",
      "tilt images that are no GLW",
    ]) {
      expect(asksFor(words, ["GLW", "glow weighted", "Shimmer Map", "Glow-weighted imaging"]), words).toBe(
        false,
      );
      expect(faults(draft("x", { tilted: TILT }), words), words).toEqual([]);
    }
    // named once to ask and once to leave out: asked
    expect(asksFor("GLW tilt images, not the GLW map", ["GLW"])).toBe(true);
    // a word of leaving out in the sentence before does not reach the name
    expect(asksFor("Not that one. How many GLW tilt images?", ["GLW"])).toBe(true);
    expect(asksFor("without contrast, how many sessions over the years hold a GLW tilt image", ["GLW"])).toBe(
      true,
    );
    // a name that is not found again as it was written counts as asked for
    expect(asksFor("glowweighted tilt", ["glow weighted"])).toBe(true);
  });

  it("name no family, a family by an image's id alone, or one whose images carry no clause", () => {
    expect(faults(draft("x", { tilted: TILT }), "How many sessions hold a STIR image?")).toEqual([]);
    expect(faults(draft("x", { tilted: TILT }), "How many sessions hold a tilt image?")).toEqual([]);
    expect(
      faults(draft("x", { fat: '["has", {}, ["axis", {}, "modifier"], "FatSat"]' }), "PLN tilt"),
    ).toEqual([]);
  });
});

describe("a registry that does not recognise the family of a stack", () => {
  it("is held to nothing: no such field in its catalog, no families, or no catalog", () => {
    const text = draft("x", { tilted: TILT });
    expect(faults(text, "GLW tilt images", OLDER)).toEqual([]);
    expect(faults(text, "GLW tilt images", { ...CATALOG, families: undefined })).toEqual([]);
    expect(faults(text, "GLW tilt images", null)).toEqual([]);
    // the field as a derived one counts as listed
    expect(
      faults(text, "GLW tilt images", {
        ...OLDER,
        derived: [...(OLDER.derived ?? []), { name: "acquisition_family", grain: "stack" }],
      }),
    ).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ through the draft

describe("the draft of a question that names a family", () => {
  it("goes back before the registry is dialled, once a turn, and passes with the clause", async () => {
    const t = await turnOf("guard-1", "How many sessions hold a GLW tilt image?");
    const back = await t.draft(draft("bare-tilt number 1", { tilted: TILT }));
    expect(back).toEqual({
      refused: true,
      why: `the draft was not sent to the registry: ${WHY}`,
      next: `${NEXT} Change only that and draft the whole document again.`,
      stored: false,
    });
    expect(draftsSent("bare-tilt")).toBe(0);
    expect(t.turn.drafted).toEqual([]);
    expect(t.turn.sentBack.has("family:glow")).toBe(true);
    // with the family's clause it is sent
    const sent = await t.draft(draft("under-family number 2", { tilted: `${FAMILY}, ${TILT}` }));
    expect(sent.document).toBe(402);
    expect(draftsSent("under-family")).toBe(1);
  });

  it("is sent back twice at most for a set left as it is, which then goes on; a new turn is held again", async () => {
    const t = await turnOf("guard-2", "How many sessions hold a GLW tilt image and any other tilt image?");
    expect((await t.draft(draft("kept-bare number 3", { tilted: TILT }))).refused).toBe(true);
    // left as it was: named a second time, and said to be still so
    const second = await t.draft(draft("kept-bare number 3", { tilted: TILT }));
    expect(second.refused).toBe(true);
    expect(String(second.why)).toContain("the set tilted still asks for its image tilt by ");
    expect([...t.turn.sentBack]).toEqual(["family:glow", "family:glow:tilted"]);
    expect(draftsSent("kept-bare")).toBe(0);
    // named twice and still as it was: the way out for a set that truly asks for something else
    const kept = await t.draft(draft("kept-bare number 3", { tilted: TILT }));
    expect(kept.document).toBe(403);
    expect(draftsSent("kept-bare")).toBe(1);
    const later = await turnOf("guard-2", "And the GLW tilt images alone?");
    expect((await later.draft(draft("later-bare number 4", { tilted: TILT }))).refused).toBe(true);
    expect(draftsSent("later-bare")).toBe(0);
  });

  it("stands beside the other faults of a draft, each once", () => {
    const turn = { message: "GLW tilt images", readings: [], sentBack: new Set<string>() };
    const text = draft("x", { tilted: '["has", {exact: true}, ["axis", {}, "modifier"], "STIR"]' });
    expect(draftFaults(text, turn, null, CATALOG).map((f) => f.key)).toEqual([
      "family:glow",
      "exact-first:modifier",
    ]);
    // without the catalog the draft is held to what it was held to before
    expect(draftFaults(text, turn).map((f) => f.key)).toEqual(["exact-first:modifier"]);
    expect(sendDraftBack(draft("x", { tilted: TILT }), turn, null, CATALOG)).not.toBeNull();
    expect(sendDraftBack(draft("x", { tilted: TILT }), turn, null, CATALOG)).not.toBeNull();
    expect(sendDraftBack(draft("x", { tilted: TILT }), turn, null, CATALOG)).toBeNull();
  });

  it("is sent as it is on a registry that lists no such field", async () => {
    served = OLDER;
    forgetPrelude();
    const t = await turnOf("guard-3", "How many sessions hold a GLW tilt image?", "bo@lab");
    const sent = await t.draft(draft("older-bare number 5", { tilted: TILT }));
    expect(sent.document).toBe(405);
    expect(t.turn.sentBack.size).toBe(0);
    served = CATALOG;
    forgetPrelude();
  });
});

// ------------------------------------------------------------------ the skill

describe("the find skill, on an image of a family", () => {
  it("asks it with the family the registry recognised, never by a weighting or construct alone", () => {
    const find = loadSkills(["./stations"], ["find-data"]).get("find-data");
    if (!find) throw new Error("no find-data");
    const axes = find.body.split("\n").find((x) => x.startsWith("- **A 3D FLAIR**")) ?? "";
    expect(axes).toMatch(
      /are looked up first with `registry_search`, and the family's own clauses are used: the family the registry recognised \(`acquisition_family`\), never a weighting or construct alone\./u,
    );
    expect(axes.split(/\s+/u).length).toBeLessThan(160);
  });
});
