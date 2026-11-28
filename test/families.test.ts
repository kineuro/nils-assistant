// SPDX-License-Identifier: AGPL-3.0-only
// The families of images and the kinds of scan a question counts, with
// invented families, names and numbers. The registry's pack files what one
// acquisition of a family leaves in a session and the clauses that find each
// image; the assistant finds the family a person's words name and shows it
// whole, and writes nothing of any family itself. Held here:
// - the summary lists each family in one line, and grows by little;
// - the search finds a family by one of its words, its label or its id, or
//   by an image's id, whatever the case, the spaces and the hyphens, and
//   shows it whole and bounded, beside the sorting values the words name;
// - words that name no sorting value and no family are looked for in the
//   scanners' own header text, said as header text;
// - the kinds of scan the registry adds to a question that names none are
//   relayed as a reading that asks nothing;
// - a catalog without families reads as before.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "families-"));
process.env.ASSISTANT_LEDGER = join(dir, "seam.sqlite");

const { stubEngine } = await import("./child/stub-engine.ts");
const { probeEngineAuth, registerStation } = await import("../src/seam/for.ts");
const { loadManifests } = await import("../src/stations/manifest.ts");
const { conversationOf, newTurn } = await import("../src/one/state.ts");
const { partLines, readingsNext, readingsOf, searchCatalog, TOOLS } = await import("../src/one/tools.ts");
const {
  clauseText,
  FAMILY_CHARS,
  familiesFound,
  familyLines,
  folded,
  HEADER_VALUE_CHARS,
  HEADER_VALUES,
  headerLine,
  headerMatches,
} = await import("../src/one/families.ts");
const { flawedComplaint, widerSaidComplaint } = await import("../src/one/checks.ts");
const { factsSummary } = await import("../src/one/facts.ts");
const { loadSkills } = await import("../src/one/skills.ts");
const { forgetPrelude, renderCatalog } = await import("../src/stations/prelude.ts");
type Catalog = import("../src/stations/prelude.ts").Catalog;
type Family = import("../src/stations/prelude.ts").Family;

/** An invented family: one acquisition leaves an image the scanner acquired and a map computed from it. */
const GLOW: Family = {
  family: "glow",
  label: "Glow-weighted imaging (GLW)",
  terms: ["GLW", "glow weighted", "Shimmer Map"],
  summary: "an invented family: one acquisition leaves a bright image and a map computed from it",
  products: [
    {
      id: "bright",
      what: "the image the scanner acquired",
      acquired: true,
      where: [
        ["=", {}, ["axis", {}, "base"], "T2w"],
        ["=", {}, ["axis", {}, "disposition"], "acquisition"],
      ],
      note: "one maker files it under another base",
    },
    {
      id: "dim-map",
      what: "a map computed from the bright image",
      acquired: false,
      where: [
        ["=", {}, ["axis", {}, "base"], "PDw"],
        ["not", {}, ["has", {}, ["axis", {}, "modifier"], "STIR"]],
      ],
    },
  ],
  ask: [
    {
      words: "the bright image with its map",
      sets: 'glow_bright:\n  grain: stack\n  of: visits\n  where: [["=", {}, ["axis", {}, "base"], "T2w"]]\n',
      note: "the same acquisition is read as the same session",
    },
  ],
  raw: [{ field: "text_series_description", what: "a maker's product word for the map appears here" }],
};
/** A second invented family that leaves an image of the same id. */
const RIPPLE: Family = {
  family: "ripple",
  label: "Ripple imaging",
  terms: ["RPL"],
  products: [
    { id: "bright", what: "its first echo", where: [["=", {}, ["axis", {}, "base"], "T1w"]] },
    { id: "echo-two", what: "its second echo", where: [["=", {}, ["axis", {}, "base"], "PDw"]] },
  ],
};
/** A family too long to show whole: thirty images of many words each. */
const LONG: Family = {
  family: "longform",
  label: "Longform imaging",
  terms: ["LGF"],
  summary: "an invented family with many images",
  products: Array.from({ length: 30 }, (_, i) => ({
    id: `part-${i + 1}`,
    what: `image ${i + 1} of the family, ${"with many words about what it is ".repeat(6).trim()}`,
    acquired: i % 2 === 0,
    where: [["=", {}, ["axis", {}, "base"], "T2w"]],
  })),
  ask: [{ words: "all of it", sets: "longform_all:\n  grain: stack\n  of: visits\n" }],
};

