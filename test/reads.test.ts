// SPDX-License-Identifier: AGPL-3.0-only
// What the registry read, relayed to the model as it is, with made-up names
// and numbers. A chat wrote the fine value of a word's own name where the
// wider one was meant, put a condition of three items on a fourth that could
// never meet it, and then explained the count of none as a fact of the data.
// The registry now says these things itself; held here:
// - a reading among a draft's repairs (a value under its stored word, a fine
//   value written alone read as its wider one) reaches the model whole, with
//   what to do, and a wider reading is said in the answer;
// - the warning of a set emptied by two conditions that never hold together
//   (emptied_by) sends the model to draft again, once a turn;
// - a count of 0 is none as an empty list is: never explained, never probed;
// - a zero whose stage counts the draft cut is diagnosed once more, with the
//   door's whole time, before the model reads it; a stored question tried
//   again relays the registry's warnings as a draft does;
// - the summary and the search say which fine value is read wider alone,
//   and never how it is kept alone: a draft that keeps a value alone before
//   the registry read it in the turn goes back before it is sent;
// - a registry that sends none of it is read as before.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "reads-"));
process.env.ASSISTANT_LEDGER = join(dir, "seam.sqlite");

const { stubEngine } = await import("./child/stub-engine.ts");
const { probeEngineAuth, registerStation } = await import("../src/seam/for.ts");
const { loadManifests } = await import("../src/stations/manifest.ts");
const { conversationOf, newTurn } = await import("../src/one/state.ts");
const {
  answersNone,
  axisAbout,
  cutNote,
  emptiedOf,
  readingsNext,
  readingsOf,
  searchCatalog,
  sortingLine,
  TOOLS,
  warningsNext,
  warningsOf,
  ZERO_GUARD,
} = await import("../src/one/tools.ts");
const { complaintsOf, flawedComplaint, widerSaidComplaint } = await import("../src/one/checks.ts");
const { draftFaults, keptAlone, readDraft, sendDraftBack } = await import("../src/one/readings.ts");
const { factsSummary } = await import("../src/one/facts.ts");
const { loadSkills } = await import("../src/one/skills.ts");
const { forgetPrelude, renderAxis, renderCatalog } = await import("../src/stations/prelude.ts");
type Catalog = import("../src/stations/prelude.ts").Catalog;

/** The fixture catalog as a registry serves it before it says which fine value is read wider. */
const BEFORE = JSON.parse(readFileSync("test/vectors/catalog-vocabulary.json", "utf8")) as Catalog;
/** The same catalog with the one fine value its pack declares as read as its wider value when written alone. */
const CATALOG: Catalog = {
  ...BEFORE,
  axes: BEFORE.axes?.map((a) =>
    a.name === "body_part"
      ? {
          ...a,
          values: a.values.map((v) =>
            v.id === "brain" ? { ...v, read_as: { axis: "body_region", value: "head" } } : v,
          ),
        }
      : a,
  ),
};

const EXACT = '["=", {exact: true}, ["axis", {}, "body_part"], "brain"]';
/** A fine value written alone, read as its wider value, as the registry's repairs carry it. */
const WIDER = {
  path: "sets.eligible.where[1]",
  what: "body_part = brain written alone was read as body_region = head, which covers brain and brain-neck; the stored document holds body_region = head.",
  read: {
    kind: "wider",
    axis: "body_part",
    wrote: "brain",
    as_axis: "body_region",
    as_value: "head",
    exact: EXACT,
  },
};
/** A value named by a maker's word, rewritten to the one stored word. */
const WORD = {
  path: "sets.t1.where[0]",
  what: "technique FLASH is stored as SPGRE; the stored document holds SPGRE.",
  read: { kind: "word", axis: "technique", wrote: "FLASH", as_axis: "technique", as_value: "SPGRE" },
};
/** A structural repair, as before: no reading. */
const WRAPPED = { path: "sets.good.attach", what: "wrapped a lone relation in a list" };

/** The warning of a set emptied by two conditions that never hold together, as the diagnosis carries it. */
const EMPTIED_BY = {
  code: "emptied_by",
  path: "sets.eligible.where[0]",
  message:
    "swi keeps no row: disposition = acquisition (from eligible) and provenance = reconstruction (sets.swi.where[2]) hold together on no scan; without sets.eligible.where[0] swi holds 212 rows.",
  next: "write swi as a set of its own without disposition = acquisition, or leave the clause out where the words do not put it on this item",
};
const stage = (set: string, name: string, rows: number, subjects: number) => ({
  set,
  grain: "stack",
  stage: name,
  rows,
  subjects,
});
const FUNNEL = [
  stage("eligible", "source", 4210, 300),
  stage("eligible", "where disposition = acquisition", 3600, 290),
  stage("swi", "source", 3600, 290),
  stage("swi", "where provenance = reconstruction", 0, 0),
];
const NAMED = "no stack of swi survives where provenance = reconstruction; everything after it is empty";
const diagnosis = (over: Record<string, unknown> = {}) => ({
  valid: true,
  issues: [],
  repairs: [],
  warnings: [],
  funnel: [stage("eligible", "source", 4210, 300), stage("eligible", "where base = T1w", 31, 20)],
  zero_rows: null,
  ...over,
});

/** A diagnosis whose stage counts ran past the time they were given, as the registry answers it. */
const PARTS = ["funnel", "drops", "ties", "coarse"];
const cutAt = (budget_ms: number) => ({
  valid: true,
  issues: [],
  repairs: [],
  unavailable: { code: "timeout", parts: PARTS, budget_ms, why: `the counts ran past ${budget_ms} ms` },
});
/** The warning of a filter narrower than the words, as the diagnosis carries it. */
const NARROW = {
  code: "narrow_value",
  path: "sets.eligible.where[1]",
  message: "eligible: body_part = brain kept 31 of 4,210 stacks; brain-neck holds 3,900 of the rest.",
  next: 'to keep them all, write ["=",{},["axis",{},"body_region"],"head"] at sets.eligible.where[1]',
};
/** What the diagnose door answers for a stored document, where a test says; otherwise a diagnosis with no step. */
const diagnoses = new Map<number, { status?: number; body: unknown }>();
/** What each drafted document's preview answers: a count of none, an empty list, or a count. */
const previews = new Map<number, unknown>();
const COUNT = { level: "count", columns: ["rows", "subjects"], rows: [[31, 20]] };
const ZERO = { level: "count", columns: ["rows", "subjects"], rows: [[0, 0]] };
const EMPTY = { level: "record", columns: ["subject.code", "first"], rows: [], truncated: false };