/** The fixture catalog as a registry without families serves it. */
const BEFORE = JSON.parse(readFileSync("test/vectors/catalog-vocabulary.json", "utf8")) as Catalog;
/** The same catalog with the kinds of scan a question counts, a second header text field, and no family. */
const KINDS: Catalog = {
  ...BEFORE,
  levels: BEFORE.levels?.map((l) =>
    l.level === "stack"
      ? { ...l, fields: [...l.fields, { path: "text_protocol_name", type: "text", class: "plain" }] }
      : l,
  ),
  axes: BEFORE.axes?.map((a) =>
    a.name === "disposition"
      ? {
          ...a,
          ask_default: ["acquisition", "scanner_derived"],
          values: ["acquisition", "scanner_derived", "reformat", "scout"].map((id) => ({ id, label: id })),
        }
      : a,
  ),
};
/** And with the three invented families. */
const CATALOG: Catalog = { ...KINDS, families: [GLOW, LONG, RIPPLE] };

/** The kinds of scan the registry added to a stack set that named none, as the repairs carry it. */
const added = (path: string) => ({
  path,
  what: "added disposition in acquisition, scanner_derived: reformats, scouts, working scans, display composites and excluded stacks are left out unless the question names them, by writing the disposition clause the words ask for.",
  read: {
    kind: "default",
    axis: "disposition",
    wrote: "",
    as_axis: "disposition",
    as_value: "acquisition, scanner_derived",
    as_values: ["acquisition", "scanner_derived"],
  },
});
const WIDER = {
  path: "sets.scans.where[0]",
  what: "body_part = brain written alone was read as body_region = head.",
  read: { kind: "wider", axis: "body_part", wrote: "brain", as_axis: "body_region", as_value: "head" },
};