let reads = true;
const engine = await stubEngine((c) => {
  const p = c.path.split("?")[0];
  const body = (c.body ?? {}) as { text?: string; document_id?: number };
  const text = body.text ?? "";
  if (p === "/api/capabilities") return { body: { auth: "off", detail: "sensitive" } };
  if (p === "/api/ask/catalog") return { body: reads ? CATALOG : BEFORE };
  if (p === "/api/ask/draft") {
    const document = 100 + Number(/number (\d+)/u.exec(text)?.[1] ?? 0);
    const has = (word: string): boolean => text.includes(word);
    const repairs: unknown[] = [];
    if (has("wrapped")) repairs.push(WRAPPED);
    if (has("many-repairs"))
      for (let i = 0; i < 40; i++)
        repairs.push({ path: `sets.s${i}.has`, what: `wrapped a lone relation in a list at set ${i}` });
    if (has("flash")) repairs.push(WORD);
    if (has("lone-brain")) repairs.push(WIDER);
    if (has("long-sentence"))
      repairs.push({ ...WIDER, what: `${WIDER.what} ${"And more words. ".repeat(160)}` });
    // the draft's short time ran out before its stage counts; what the diagnose door then answers is said too
    if (has("then-whole"))
      diagnoses.set(document, {
        body: diagnosis({ warnings: [EMPTIED_BY], funnel: FUNNEL, zero_rows: NAMED }),
      });
    if (has("then-cut")) diagnoses.set(document, { body: cutAt(8000) });
    // the longer count is cut too, and the registry had named the step and the two conditions before its funnel
    if (has("then-named-cut"))
      diagnoses.set(document, { body: { ...cutAt(8000), warnings: [EMPTIED_BY], zero_rows: NAMED } });
    if (has("then-fails")) diagnoses.set(document, { status: 500, body: { error: "the registry failed" } });
    const d = has("cut-but-named")
      ? { ...cutAt(2000), warnings: [EMPTIED_BY], zero_rows: NAMED }
      : has("counts-cut")
        ? cutAt(2000)
        : has("two-never-meet")
          ? diagnosis({ warnings: [EMPTIED_BY], funnel: FUNNEL, zero_rows: has("unnamed") ? null : NAMED })
          : has("none-named")
            ? diagnosis({ funnel: FUNNEL, zero_rows: NAMED })
            : has("none-unnamed") || has("empty-list")
              ? diagnosis({ funnel: FUNNEL })
              : // the diagnosis carries the readings too, in the same words
                diagnosis({ repairs: repairs.filter((r) => (r as { read?: unknown }).read) });
    previews.set(
      document,
      has("empty-list") ? EMPTY : has("two-never-meet") || has("none-") || has("zero") ? ZERO : COUNT,
    );
    return { body: { document, hash: "h", diagnosis: d, repairs } };
  }
  if (p === "/api/ask/preview") return { body: previews.get(body.document_id ?? 0) ?? COUNT };
  if (p === "/api/ask/diagnose")
    return (
      diagnoses.get(body.document_id ?? 0) ?? {
        body: diagnosis({ funnel: FUNNEL, zero_rows: body.document_id === 190 ? NAMED : null }),
      }
    );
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

// ------------------------------------------------------------------ readings

const WORD_SAID =
  "The registry stores FLASH as technique = SPGRE: there is nothing to do, the stored document holds the stored word. Write SPGRE from now on.";
const WIDER_FIRST = `The registry read body_part = brain, written alone, as the wider body_region = head, and the stored document holds that. It is the reading of the person's word unless their words ask for the fine value alone (how far the scan reaches, "the brain alone", "ending above the neck"); the value's name in their words (brain scans, all brain) does not ask for it. Only then draft the whole document again, once, with ${EXACT} at sets.eligible.where[1]. Otherwise keep the document. Say in the answer in one clause which was counted: head, or brain alone.`;
const WIDER_AGAIN =
  "The registry read body_part = brain, written alone, as the wider body_region = head again, as was said before in this turn: draft no more for it. Keep the document, and say in the answer in one clause which was counted: head.";
const WIDER_HELD =
  "the registry read brain written alone as the wider body_region = head, and document 102 counted that: say in one short clause which was counted, with the word head";

describe("a value the registry stores under another word", () => {
  it("is said with the registry's sentence, asks nothing of the model, and leaves the repairs as they were", async () => {
    const t = turnOf("reads-word", "How many FLASH scans are there?");
    const out = await t.draft("name: flash wrapped number 1\n");
    expect(out.document).toBe(101);
    expect(out.readings).toEqual([{ path: WORD.path, what: WORD.what }]);
    expect(out.about_readings).toBe(WORD_SAID);
    // the structural repair stays where it was, and the reading is not said twice
    expect(out.repairs).toEqual([WRAPPED]);
    // nothing is held, nothing is drafted again for it
    expect(t.turn.widened).toEqual([]);
    expect(t.turn.flawed).toEqual([]);
    expect(t.turn.sentBack.size).toBe(0);
    expect(widerSaidComplaint(t.turn, "31 scans are spoiled gradient echoes (document 101).")).toBeNull();
  });
});

describe("a fine value written alone, read as its wider value", () => {
  it("is said with the clause that keeps it alone, and the answer is held to say which was counted", async () => {
    const t = turnOf("reads-wider", "How many 3D FLAIR scans are all brain?");
    const out = await t.draft("name: lone-brain number 2\n");
    expect(out.document).toBe(102);
    expect(out.readings).toEqual([{ path: WIDER.path, what: WIDER.what }]);
    expect(out.about_readings).toBe(WIDER_FIRST);
    expect(out.repairs).toEqual([]);
    // the document is right as it stands: it is no flawed one
    expect(t.turn.flawed).toEqual([]);
    expect(t.turn.widened).toEqual([
      { document: 102, axis: "body_part", wrote: "brain", as_axis: "body_region", as_value: "head" },
    ]);
    // an answer that does not say which was counted is sent back before the turn settles
    expect(widerSaidComplaint(t.turn, "31 scans are all brain (document 102).")).toBe(WIDER_HELD);
    expect(
      widerSaidComplaint(t.turn, "31 scans are of the head, brain or brain and neck (document 102)."),
    ).toBeNull();
    // the check before the turn settles carries it
    t.turn.texts.push("31 scans are all brain (document 102).");
    const c = { turn: t.turn, convo: t.convo, conversation: "reads-wider", validate: null };
    expect(await complaintsOf(c)).toContain(WIDER_HELD);
    t.turn.texts[0] = "31 scans of the head (document 102).";
    expect((await complaintsOf(c)).join(" ")).not.toMatch(/the registry read/u);
    // a turn that ended with a question is not held
    t.turn.asked = true;
    expect(widerSaidComplaint(t.turn, "Do you mean the brain alone? (document 102)")).toBeNull();
  });

  it("is offered one redraft a turn: the second time nothing more is drafted for it", async () => {
    const t = turnOf("reads-wider-2", "How many scans are all brain, and how many of them are 3D?");
    const said: unknown[] = [];
    for (const n of [3, 4, 5]) said.push((await t.draft(`name: lone-brain number ${n}\n`)).about_readings);
    expect(said).toEqual([WIDER_FIRST, WIDER_AGAIN, WIDER_AGAIN]);
    expect(t.turn.sentBack.has("reading:wider")).toBe(true);
    expect(t.turn.widened.map((w) => w.document)).toEqual([103, 104, 105]);
    // each question the answer keeps is held to say it
    expect(widerSaidComplaint(t.turn, "12 of them are 3D (document 105).")).toMatch(
      /document 105 counted that/u,
    );
    // drafted again with the clause that keeps the fine value alone: the registry reads it as written, and the
    // answer on that question is not held
    const alone = await t.draft("name: brain kept alone number 6\n");
    expect(alone.readings).toBeUndefined();
    expect(alone.about_readings).toBeUndefined();
    expect(widerSaidComplaint(t.turn, "9 scans end above the neck (document 106).")).toBeNull();
  });

  it("stands beside a stored word, each said once, and reads a value of two words in the answer", async () => {
    const t = turnOf("reads-both", "How many FLASH scans are all brain?");
    const out = await t.draft("name: flash lone-brain number 7\n");
    expect(out.readings).toEqual([
      { path: WORD.path, what: WORD.what },
      { path: WIDER.path, what: WIDER.what },
    ]);
    expect(out.about_readings).toBe(`${WORD_SAID} ${WIDER_FIRST}`);
    // a wider value of two words is found however the answer joins them
    const turn = newTurn("reads-two-words", "How many?");
    turn.drafted.push(7);
    turn.widened.push({
      document: 7,
      axis: "body_part",
      wrote: "a",
      as_axis: "body_region",
      as_value: "lower-limb",
    });
    expect(widerSaidComplaint(turn, "40 scans of the lower limbs (document 7).")).toBeNull();
    expect(widerSaidComplaint(turn, "40 scans of the limb (document 7).")).toMatch(
      /with the word lower-limb$/u,
    );
  });

  it("reaches the model whole where the repairs are cut short", async () => {
    const t = turnOf("reads-long", "How many scans are all brain?");
    const out = await t.draft("name: many-repairs long-sentence number 8\n");
    // forty structural repairs are cut to their first ones
    expect(JSON.stringify(out.repairs)).toMatch(/more items/u);
    const said = out.readings as { path: string; what: string }[];
    expect(said).toHaveLength(1);
    expect(said[0].what).toHaveLength(
      WIDER.what.length + 1 + "And more words. ".repeat(160).trimEnd().length,
    );
    expect(said[0].what.endsWith("And more words.")).toBe(true);
    expect(out.about_readings).toBe(WIDER_FIRST);
  });

  it("reads the readings of the answer's repairs and of the diagnosis's, each once, and nothing else as one", () => {
    expect(readingsOf([WRAPPED, WIDER], [WIDER, WORD])).toEqual([
      { path: WIDER.path, what: WIDER.what, ...WIDER.read },
      { path: WORD.path, what: WORD.what, ...WORD.read },
    ]);
    expect(readingsOf([WRAPPED], null, undefined, "x", [{ path: "p", what: "w", read: "wider" }])).toEqual(
      [],
    );
    // a reading without what it read is none
    expect(readingsOf([{ path: "p", what: "w", read: { kind: "wider", axis: "body_part" } }])).toEqual([]);
    // a kind this assistant does not know is said as the registry says it, and asks nothing
    const other = readingsOf([
      { path: "p", what: "w.", read: { kind: "later", axis: "base", wrote: "a", as_value: "b" } },
    ]);
    const turn = newTurn("reads-other", "How many?");
    expect(readingsNext(turn, 1, other)).toBe(
      "The other readings are as the registry says them: the stored document holds what was read.",
    );
    expect(turn.widened).toEqual([]);
    // a wider reading without its clause still says how the fine value is kept alone
    const bare = readingsOf([{ ...WIDER, read: { ...WIDER.read, exact: undefined } }]);
    expect(readingsNext(newTurn("reads-bare", "How many?"), 2, bare)).toContain(
      "with the same clause with `exact: true` in its options at sets.eligible.where[1].",
    );
  });

  it("is absent from a registry that sends none, whose answer reads as it did", async () => {
    const t = turnOf("reads-none", "How many scans are there?");
    const out = await t.draft("name: wrapped number 9\n");
    expect(out.document).toBe(109);
    expect(out.readings).toBeUndefined();
    expect(out.about_readings).toBeUndefined();
    expect(out.repairs).toEqual([WRAPPED]);
    expect(out.emptied).toBeUndefined();
    expect(Object.keys(out)).toEqual(["document", "diagnosis", "preview", "repairs"]);
    expect(t.turn.widened).toEqual([]);
    expect(widerSaidComplaint(t.turn, "31 scans (document 109).")).toBeNull();
  });
});

// ------------------------------------------------------------------ a set emptied by two conditions

const EMPTIED_FIRST =
  "Do not answer from this count: emptied_by means a set keeps no row because two of its conditions, one of them perhaps inherited from a set it draws from, hold together on no scan. Unless the person's words put the condition the warning names on this very item (one they say of all the items in general is not that), leave that clause out of this item's set: write the item as a set of its own that does not draw from the shared set, keeping the conditions that do apply to it, and draft the whole document again; the answer then says in one clause which condition was left off which item. Where the words do ask for both, none is the answer: keep the document, and say in the answer which two conditions never hold together.";
const EMPTIED_AGAIN =
  "The warning emptied_by is still there after another draft: draft no more for it. Answer that there is none, and say in one plain sentence which two conditions never hold together, as the warning names them.";
const EMPTIED_HELD =
  "document 120 was stored with the warning emptied_by: one of its sets keeps no row because two of its conditions never hold together. Unless the person's words put both on that item, leave out the clause the warning named (the item as a set of its own, with the conditions that do apply to it) and draft it again, then answer from the new count and say in one clause which condition was left off which item; where they do, say in the answer which two conditions never hold together";

describe("the warning of a set emptied by two conditions that never hold together", () => {
  it("reaches the model whole, sends it to draft again, and marks the document flawed", async () => {
    const t = turnOf("emptied-1", "How many sessions hold the three, original only, and also the fourth?");
    const out = await t.draft("name: two-never-meet number 20\n");
    expect(out.document).toBe(120);
    expect(out.warnings).toEqual([
      { code: "emptied_by", path: EMPTIED_BY.path, message: EMPTIED_BY.message, fix: EMPTIED_BY.next },
    ]);
    expect(out.about_warnings).toBe(EMPTIED_FIRST);
    expect(t.turn.flawed).toEqual([{ document: 120, code: "emptied_by" }]);
    // the step that kept none is named, and what to do is said once, by the warning
    expect(out.emptied).toEqual({
      set: "swi",
      step: "where provenance = reconstruction",
      reached_it: { rows: 3600, subjects: 290 },
      passed_it: 0,
      registry: NAMED,
      next: `The warning emptied_by names the two conditions that never hold together: do as about_warnings says. ${ZERO_GUARD}`,
    });
    // an answer that rests on it is sent back before the turn settles
    expect(flawedComplaint(t.turn, "No session holds all four (document 120).")).toBe(EMPTIED_HELD);
    // drafted again with the item as a set of its own: no warning, and the answer on the new question is not held
    const mended = await t.draft("name: a set of its own number 21\n");
    expect(mended.warnings).toBeUndefined();
    expect(flawedComplaint(t.turn, "31 sessions hold all four (document 121).")).toBeNull();
  });

  it("is sent back once a turn, however many drafts carry it: nothing loops", async () => {
    const t = turnOf("emptied-2", "How many reconstructions are original acquisitions?");
    const said: unknown[] = [];
    for (const n of [22, 23, 24])
      said.push((await t.draft(`name: two-never-meet number ${n}\n`)).about_warnings);
    expect(said).toEqual([EMPTIED_FIRST, EMPTIED_AGAIN, EMPTIED_AGAIN]);
    // the words ask for both and the warning came again: the check holds nothing, so the turn settles
    expect(flawedComplaint(t.turn, "None (document 124).")).toBeNull();
    // it is no warning that is only read
    expect(warningsNext(newTurn("emptied-3", "How many?"), 1, warningsOf({ warnings: [EMPTIED_BY] }))).toBe(
      EMPTIED_FIRST,
    );
  });

  it("stands beside the other warnings, each said once", () => {
    const t = newTurn("emptied-4", "How many?");
    const narrow = { code: "narrow_value", path: "sets.a.where[0]", message: "m", next: "n" };
    const reversed = { code: "reversed_dates", path: "sets.b.where[0]", message: "m", next: "n" };
    const said = warningsNext(t, 30, warningsOf({ warnings: [narrow, EMPTIED_BY, reversed] }));
    expect(said).toMatch(/^Do not answer from this count: reversed_dates means /u);
    expect(said).toContain(EMPTIED_FIRST);
    expect(said).toMatch(/narrow_value means /u);
    expect(said).not.toMatch(/Read the other warnings/u);
    expect(t.flawed.map((f) => f.code)).toEqual(["reversed_dates", "emptied_by", "narrow_value"]);
    t.drafted.push(30);
    expect(flawedComplaint(t, "None (document 30).")).toMatch(
      /warning reversed_dates, which means its count is not what was asked: .*; document 30 was stored with the warning emptied_by: .*; document 30 was stored with the warning narrow_value: /u,
    );
  });
});

// ------------------------------------------------------------------ an answer of none

const UNNAMED = `The answer is none, and the registry named no step that kept none. Read in the diagnosis which step went to 0. When the person's words ask for that condition as it is written, none is the answer: say what was counted, and no reason of your own. When they do not (a name or a value spelled otherwise, a condition the words put on another item), change that step and no other, and draft again. ${ZERO_GUARD}`;

describe("a count of 0 is none as an empty list is", () => {
  it("is told as never explained and never probed, with the step where the registry names it", async () => {
    expect(ZERO_GUARD).toBe(
      "Give the person no reason for the zero that the registry did not name, and do not probe with further documents that carry the same conditions.",
    );
    const t = turnOf("none-1", "How many sessions hold all four?");
    const named = (await t.draft("name: none-named number 40\n")).emptied as Record<string, unknown>;
    expect(named).toMatchObject({
      set: "swi",
      step: "where provenance = reconstruction",
      reached_it: { rows: 3600, subjects: 290 },
      passed_it: 0,
      registry: NAMED,
    });
    expect(String(named.next)).toMatch(/^The answer has no rows because of this one step\./u);
    expect(String(named.next).endsWith(ZERO_GUARD)).toBe(true);
  });

  it("is told so where the registry names no step: a count of 0, and an empty list", async () => {
    const t = turnOf("none-2", "How many sessions hold all four?");
    const count = await t.draft("name: none-unnamed number 41\n");
    expect(count.preview).toMatchObject({ registry_data: { level: "count", rows: [[0, 0]] } });
    expect(count.emptied).toEqual({ registry: "no step named", next: UNNAMED });
    const list = await t.draft("name: empty-list number 42\n");
    expect(list.preview).toMatchObject({ registry_data: { level: "record", rows: [] } });
    expect(list.emptied).toEqual({ registry: "no step named", next: UNNAMED });
    // the warning without the registry's step: the guard, and what to do said once
    const warned = await t.draft("name: two-never-meet unnamed number 43\n");
    expect(warned.emptied).toEqual({
      registry: "no step named",
      next: `The warning emptied_by names the two conditions that never hold together: do as about_warnings says. ${ZERO_GUARD}`,
    });
    // a stored question tried again says the same, named or not
    const tried = await t.run("query_run_readonly", { what: "document", document: 141 });
    expect(tried.emptied).toEqual({ registry: "no step named", next: UNNAMED });
    previews.set(190, ZERO);
    const again = await t.run("query_run_readonly", { what: "document", document: 190 });
    expect(again.emptied).toMatchObject({ set: "swi", registry: NAMED });
    // and an answer with rows says nothing
    expect((await t.draft("name: plain number 44\n")).emptied).toBeUndefined();
    previews.set(191, COUNT);
    expect((await t.run("query_run_readonly", { what: "document", document: 191 })).emptied).toBeUndefined();
  });

  it("reads none from a preview: a count's one row of zeros, a list with no row, never a list held back", () => {
    expect(answersNone(ZERO)).toBe(true);
    expect(answersNone(EMPTY)).toBe(true);
    expect(answersNone(COUNT)).toBe(false);
    // rows of none over some subjects is still none; a count with no column named rows is read by every number
    expect(answersNone({ level: "count", columns: ["rows", "subjects"], rows: [[0, 3]] })).toBe(true);
    expect(answersNone({ level: "count", columns: ["n"], rows: [[0]] })).toBe(true);
    expect(answersNone({ level: "count", columns: ["n", "m"], rows: [[0, 2]] })).toBe(false);
    // a count held back is not known, and is no zero
    expect(answersNone({ level: "count", columns: ["rows", "subjects"], rows: [[null, null]] })).toBe(false);
    // a row of zeros in a list is a row
    expect(answersNone({ level: "aggregate", columns: ["n_scans"], rows: [[0]] })).toBe(false);
    // a list held back whole is not empty
    expect(
      answersNone({
        level: "record",
        columns: ["subject.code"],
        rows: [],
        held_back: [{ column: "subject.code", why: "a list of fewer than 5 subjects" }],
      }),
    ).toBe(false);
    expect(answersNone(null)).toBe(false);
    expect(answersNone({ level: "count" })).toBe(false);
    // without a preview of none and without the registry's step there is nothing to say
    expect(emptiedOf({ zero_rows: null, funnel: FUNNEL })).toBeNull();
    expect(emptiedOf(null, true)).toEqual({ registry: "no step named", next: UNNAMED });
  });
});

// ------------------------------------------------------------------ a zero whose counts were cut

/** How many times the diagnose door was asked for one document. */
const diagnosedTimes = (document: number): number =>
  engine.seen.filter(
    (c) =>
      c.path.split("?")[0] === "/api/ask/diagnose" &&
      (c.body as { document_id?: number } | null)?.document_id === document,
  ).length;
const POINTER = `The warning emptied_by names the two conditions that never hold together: do as about_warnings says. ${ZERO_GUARD}`;

describe("a count of 0 whose stage counts the draft cut", () => {
  it("is diagnosed once more with the door's whole time, and that diagnosis stands for the draft's", async () => {
    const t = turnOf("cut-1", "How many sessions hold the three, original only, and also the fourth?");
    const steps: string[] = [];
    const out = (
      await TOOLS.query_draft.run({ text: "name: zero counts-cut then-whole number 50\n" }, {
        conversation: "cut-1",
        subject: "anna@lab",
        toolCallId: "call-cut-1",
        turn: t.turn,
        convo: t.convo,
        mounted: { tools: [], skills: [], detail: "sensitive" },
        write: { progress: (x: string) => steps.push(x) },
      } as never)
    ).output as Output;
    expect(out.document).toBe(150);
    expect(out.preview).toMatchObject({ registry_data: { level: "count", rows: [[0, 0]] } });
    // one more call, said to the person while it runs
    expect(diagnosedTimes(150)).toBe(1);
    expect(steps).toEqual(["Counting the answer", "Finding where the answer went to none"]);
    // the warning reaches the model as it does from a draft counted whole, and sends it to draft again
    expect(out.warnings).toEqual([
      { code: "emptied_by", path: EMPTIED_BY.path, message: EMPTIED_BY.message, fix: EMPTIED_BY.next },
    ]);
    expect(out.about_warnings).toBe(EMPTIED_FIRST);
    expect(t.turn.flawed).toEqual([{ document: 150, code: "emptied_by" }]);
    expect(flawedComplaint(t.turn, "No session holds all four (document 150).")).toMatch(
      /^document 150 was stored with the warning emptied_by: /u,
    );
    // the step that kept none, with what to do said once, by the warning
    expect(out.emptied).toEqual({
      set: "swi",
      step: "where provenance = reconstruction",
      reached_it: { rows: 3600, subjects: 290 },
      passed_it: 0,
      registry: NAMED,
      next: POINTER,
    });
    // the counts came: the diagnosis read is the whole one, with no note that they were cut
    expect(out.stage_counts).toBeUndefined();
    expect(JSON.stringify(out.diagnosis)).not.toMatch(/unavailable|timeout/u);
    expect(out.diagnosis).toMatchObject({ zero_rows: NAMED, funnel: FUNNEL });
    expect(t.turn.uncounted).toEqual([]);
    expect(Object.keys(out)).toEqual([
      "document",
      "diagnosis",
      "warnings",
      "about_warnings",
      "emptied",
      "preview",
      "repairs",
    ]);
  });

  it("is as it was where the second count is cut too, or the door does not answer: one call, no step, the guard", async () => {
    const t = turnOf("cut-2", "How many sessions hold all four?");
    const cut = await t.draft("name: zero counts-cut then-cut number 51\n");
    expect(diagnosedTimes(151)).toBe(1);
    expect(cut.warnings).toBeUndefined();
    expect(cut.about_warnings).toBeUndefined();
    expect(cut.emptied).toEqual({ registry: "no step named", next: UNNAMED });
    // the note says the counts did not come, with the longer time they were given
    expect(cut.stage_counts).toBe(cutNote({ parts: PARTS, budget_ms: 8000 }, true));
    expect(String(cut.stage_counts)).toMatch(/^The stage counts are not all there: /u);
    expect(cut.diagnosis).toMatchObject({ unavailable: { code: "timeout", budget_ms: 2000 } });
    expect(t.turn.uncounted).toEqual([151]);
    expect(t.turn.flawed).toEqual([]);
    const failed = await t.draft("name: zero counts-cut then-fails number 52\n");
    expect(diagnosedTimes(152)).toBe(1);
    expect(failed.warnings).toBeUndefined();
    expect(failed.emptied).toEqual({ registry: "no step named", next: UNNAMED });
    expect(failed.stage_counts).toBe(cutNote({ parts: PARTS, budget_ms: 2000 }, true));
    expect(t.turn.uncounted).toEqual([151, 152]);
  });

  it("takes a second count that was cut too where it still names the step and the two conditions", async () => {
    const t = turnOf("cut-4", "How many sessions hold the three, original only, and also the fourth?");
    const out = await t.draft("name: zero counts-cut then-named-cut number 55\n");
    expect(diagnosedTimes(155)).toBe(1);
    expect(out.warnings).toEqual([
      { code: "emptied_by", path: EMPTIED_BY.path, message: EMPTIED_BY.message, fix: EMPTIED_BY.next },
    ]);
    expect(out.about_warnings).toBe(EMPTIED_FIRST);
    expect(out.emptied).toEqual({ registry: NAMED, next: POINTER });
    expect(t.turn.flawed).toEqual([{ document: 155, code: "emptied_by" }]);
    // the funnel did not come, and that is still said, with the longer time it was given
    expect(out.stage_counts).toBe(cutNote({ parts: PARTS, budget_ms: 8000 }, true));
    expect(out.diagnosis).toMatchObject({ unavailable: { code: "timeout", budget_ms: 8000 } });
  });

  it("asks no second count where the draft's own cut diagnosis already names the step", async () => {
    const t = turnOf("cut-5", "How many sessions hold the three, original only, and also the fourth?");
    const out = await t.draft("name: zero cut-but-named number 56\n");
    expect(diagnosedTimes(156)).toBe(0);
    expect(out.about_warnings).toBe(EMPTIED_FIRST);
    expect(out.emptied).toEqual({ registry: NAMED, next: POINTER });
    expect(out.stage_counts).toBe(cutNote({ parts: PARTS, budget_ms: 2000 }, true));
    expect(t.turn.flawed).toEqual([{ document: 156, code: "emptied_by" }]);
  });

  it("is paid by a zero alone: no second call for an answer with rows, or for a zero counted whole", async () => {
    const t = turnOf("cut-3", "How many sessions hold all four?");
    // rows came and the stage counts did not: as before, the note and no second call
    const rows = await t.draft("name: counts-cut then-whole number 53\n");
    expect(rows.preview).toMatchObject({ registry_data: { rows: [[31, 20]] } });
    expect(diagnosedTimes(153)).toBe(0);
    expect(rows.stage_counts).toBe(cutNote({ parts: PARTS, budget_ms: 2000 }, true));
    expect(rows.emptied).toBeUndefined();
    expect(rows.warnings).toBeUndefined();
    // a zero whose draft was counted whole already names its step
    const whole = await t.draft("name: none-named number 54\n");
    expect(diagnosedTimes(154)).toBe(0);
    expect(whole.emptied).toMatchObject({ set: "swi", registry: NAMED });
    expect(whole.stage_counts).toBeUndefined();
  });
});

// ------------------------------------------------------------------ a stored question tried again

const NARROW_FIRST =
  "Do not answer from this count yet, and give the person no reason for a small number: narrow_value means a filter names one fine value and kept a small share of the rows, while the values beside it under the same wider value hold most of the rest, so the filter is most likely narrower than the person's word. Unless the person's words ask for that one value alone (the fine part, or how far the scan reaches), write the clause the warning's fix gives, exactly as it is written and at the path it names, and draft the whole document again. Where they do ask for it alone, keep the document and say in the answer which value was counted.";

describe("a stored question tried again relays the registry's warnings as a draft does", () => {
  it("says a set emptied by two conditions, whole, with what to do and the flawed mark", async () => {
    diagnoses.set(160, { body: diagnosis({ warnings: [EMPTIED_BY], funnel: FUNNEL, zero_rows: NAMED }) });
    previews.set(160, ZERO);
    const t = turnOf("run-1", "What does question 160 answer?");
    t.turn.drafted.push(160);
    const out = await t.run("query_run_readonly", { what: "document", document: 160 });
    expect(out.warnings).toEqual([
      { code: "emptied_by", path: EMPTIED_BY.path, message: EMPTIED_BY.message, fix: EMPTIED_BY.next },
    ]);
    expect(out.about_warnings).toBe(EMPTIED_FIRST);
    expect(t.turn.flawed).toEqual([{ document: 160, code: "emptied_by" }]);
    expect(out.emptied).toMatchObject({ set: "swi", registry: NAMED, next: POINTER });
    expect(flawedComplaint(t.turn, "None (document 160).")).toMatch(/warning emptied_by: /u);
    expect(Object.keys(out)).toEqual([
      "document",
      "diagnosis",
      "warnings",
      "about_warnings",
      "emptied",
      "preview",
    ]);
  });

  it("says a filter narrower than the words, and holds the same once-a-turn bound as a draft", async () => {
    diagnoses.set(161, { body: diagnosis({ warnings: [NARROW] }) });
    previews.set(161, COUNT);
    const t = turnOf("run-2", "How many scans are all brain?");
    t.turn.drafted.push(161);
    const out = await t.run("query_run_readonly", { what: "document", document: 161 });
    expect(out.warnings).toEqual([
      { code: "narrow_value", path: NARROW.path, message: NARROW.message, fix: NARROW.next },
    ]);
    expect(out.about_warnings).toBe(NARROW_FIRST);
    expect(out.emptied).toBeUndefined();
    expect(t.turn.flawed).toEqual([{ document: 161, code: "narrow_value" }]);
    // another document with the same warning in the same turn: the second time, as after another draft
    diagnoses.set(163, { body: diagnosis({ warnings: [NARROW] }) });
    const other = await t.run("query_run_readonly", { what: "document", document: 163 });
    expect(String(other.about_warnings)).toMatch(
      /^The warning narrow_value is still there after another draft: draft no more for it\./u,
    );
  });

  it("does not say a second time what the draft of the same document was told, nor release its hold", async () => {
    const t = turnOf("run-3", "How many sessions hold the three, original only, and also the fourth?");
    const drafted = await t.draft("name: two-never-meet number 62\n");
    expect(drafted.about_warnings).toBe(EMPTIED_FIRST);
    diagnoses.set(162, { body: diagnosis({ warnings: [EMPTIED_BY], funnel: FUNNEL, zero_rows: NAMED }) });
    const tried = await t.run("query_run_readonly", { what: "document", document: 162 });
    expect(tried.warnings).toEqual(drafted.warnings);
    expect(tried.about_warnings).toBe(
      "What was said of emptied_by when this document was drafted in this turn stands: running it again changes nothing of it.",
    );
    // one mark, so an answer that rests on the document is still held
    expect(t.turn.flawed).toEqual([{ document: 162, code: "emptied_by" }]);
    expect(flawedComplaint(t.turn, "None (document 162).")).toMatch(/warning emptied_by: /u);
  });

  it("says nothing of warnings where the diagnosis carries none", async () => {
    previews.set(191, COUNT);
    const t = turnOf("run-4", "What does question 191 answer?");
    const out = await t.run("query_run_readonly", { what: "document", document: 191 });
    expect(Object.keys(out)).toEqual(["document", "diagnosis", "preview"]);
    expect(t.turn.flawed).toEqual([]);
    expect(t.turn.sentBack.size).toBe(0);
  });
});

// ------------------------------------------------------------------ the catalog

describe("a fine value the registry reads as its wider one when written alone", () => {
  const BRAIN =
    'the brain, the stack ending at or above C2. With brain-neck it is the fine split of the head (body_region head) by how far down the stack reaches; "a brain scan" in ordinary words is body_region head, not this value alone';
  const part = (c: Catalog) => c.axes?.find((a) => a.name === "body_part");

  it("says so on its line of the summary, in a few words, and the summary grows by little", () => {
    const lines = renderCatalog(CATALOG).split("\n");
    expect(lines).toContain(
      `  - brain (within body_region head; alone read as body_region = head): ${BRAIN}`,
    );
    // no other line changes
    const before = renderCatalog(BEFORE).split("\n");
    expect(lines.filter((l) => !before.includes(l))).toHaveLength(1);
    expect(lines).toHaveLength(before.length);
    // on the fixture: 34 characters, in the summary and in the facts that carry it
    expect(renderCatalog(CATALOG).length - renderCatalog(BEFORE).length).toBe(34);
    expect(factsSummary(renderCatalog(CATALOG)).length - factsSummary(renderCatalog(BEFORE)).length).toBe(34);
    // a value with no description gets a line for it
    expect(
      renderAxis({
        name: "body_part",
        values: [{ id: "knee", read_as: { axis: "body_region", value: "leg" } }],
      }),
    ).toEqual(["- body_part: knee", "  - knee (alone read as body_region = leg)"]);
    // how the value is kept alone is nowhere in what is read before a draft
    expect(renderCatalog(CATALOG)).not.toMatch(/exact/u);
    // a reading that names no value is none
    expect(
      renderAxis({ name: "body_part", values: [{ id: "knee", read_as: { axis: "body_region" } as never }] }),
    ).toEqual(["- body_part: knee"]);
  });

  it("says so in the search, with the clause that keeps the value alone", async () => {
    const axis = part(CATALOG);
    const brain = axis?.values.find((v) => v.id === "brain");
    if (!axis || !brain) throw new Error("no brain in the fixture");
    const line = `scan sorting body_part = brain (a fine value within body_region = head, the wider choice, which covers brain, brain-neck; written alone it is read as body_region = head): ${BRAIN}`;
    expect(sortingLine(axis, brain, CATALOG.axes)).toBe(line);
    expect(searchCatalog(CATALOG, "brain")).toContain(line);
    expect(axisAbout(axis, CATALOG.axes ?? [])).toContain(line);
    // the value beside it is not read wider, and says nothing of it
    expect(searchCatalog(CATALOG, "brain").filter((l) => l.includes("written alone"))).toHaveLength(1);
    // a value told of by its reading alone is told of in a lookup of its axis
    const knee = {
      name: "body_part",
      values: [{ id: "knee", read_as: { axis: "body_region", value: "leg" } }],
    };
    expect(axisAbout(knee, [knee])).toEqual([
      "scan sorting body_part = knee (written alone it is read as body_region = leg)",
    ]);
    // through the tool, on the registry's catalog
    const t = turnOf("reads-search", "what is a brain scan?");
    const found = (await t.run("registry_search", { words: "brain" })) as { registry_data: string[] };
    expect(found.registry_data).toContain(line);
    // the search never says how a value is kept alone
    expect(JSON.stringify(found.registry_data)).not.toMatch(/exact: true/u);
    expect(searchCatalog(CATALOG, "brain head body_part").join("\n")).not.toMatch(/exact: true/u);
  });

  it("reads as before on a catalog that says none", () => {
    const axis = part(BEFORE);
    const brain = axis?.values.find((v) => v.id === "brain");
    if (!axis || !brain) throw new Error("no brain in the fixture");
    expect(renderCatalog(BEFORE)).toContain(`  - brain (within body_region head): ${BRAIN}`);
    expect(sortingLine(axis, brain, BEFORE.axes)).toBe(
      `scan sorting body_part = brain (a fine value within body_region = head, the wider choice, which covers brain, brain-neck): ${BRAIN}`,
    );
    expect(renderCatalog(BEFORE)).not.toMatch(/exact: true/u);
  });

  it("reads as before through the tool, on a registry whose catalog says none", async () => {
    reads = false;
    forgetPrelude();
    const t = turnOf("reads-search-before", "what is a brain scan?");
    const found = (await t.run("registry_search", { words: "brain" })) as { registry_data: string[] };
    expect(found.registry_data.some((l) => l.startsWith("scan sorting body_part = brain ("))).toBe(true);
    expect(found.registry_data.some((l) => /written alone|exact: true/u.test(l))).toBe(false);
    reads = true;
    forgetPrelude();
  });
});

// ------------------------------------------------------------------ a value kept alone before it was read

/** A draft that keeps the fine value alone, as a chat wrote it in its first draft. */
const kept = (name: string, axis = "body_part", value = "brain"): string => `ast_version: 1
name: ${name}
scheme: default
sets:
  scans: {grain: stack, where: [["=", {exact: true}, ["axis", {}, "${axis}"], "${value}"]]}
out: {set: scans, level: count}
`;
/** How many drafts whose text holds a word reached the registry. */
const draftsSent = (word: string): number =>
  engine.seen.filter(
    (c) =>
      c.path.split("?")[0] === "/api/ask/draft" &&
      String((c.body as { text?: string } | null)?.text ?? "").includes(word),
  ).length;
const KEPT_WHY =
  "the draft was not sent to the registry: the draft keeps body_part = brain alone with `exact: true` before the registry read that value in this turn: the option is never written first";
const KEPT_NEXT =
  'Write the value plainly, `["=", {}, ["axis", {}, "body_part"], "brain"]`, with empty options. The registry reads it and says what it read (`readings`). `exact: true` is for the draft after that, and only when the person\'s words ask for the fine value alone. Change only that and draft the whole document again.';

describe("a value kept alone with exact: true before the registry read it", () => {
  it("goes back before it is sent, every time, and costs no call of the registry", async () => {
    const t = turnOf("kept-1", "How many scans are all brain?");
    const first = await t.draft(kept("kept-first number 70"));
    expect(first).toEqual({ refused: true, why: KEPT_WHY, next: KEPT_NEXT, stored: false });
    // there is no way to write it first: the same draft goes back again, and again
    expect(await t.draft(kept("kept-first number 70"))).toEqual(first);
    expect(await t.draft(kept("kept-first number 70"))).toEqual(first);
    expect(draftsSent("kept-first")).toBe(0);
    expect(t.turn.drafted).toEqual([]);
  });

  it("passes after the registry read that axis wider in the turn, and only that axis", async () => {
    const t = turnOf("kept-2", "How many scans show the brain alone, ending above the neck?");
    // written plainly, the registry reads it and says what it read, with the clause that keeps it alone
    const plain = await t.draft("name: lone-brain number 71\n");
    expect(plain.about_readings).toBe(WIDER_FIRST);
    expect(t.turn.widened.map((w) => w.axis)).toEqual(["body_part"]);
    // the draft after that may keep it alone
    const alone = await t.draft(kept("kept-after number 72"));
    expect(alone.document).toBe(172);
    expect(alone.refused).toBeUndefined();
    expect(draftsSent("kept-after")).toBe(1);
    // a value of another axis was not read: it still goes back
    const other = await t.draft(kept("kept-other number 73", "technique", "TSE"));
    expect(other.refused).toBe(true);
    expect(String(other.why)).toContain("keeps technique = TSE alone with `exact: true`");
    expect(String(other.next)).toContain('`["=", {}, ["axis", {}, "technique"], "TSE"]`');
    expect(draftsSent("kept-other")).toBe(0);
  });

  it("is the same two steps in a later turn of the conversation", async () => {
    const before = turnOf("kept-3", "How many scans are all brain?");
    expect((await before.draft("name: lone-brain number 74\n")).about_readings).toBe(WIDER_FIRST);
    // the person answers that they mean the brain alone: a new turn, and the reading is not carried into it
    const later = turnOf("kept-3", "Yes, the brain alone.");
    expect(later.turn.widened).toEqual([]);
    const first = await later.draft(kept("kept-later number 75"));
    expect(first).toEqual({ refused: true, why: KEPT_WHY, next: KEPT_NEXT, stored: false });
    expect(draftsSent("kept-later")).toBe(0);
    expect((await later.draft("name: lone-brain number 76\n")).about_readings).toBe(WIDER_FIRST);
    expect((await later.draft(kept("kept-later number 77"))).document).toBe(177);
    expect(draftsSent("kept-later")).toBe(1);
  });

  it("reads the option where a draft writes it, and nowhere else", () => {
    const doc = (where: string) =>
      readDraft(`sets:\n  scans: {grain: stack, where: [${where}]}\nout: {set: scans, level: count}\n`) ?? {};
    expect(keptAlone(doc('["=", {exact: true}, ["axis", {}, "body_part"], "brain"]'))).toEqual([
      { axis: "body_part", values: ["brain"], op: "=" },
    ]);
    // inside another clause, and two of them
    expect(
      keptAlone(
        doc(
          '["or", {}, ["=", {exact: true}, ["axis", {}, "body_part"], "brain"], ["has", {exact: true}, ["axis", {}, "modifier"], "FLAIR"]]',
        ),
      ).map((k) => `${k.op} ${k.axis} ${k.values.join()}`),
    ).toEqual(["= body_part brain", "has modifier FLAIR"]);
    // written plainly, with the option off, or on a field: nothing
    expect(keptAlone(doc('["=", {}, ["axis", {}, "body_part"], "brain"]'))).toEqual([]);
    expect(keptAlone(doc('["=", {exact: false}, ["axis", {}, "body_part"], "brain"]'))).toEqual([]);
    expect(keptAlone(doc('["=", {exact: true}, ["field", {}, "dataset"], "study-a"]'))).toEqual([]);
    const turn = { message: "How many?", readings: [], sentBack: new Set<string>() };
    expect(draftFaults(kept("x"), turn).map((f) => f.key)).toEqual(["exact-first:body_part"]);
    expect(draftFaults(kept("x"), { ...turn, widened: [] })).toHaveLength(1);
    expect(
      draftFaults(kept("x"), {
        ...turn,
        widened: [
          { document: 1, axis: "body_part", wrote: "brain", as_axis: "body_region", as_value: "head" },
        ],
      }),
    ).toEqual([]);
    // sent back every time, whatever the turn was sent back for before
    expect(sendDraftBack(kept("x"), turn)).not.toBeNull();
    expect(sendDraftBack(kept("x"), turn)).not.toBeNull();
  });
});

// ------------------------------------------------------------------ the skill

describe("the find skill, on what the registry reads", () => {
  const find = loadSkills(["./stations"], ["find-data"]).get("find-data");
  if (!find) throw new Error("no find-data");
  const paragraph = (start: string): string => find.body.split("\n\n").find((x) => x.startsWith(start)) ?? "";
  const bullet = (start: string): string => find.body.split("\n").find((x) => x.startsWith(start)) ?? "";

  it("says a word that is a value's name is not that value, and how the fine value alone is written", () => {
    const region = paragraph("**An anatomy word**");
    expect(region).toMatch(
      /A word that is also a value's name is not that value: the value's meaning in the facts decides, never the name\./u,
    );
    expect(region).toMatch(
      /Only when the words ask for that reach itself \(\*\*the brain alone\*\*\) write the fine value, plainly: the registry then says what it read and how to keep the fine value alone \(`readings`\), which is for the draft after that\./u,
    );
    // the option is told by a reading alone: nowhere in the skill
    expect(find.body).not.toMatch(/exact: true/u);
    expect(region.split(/\s+/u).length).toBeLessThan(150);
    expect(region).not.toMatch(/\d{2,}/u);
  });

  it("keeps a condition said of all items on an item added later, and leaves it off only on the registry's warning", () => {
    const only = bullet("- **Only what the words ask**");
    expect(only).toMatch(
      /A condition the words say of all of them \(all at 3 T, all brain, originals only\) is written on every item, also on one the words add afterwards \(the same count where it also holds \.\.\.\); one said of some items stays on those\./u,
    );
    expect(only).toMatch(
      /A condition is left off an item only when the registry warns that it never holds there \(`emptied_by`\), never for what you believe of a kind of scan, and the answer then says which condition was left off which item\./u,
    );
    // one rule, said once: the sentences it replaces are gone
    expect(only).not.toMatch(/only the conditions said of it or of everything|a set every item draws from/u);
    expect(only.split(/\s+/u).length).toBeLessThan(150);
  });

  it("doubts a zero like a small count, and never explains it", () => {
    const doubt = bullet("- A count **far smaller**");
    expect(doubt).toMatch(/A zero is doubted the same way, never explained/u);
    expect(doubt).toMatch(/the warning `emptied_by` names two conditions that never hold together/u);
    expect(doubt.split(/\s+/u).length).toBeLessThan(130);
  });
});