/** The most common header texts of the two fields, as the values door answers them. */
const DESCRIPTIONS = [
  ["t2_fast_sag", 40],
  ["Zephyr Map 3D", 12],
  ["zephyr_tra_thin", 9],
  ["AVERAGE DC", 7],
  [`ZEPHYR ${"long ".repeat(30)}`, 3],
];
let served: Catalog = CATALOG;
let shapes = false;
const engine = await stubEngine((c) => {
  const p = c.path.split("?")[0];
  const text = String((c.body as { text?: string } | null)?.text ?? "");
  if (p === "/api/capabilities") return { body: { auth: "off", detail: "sensitive" } };
  if (p === "/api/ask/catalog") return { body: served };
  if (p === "/api/ask/catalog/stack/text_series_description/values")
    return shapes
      ? { body: { level: "stack", field: "text_series_description", kind: "shapes", items: [["a9_aaa", 4]] } }
      : {
          body: {
            level: "stack",
            field: "text_series_description",
            kind: "values",
            items: DESCRIPTIONS,
            distinct: 5,
            truncated: false,
          },
        };
  if (p === "/api/ask/catalog/stack/text_protocol_name/values")
    return {
      body: { level: "stack", field: "text_protocol_name", kind: "values", items: [["Head routine", 50]] },
    };
  if (p === "/api/ask/draft") {
    const document = 300 + Number(/number (\d+)/u.exec(text)?.[1] ?? 0);
    const repairs = text.includes("three-sets")
      ? [added("sets.a"), added("sets.b"), added("sets.c")]
      : text.includes("with-wider")
        ? [WIDER, added("sets.scans")]
        : text.includes("kinds-added")
          ? [added("sets.scans")]
          : [];
    return {
      body: {
        document,
        hash: "h",
        diagnosis: { valid: true, issues: [], repairs, warnings: [], funnel: [], zero_rows: null },
        repairs,
      },
    };
  }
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
/** One turn of a chat, with its tools. */
function turnOf(id: string, message: string, subject = "anna@lab") {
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
  return { turn, convo, run, draft: (text: string) => run("query_draft", { text }) };
}
/** How many times the values door of a header text field was asked. */
const valuesAsked = (): number => engine.seen.filter((c) => /\/values(?:\?|$)/u.test(c.path)).length;

// ------------------------------------------------------------------ the summary

const HEADING =
  "Families of images (what one acquisition of a kind leaves in a session; registry_search with one of a family's words gives it whole, each image with the clauses that find it):";

describe("the families in the registry's summary", () => {
  const text = renderCatalog(CATALOG);
  const lines = text.split("\n");

  it("lists each family in one line, with its label and its words, and no image of it", () => {
    expect(lines).toContain(HEADING);
    expect(lines).toContain("- glow: Glow-weighted imaging (GLW); words: GLW, glow weighted, Shimmer Map");
    expect(lines).toContain("- longform: Longform imaging; words: LGF");
    expect(lines).toContain("- ripple: Ripple imaging; words: RPL");
    // what a family leaves is the search's to say
    for (const part of ["dim-map", "echo-two", "part-1", "the image the scanner acquired", "glow_bright"])
      expect(text).not.toContain(part);
    // right after the axes, and with them in the scans' part
    const at = lines.indexOf(HEADING);
    expect(lines[at - 1]).toMatch(/^(?:- | {2}- )/u);
    const scans = partLines(text, "scans");
    expect(scans).toContain(HEADING);
    expect(scans).toContain("- ripple: Ripple imaging; words: RPL");
    // the facts carry the lines as they are
    expect(factsSummary(text)).toContain(
      "- glow: Glow-weighted imaging (GLW); words: GLW, glow weighted, Shimmer Map",
    );
  });

  it("says which kinds of scan a question counts, on the axis's own line", () => {
    expect(lines).toContain(
      "- disposition (a question counts acquisition, scanner_derived unless it names others): acquisition, scanner_derived, reformat, scout",
    );
  });

  it("grows by little: the heading and one short line a family", () => {
    const without = renderCatalog(KINDS);
    const grown = text.length - without.length;
    // the heading, and for each family its id, its label and its words
    expect(grown).toBe(330);
    expect(factsSummary(text).length - factsSummary(without).length).toBe(330);
    expect(grown - HEADING.length - 1).toBeLessThan(80 * 3);
    // the kinds a question counts: one note on one line
    const plain = renderCatalog({
      ...KINDS,
      axes: KINDS.axes?.map(({ ask_default: _d, ...a }) => a),
    });
    expect(without.length - plain.length).toBe(72);
  });

  it("reads as before on a catalog without families and without the kinds", () => {
    const before = renderCatalog(BEFORE);
    expect(before).not.toMatch(/Families of images|a question counts/u);
    expect(renderCatalog({ ...BEFORE, families: [] })).toBe(before);
    expect(searchCatalog(BEFORE, "GLW")).toEqual([]);
    expect(searchCatalog({ ...CATALOG, families: undefined }, "brain")).toEqual(
      searchCatalog(KINDS, "brain"),
    );
  });
});

// ------------------------------------------------------------------ the lookup

const HEAD =
  "family glow: Glow-weighted imaging (GLW). an invented family: one acquisition leaves a bright image and a map computed from it. Known as: GLW, glow weighted, Shimmer Map. Its images: bright, dim-map.";
const BRIGHT =
  'family glow, image bright (acquired by the scanner): the image the scanner acquired. Found by a stack set whose where holds all of: [["=", {}, ["axis", {}, "base"], "T2w"], ["=", {}, ["axis", {}, "disposition"], "acquisition"]]. Note: one maker files it under another base.';
const DIM =
  'family glow, image dim-map (computed or made from others, not acquired): a map computed from the bright image. Found by a stack set whose where holds all of: [["=", {}, ["axis", {}, "base"], "PDw"], ["not", {}, ["has", {}, ["axis", {}, "modifier"], "STIR"]]].';
const RAW =
  "family glow, header text text_series_description (the scanners' own words, never a sorting value): a maker's product word for the map appears here.";
const EXAMPLE =
  'family glow, a worked example for "the bright image with its map", the sets of its document:\nglow_bright:\n  grain: stack\n  of: visits\n  where: [["=", {}, ["axis", {}, "base"], "T2w"]]\nNote: the same acquisition is read as the same session.';
const WHOLE = [HEAD, BRIGHT, DIM, RAW, EXAMPLE];

describe("a family found by a person's word", () => {
  const of = (words: string): string[] => familiesFound(CATALOG.families, words).map((f) => f.family.family);

  it("is shown whole: what it is, each image with the clauses that find it, the header text, the example", () => {
    expect(searchCatalog(CATALOG, "GLW")).toEqual(WHOLE);
    expect(WHOLE.join("").length).toBeLessThan(FAMILY_CHARS);
  });

  it("is found by a term, its label, a part of the label or its id, with case, spaces and hyphens folded", () => {
    for (const words of [
      "GLW",
      "glw",
      "Glw images",
      "glow weighted",
      "Glow-Weighted",
      "glowweighted scans",
      "shimmer map",
      "Shimmer-Map",
      "ShimmerMap",
      "shimmer maps",
      "Glow-weighted imaging",
      "glow weighted imaging (GLW)",
      "glow",
      "what is a GLW scan?",
    ])
      expect(of(words), words).toEqual(["glow"]);
    // never by a part of a word, or by one word of a name of several
    for (const words of ["glowing", "GLW2", "shimmer", "weighted", "map", "imaging"])
      expect(of(words), words).toEqual([]);
    expect(folded("Glow-Weighted (GLW)")).toBe("glowweightedglw");
    expect(of("")).toEqual([]);
  });

  it("is found by the id of one of its images, and then shows that image and names the others", () => {
    expect(searchCatalog(CATALOG, "dim map")).toEqual([HEAD, DIM]);
    expect(of("Dim-Map")).toEqual(["glow"]);
    // an id two families share finds both, each with its own image
    const both = searchCatalog(CATALOG, "bright");
    expect(both).toEqual([
      HEAD,
      BRIGHT,
      "family ripple: Ripple imaging. Known as: RPL. Its images: bright, echo-two.",
      'family ripple, image bright: its first echo. Found by a stack set whose where holds all of: [["=", {}, ["axis", {}, "base"], "T1w"]].',
    ]);
    // a family named by its own word comes before one found by an image's id, and shows the image asked first
    const named = searchCatalog(CATALOG, "RPL echo two bright");
    expect(named[0]).toMatch(/^family ripple: /u);
    expect(named[1]).toMatch(/^family ripple, image bright/u);
    expect(named[2]).toMatch(/^family ripple, image echo-two/u);
    expect(named[3]).toBe(HEAD);
    expect(named[4]).toBe(BRIGHT);
  });

  it("stands beside the sorting values the words name, with what they mean", () => {
    const found = searchCatalog(CATALOG, "GLW brain");
    expect(found.slice(0, WHOLE.length)).toEqual(WHOLE);
    expect(found.some((l) => l.startsWith("scan sorting body_region = head"))).toBe(true);
    expect(found.some((l) => l.startsWith("scan sorting body_part = brain"))).toBe(true);
  });

  it("is bounded: a family too long says what did not fit and how to ask for one image", () => {
    const long = searchCatalog(CATALOG, "LGF");
    const shown = long.filter((l) => l.startsWith("family longform, image "));
    expect(shown.length).toBeGreaterThan(5);
    expect(shown.length).toBeLessThan(30);
    const tail = long.at(-1) as string;
    // its head, its thirty images and its example are its parts; what was not shown is counted
    const left = 32 - (long.length - 1);
    expect(left).toBeGreaterThan(15);
    expect(tail).toBe(
      `family longform: ${left} more parts of it did not fit here. Search one image by its id alone (${Array.from({ length: 30 }, (_, i) => `part-${i + 1}`).join(", ")}) for that image.`,
    );
    expect(long.slice(0, -1).join("").length).toBeLessThanOrEqual(FAMILY_CHARS);
    // the image asked by its id is shown, whatever its place in the family
    const one = searchCatalog(CATALOG, "part-29").filter((l) => l.startsWith("family "));
    expect(one).toHaveLength(2);
    expect(one[1]).toMatch(
      /^family longform, image part-29 \(acquired by the scanner\): image 29 of the family, /u,
    );
    // two families share one budget
    const two = familyLines(familiesFound(CATALOG.families, "LGF GLW"));
    expect(two.filter((l) => !/did not fit here/u.test(l)).join("").length).toBeLessThanOrEqual(FAMILY_CHARS);
    expect(familyLines(familiesFound(CATALOG.families, "GLW"), 300)).toEqual([
      HEAD,
      "family glow: 4 more parts of it did not fit here. Search one image by its id alone (bright, dim-map) for that image.",
    ]);
  });

  it("writes a clause as a document writes it", () => {
    expect(clauseText(["=", {}, ["axis", {}, "base"], "T2w"])).toBe('["=", {}, ["axis", {}, "base"], "T2w"]');
    expect(clauseText(["~=", { tol: 0.1 }, ["derived", { third: "slice_thickness" }, "voxel"], 1])).toBe(
      '["~=", {tol: 0.1}, ["derived", {third: "slice_thickness"}, "voxel"], 1]',
    );
    expect(clauseText([["in", {}, ["axis", {}, "disposition"], ["acquisition", "reformat"]]])).toBe(
      '[["in", {}, ["axis", {}, "disposition"], ["acquisition", "reformat"]]]',
    );
  });

  it("comes through the tool, with no look into the header text", async () => {
    const t = turnOf("families-1", "How many GLW scans are there?");
    const before = valuesAsked();
    const found = (await t.run("registry_search", { words: "GLW" })) as { registry_data: string[] };
    expect(found.registry_data).toEqual(WHOLE);
    // a sorting value alone needs none either
    await t.run("registry_search", { words: "flair" });
    expect(valuesAsked()).toBe(before);
  });
});

// ------------------------------------------------------------------ the header text

const HEADER =
  'header text text_series_description (the scanners\' own words, never a sorting value; counted with ["contains", {}, ["field", {}, "text_series_description"], "<text>"] on a stack set): "Zephyr Map 3D", "zephyr_tra_thin", "ZEPHYR long long long long long long long long long long long long long long lon…"';

describe("words that name no sorting value and no family", () => {
  it("are looked for in the scanners' own header text, said as header text, once a conversation", async () => {
    const t = turnOf("header-1", "How many zephyr scans are there?");
    const before = valuesAsked();
    const found = (await t.run("registry_search", { words: "zephyr" })) as { registry_data: string[] };
    expect(found.registry_data).toEqual([HEADER]);
    expect(JSON.stringify(found)).not.toMatch(/scan sorting/u);
    // one call a text field the catalog lists, and none the second time
    expect(valuesAsked() - before).toBe(2);
    const again = (await t.run("registry_search", { words: "zephyr map" })) as { registry_data: string[] };
    expect(again.registry_data[0]).toMatch(/: "Zephyr Map 3D", "zephyr_tra_thin", /u);
    expect(valuesAsked() - before).toBe(2);
    // the protocol names hold none of the words: no line of them
    expect(JSON.stringify(found)).not.toMatch(/text_protocol_name/u);
    const head = (await t.run("registry_search", { words: "routine" })) as { registry_data: string[] };
    expect(head.registry_data).toEqual([
      'header text text_protocol_name (the scanners\' own words, never a sorting value; counted with ["contains", {}, ["field", {}, "text_protocol_name"], "<text>"] on a stack set): "Head routine"',
    ]);
  });

  it("answers as before where no header text holds them, or the person's detail shows shapes", async () => {
    const t = turnOf("header-2", "How many quasar scans are there?");
    expect(await t.run("registry_search", { words: "quasar" })).toEqual({
      refused: true,
      why: "the registry has no name like quasar",
      next: "Say so plainly, naming the closest names the summary lists, or try other words.",
    });
    shapes = true;
    const held = turnOf("header-3", "How many zephyr scans are there?");
    expect((await held.run("registry_search", { words: "zephyr" })).refused).toBe(true);
    shapes = false;
  });

  it("finds a value by the start of one of its words, more words first, bounded", () => {
    const values = DESCRIPTIONS.map((d) => String(d[0]));
    expect(headerMatches(values, "zephyr")).toHaveLength(3);
    expect(headerMatches(values, "thin zephyr")[0]).toBe("zephyr_tra_thin");
    // a short word is no part of a longer one; a longer word is found anywhere
    expect(headerMatches(values, "age")).toEqual([]);
    expect(headerMatches(values, "verage")).toEqual(["AVERAGE DC"]);
    expect(headerMatches(values, "the scans of")).toEqual([]);
    expect(headerMatches(values, "t2")).toEqual([]);
    const many = Array.from({ length: 30 }, (_, i) => `zephyr ${i}`);
    expect(headerMatches(many, "zephyr")).toHaveLength(HEADER_VALUES);
    expect(headerMatches(values, "zephyr").at(-1)?.length).toBe(HEADER_VALUE_CHARS + 1);
    expect(headerLine("text_protocol_name", ["a"])).toMatch(/^header text text_protocol_name \(/u);
  });
});

// ------------------------------------------------------------------ the kinds of scan a question counts

const KINDS_FIRST = (sets: string): string =>
  `The registry added the kinds of scan a question counts unless it says (disposition acquisition or scanner_derived) to ${sets}: the count holds original acquisitions and scanner-derived images, and leaves reformats, scouts and working scans out. That is the reading unless the person's words name other kinds of image (reformats too, every image): only then is the disposition clause written as their words ask. Otherwise keep the document, and draft nothing for it. Say it in the answer in one clause only where the person's words named a kind of image; otherwise say nothing of it.`;
const KINDS_AGAIN =
  "The registry added the kinds of scan a question counts unless it says (disposition acquisition or scanner_derived) again, as was said before in this turn: keep the document.";

describe("the kinds of scan the registry adds to a question that names none", () => {
  it("are relayed as a reading that asks nothing: no redraft, not flawed, not held", async () => {
    const t = turnOf("kinds-1", "How many T1 scans are there?");
    const out = await t.draft("name: kinds-added number 1\n");
    expect(out.document).toBe(301);
    expect(out.readings).toEqual([{ path: "sets.scans", what: added("sets.scans").what }]);
    expect(out.about_readings).toBe(KINDS_FIRST("the stack set that names none"));
    expect(out.repairs).toEqual([]);
    expect(t.turn.flawed).toEqual([]);
    expect(t.turn.widened).toEqual([]);
    expect([...t.turn.sentBack]).toEqual(["reading:default"]);
    expect(flawedComplaint(t.turn, "31 scans are T1 (document 301).")).toBeNull();
    expect(widerSaidComplaint(t.turn, "31 scans are T1 (document 301).")).toBeNull();
    // the second time in a turn it is said in a line
    expect((await t.draft("name: kinds-added number 2\n")).about_readings).toBe(KINDS_AGAIN);
  });

  it("are said once for a question of several stack sets, with the other places", async () => {
    const t = turnOf("kinds-2", "How many sessions hold a T1, a T2 and a FLAIR?");
    const out = await t.draft("name: three-sets number 3\n");
    expect(out.readings).toEqual([
      { path: "sets.a", what: added("sets.a").what, also_at: ["sets.b", "sets.c"] },
    ]);
    expect(out.about_readings).toBe(KINDS_FIRST("the 3 stack sets that name none"));
  });

  it("stand beside a wider reading, which is still held in the answer", async () => {
    const t = turnOf("kinds-3", "How many scans are all brain?");
    const out = await t.draft("name: with-wider number 4\n");
    expect(out.readings).toEqual([
      { path: WIDER.path, what: WIDER.what },
      { path: "sets.scans", what: added("sets.scans").what },
    ]);
    expect(String(out.about_readings)).toMatch(/^The registry read body_part = brain, written alone, /u);
    expect(String(out.about_readings).endsWith(KINDS_FIRST("the stack set that names none"))).toBe(true);
    expect(widerSaidComplaint(t.turn, "31 scans (document 304).")).toMatch(/with the word head$/u);
  });

  it("are read from the repairs with nothing written, and glossed only where the kinds are the known two", () => {
    const [one] = readingsOf([added("sets.scans")]);
    expect(one).toEqual({
      path: "sets.scans",
      what: added("sets.scans").what,
      kind: "default",
      axis: "disposition",
      wrote: "",
      as_axis: "disposition",
      as_value: "acquisition, scanner_derived",
      as_values: ["acquisition", "scanner_derived"],
    });
    // any other reading still names what was written
    expect(
      readingsOf([{ path: "p", what: "w", read: { kind: "wider", wrote: "", as_value: "head" } }]),
    ).toEqual([]);
    // the values without the list, and a pack that counts other kinds: said by their names, with no gloss
    const other = readingsOf([
      {
        path: "sets.scans",
        what: "added.",
        read: { kind: "default", axis: "disposition", wrote: "", as_value: "acquisition, reformat" },
      },
    ]);
    expect(readingsNext(newTurn("kinds-4", "How many?"), 1, other)).toBe(
      "The registry added the kinds of scan a question counts unless it says (disposition acquisition or reformat) to the stack set that names none: the count holds those kinds and leaves every other kind out, as the registry's sentence says. That is the reading unless the person's words name other kinds of image (reformats too, every image): only then is the disposition clause written as their words ask. Otherwise keep the document, and draft nothing for it. Say it in the answer in one clause only where the person's words named a kind of image; otherwise say nothing of it.",
    );
  });

  it("is absent from a registry that adds none", async () => {
    const t = turnOf("kinds-5", "How many scans are there?");
    const out = await t.draft("name: plain number 5\n");
    expect(Object.keys(out)).toEqual(["document", "diagnosis", "preview", "repairs"]);
    expect(t.turn.sentBack.size).toBe(0);
  });
});

// ------------------------------------------------------------------ the skill

describe("the find skill, on the kinds of scan and the families", () => {
  const find = loadSkills(["./stations"], ["find-data"]).get("find-data");
  if (!find) throw new Error("no find-data");
  const bullet = (start: string): string => find.body.split("\n").find((x) => x.startsWith(start)) ?? "";

  it("says what a scan is counted as unless the words say, and how the words that say are written", () => {
    const scan = bullet("- **A scan**");
    expect(scan).toMatch(
      /^- \*\*A scan\*\* is counted as an original acquisition or a scanner-derived image, without reformats, scouts and working scans, unless the words say: write no `disposition` clause for that, the registry adds it and says so \(`readings`\)\./u,
    );
    expect(scan).toMatch(
      /\*\*Original acquisitions only\*\* is `\["=", \{\}, \["axis", \{\}, "disposition"\], "acquisition"\]`/u,
    );
    expect(scan).toMatch(
      /\*\*reformats too\*\* or \*\*every image\*\* is the clause listing the kinds as the facts name them, `\["in", \{\}, \["axis", \{\}, "disposition"\], \["acquisition", "scanner_derived", "reformat"\]\]`\.$/u,
    );
    expect(scan.split(/\s+/u).length).toBeLessThan(90);
    // the rule it replaces is gone
    expect(find.body).not.toMatch(/a stack of any disposition/u);
    expect(bullet("- **Only what the words ask**").split(/\s+/u).length).toBeLessThan(150);
  });

  it("looks a family's images up first, and names no family's content", () => {
    const axes = bullet("- **A 3D FLAIR**");
    expect(axes).toMatch(
      /\*\*Images of a family\*\* the words name \(SWI, Dixon, synthetic MRI, diffusion, perfusion and the like\) are looked up first with `registry_search`, and the family's own clauses are used\./u,
    );
    expect(axes).toMatch(
      /An axis is compared with `=`, `has` for a multi-valued one, or `in` over a list of its values; never bound as a value, never a column of a record\./u,
    );
    expect(axes.split(/\s+/u).length).toBeLessThan(160);
    // an axis's values may be listed in a clause, as the registry writes the kinds of scan
    expect(bullet("- A **clause**")).toMatch(
      /never an inline list inside a clause, but for an axis's values \(`disposition`, above\)\./u,
    );
  });
});

describe("a registry without families, through the tool", () => {
  it("answers a search as before", async () => {
    served = BEFORE;
    forgetPrelude();
    const t = turnOf("families-before", "what is a GLW scan?", "bo@lab");
    const found = (await t.run("registry_search", { words: "brain" })) as { registry_data: string[] };
    expect(found.registry_data.every((l) => !l.startsWith("family "))).toBe(true);
    expect(found.registry_data.some((l) => l.startsWith("scan sorting body_part = brain"))).toBe(true);
    served = CATALOG;
    forgetPrelude();
  });
});
