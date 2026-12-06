// SPDX-License-Identifier: AGPL-3.0-only
// People counted once (the membership round, 2026-12-06), with made-up names
// and numbers. Asked how many sites a cohort has and how many subjects each,
// a chat grouped the cohort's scans by dataset: the default kinds of scan
// dropped the members with only reformats, one site had no row, and two
// datasets that hold copies of the same people's files were listed as sites.
// Asked why, its draft about those two was sent back as a cohort's, and it
// ended with no corrected table. Held here:
// - the summary says, a line a cohort, its members, how they joined, their
//   tiers and who it shares, and the registry's people in all, only where the
//   catalog gives them; the cohort lines are told apart from the rest;
// - a grouped answer about people says the people once each, and an answer
//   from groups that overlap states that total and says so, or goes back;
// - a draft about a name the turn before showed as a dataset keeps the
//   dataset reading; without that table the name is the cohort;
// - people dropped by the default kinds of scan send the draft back once;
// - words that name a cohort whose line answers them are told so.
// The find-data skill and its worked examples: test/members-skill.test.ts.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "members-"));
process.env.ASSISTANT_LEDGER = join(dir, "seam.sqlite");

const { stubEngine } = await import("./child/stub-engine.ts");
const { probeEngineAuth, registerStation } = await import("../src/seam/for.ts");
const { loadManifests } = await import("../src/stations/manifest.ts");
const { carryNumbers, conversationOf, newTurn } = await import("../src/one/state.ts");
const { TOOLS, searchCatalog } = await import("../src/one/tools.ts");
const { complaintsOf, flawedComplaint } = await import("../src/one/checks.ts");
const { cohortsApart, factsOf, factsSummary, TOLD_NOTHING } = await import("../src/one/facts.ts");
const { namesOnly, shownNote } = await import("../src/one/datasets.ts");
const { readNames } = await import("../src/one/readings.ts");
const { citesCohort, cohortHint, cohortsAnswered, datasetRows, overlapComplaint, peopleOf, withMembership } =
  await import("../src/one/members.ts");
const { cohortLine, COHORTS_HEAD, membershipText, peopleLine, renderCatalog } = await import(
  "../src/stations/prelude.ts"
);
type DatasetFact = import("../src/one/datasets.ts").DatasetFact;
type Catalog = import("../src/stations/prelude.ts").Catalog;

// ------------------------------------------------------------------ the registry, made up

/** study-a joined through two sites and by hand; study-b and study-c are cohorts and datasets of their own. */
const COHORTS: NonNullable<Catalog["cohorts"]> = [
  {
    name: "study-a",
    members: 240,
    joined: [
      { through: "site-2", members: 133 },
      { through: "site-1", members: 95 },
      { through: "by_hand", members: 12, reason: "list of 2026-11-05" },
    ],
    tiers: { ids_only: 2, other_data: 31, usable_images: 207 },
    shared: [{ cohort: "study-b", members: 40 }],
  },
  {
    name: "study-b",
    members: 40,
    joined: [{ through: "study-b", members: 40 }],
    tiers: { ids_only: 0, other_data: 4, usable_images: 36 },
    shared: [{ cohort: "study-a", members: 40 }],
  },
];
const PEOPLE = { distinct: 500, tiers: { ids_only: 10, other_data: 90, usable_images: 400 } };
const OLD_COHORTS = COHORTS.map(({ name, members }) => ({ name, members }));

describe("the summary of who belongs", () => {
  it("says each cohort's members, how they joined, their tiers and who it shares, and the people in all", () => {
    const text = renderCatalog({ cohorts: COHORTS, subjects: PEOPLE });
    const lines = text.split("\n");
    expect(lines).toContain(COHORTS_HEAD);
    expect(lines).toContain(
      "Cohort study-a: 240 members; joined through site-2 133, site-1 95, by hand 12 (list of 2026-11-05); 207 with usable images, 31 with other data only, 2 with IDs only; members also in study-b 40",
    );
    expect(lines).toContain(
      "Cohort study-b: 40 members; joined through study-b 40; 36 with usable images, 4 with other data only, 0 with IDs only; members also in study-a 40",
    );
    expect(lines).toContain(
      "Subjects in the registry in all, each counted once whatever cohorts they are in: 500; 400 with usable images, 90 with other data only, 10 with IDs only",
    );
    // the list by name says nothing the lines do not
    expect(text).not.toContain("Cohorts (by name)");
  });

  it("reads as before from an engine without the new fields: no line, no crash", () => {
    const text = renderCatalog({ cohorts: OLD_COHORTS });
    expect(text).toContain("Cohorts (by name): study-a (240 members), study-b (40 members)");
    expect(text).not.toMatch(/^Cohort /mu);
    expect(text).not.toContain(COHORTS_HEAD);
    expect(text).not.toContain("Subjects in the registry");
    // fields that are not what the contract says are left out, never a crash
    const odd = [
      {
        name: "study-a",
        members: 3,
        joined: "site-1",
        tiers: null,
        shared: [{}, { cohort: "study-b" }, "x"],
      },
      { name: "study-b", joined: [{ through: "site-1" }, null, { members: 2 }], tiers: { other_data: "4" } },
    ] as unknown as Catalog["cohorts"];
    expect(() => renderCatalog({ cohorts: odd, subjects: { tiers: {} } })).not.toThrow();
    expect(renderCatalog({ cohorts: odd })).toContain(
      "Cohorts (by name): study-a (3 members), study-b (? members)",
    );
    expect(peopleLine(undefined)).toBeNull();
    expect(peopleLine({ distinct: 7 })).toBe(
      "Subjects in the registry in all, each counted once whatever cohorts they are in: 7",
    );
    // a bring-in whose dataset is gone still counts, and the reasons of the hands stay inside their brackets
    expect(
      membershipText({
        name: "study-d",
        joined: [
          { through: "site-3", members: 5 },
          { through: null, members: 2 },
          { through: "by_hand", members: 1, reason: "a list; a promotion" },
        ],
      }),
    ).toBe("joined through site-3 5, a dataset now gone 2, by hand 1 (a list, a promotion)");
    // the ID types an answer may name, in place of the namespaces they hold
    const ids = renderCatalog({ namespaces: ["hospital"], id_types: ["hospital", "study-id"] });
    expect(ids).toContain(
      "ID types a subject may hold (the values of the field id_types): hospital, study-id",
    );
    expect(ids).not.toContain("Identifier namespaces");
    expect(renderCatalog({ namespaces: ["hospital"] })).toContain("Identifier namespaces: hospital");
    // a cohort with only some of the fields says what it has
    expect(cohortLine({ name: "study-c", members: 9, tiers: { usable_images: 9 } })).toBe(
      "Cohort study-c: 9 members; 9 with usable images",
    );
    expect(membershipText({ name: "study-c", members: 9 })).toBeNull();
  });

  it("tells the cohort lines apart from the rest, and only those again when a count moves", () => {
    const summaryOf = (people: number) =>
      factsSummary(
        [
          "## The registry (pack mri 1.5.3, epoch 7)",
          "Grains and how a set draws from another (`of`):",
          "- cohort -> subject (many to many)",
          renderCatalog({ cohorts: COHORTS, subjects: { ...PEOPLE, distinct: people } }),
        ].join("\n"),
      );
    const { rest, cohorts } = cohortsApart(summaryOf(500));
    expect(cohorts.split("\n")).toHaveLength(4);
    expect(cohorts).toContain("Cohort study-a: 240 members");
    expect(cohorts).toContain("Subjects in the registry in all");
    // a grain's line names a cohort and is no cohort line
    expect(rest).toContain("- cohort → subject (many to many)");
    expect(rest).not.toMatch(/Cohort study-a|Subjects in the registry|one line each/u);
    const turn = (told: typeof TOLD_NOTHING, summary: string) =>
      factsOf({ told, summary, grants: "You may read.", hint: "hint", document: null });
    const one = turn(TOLD_NOTHING, summaryOf(500));
    const grew = turn(one.told, summaryOf(501));
    expect(grew.text).not.toContain("What the registry holds");
    expect(grew.text).toContain("The registry's cohorts now");
    expect(grew.text).toContain("in all, each counted once whatever cohorts they are in: 501");
    expect(grew.text).toContain(COHORTS_HEAD);
  });

  it("reaches the search and the cohorts' description, and a dataset listed as a record keeps its name", () => {
    expect(searchCatalog({ cohorts: COHORTS } as never, "study-a")).toContain(
      "cohort study-a (240 members); joined through site-2 133, site-1 95, by hand 12 (list of 2026-11-05); 207 with usable images, 31 with other data only, 2 with IDs only; members also in study-b 40",
    );
    expect(searchCatalog({ cohorts: OLD_COHORTS } as never, "study-a")).toEqual([
      "cohort study-a (240 members)",
    ]);
    expect(searchCatalog({ datasets: [{ name: "site-1", subjects: 95 }] } as never, "site-1")).toEqual([
      "dataset site-1",
    ]);
    expect(namesOnly([{ name: "site-1", subjects: 95 }, "site-2"]).map((d) => d.name)).toEqual([
      "site-1",
      "site-2",
    ]);
    const listed = [
      { name: "study-a", subjects: 240 },
      { name: "study-z", subjects: 1 },
    ];
    expect(withMembership(listed, { cohorts: [] }, COHORTS)).toEqual([
      { name: "study-a", subjects: 240, membership: membershipText(COHORTS[0]) },
      { name: "study-z", subjects: 1 },
    ]);
    // the door's own row, where it gives them, before the catalog's
    expect(
      withMembership(listed.slice(0, 1), [{ name: "study-a", tiers: { usable_images: 1 } }], COHORTS)[0]
        .membership,
    ).toBe("1 with usable images");
    expect(withMembership(listed, { cohorts: OLD_COHORTS }, OLD_COHORTS)).toEqual(listed);
  });
});

// ------------------------------------------------------------------ a stub engine, its answers set per test

let draft: Record<string, unknown> = {};
let preview: Record<string, unknown> = {};
const engine = await stubEngine((c) => {
  const p = c.path.split("?")[0];
  if (p === "/api/capabilities") return { body: { auth: "off", detail: "sensitive" } };
  if (p === "/api/ask/draft")
    return {
      body: {
        document: 71,
        hash: "h",
        diagnosis: { valid: true, issues: [], funnel: [] },
        repairs: [],
        ...draft,
      },
    };
  if (p === "/api/ask/preview") return { body: preview };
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

const fact = (name: string, feeds: string[] = []): DatasetFact =>
  ({ name, state: null, subjects: 40, visits: 96, scans: 700, feeds, at: 0 }) as unknown as DatasetFact;
/** site-1 and site-2 bring study-a in; study-b and study-c are datasets that feed cohorts of their own names. */
const LIST = [
  fact("site-1", ["study-a"]),
  fact("site-2", ["study-a"]),
  fact("study-b", ["study-b"]),
  fact("study-c", ["study-c"]),
];
const NAMES = ["study-a", "study-b", "study-c"];

type Output = Record<string, unknown>;
/** One turn of a chat as the agent starts it: the turn before carried, the words read, then drafts through the tool. */
function turnOf(id: string, message: string) {
  carryNumbers(id, false);
  const turn = newTurn(id, message);
  const convo = conversationOf(id);
  const read = readNames(message, LIST, NAMES, convo, true);
  turn.datasets = [...read.named, ...read.carried].map((x) => x.name);
  turn.readings = read.readings;
  const ctx = {
    conversation: id,
    subject: "anna@lab",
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
  };
  const call = async (tool: keyof typeof TOOLS, args: Record<string, unknown>): Promise<Output> => {
    const r = await TOOLS[tool].run(
      args as never,
      {
        ...ctx,
        toolCallId: `call-${Math.random().toString(36).slice(2, 8)}`,
      } as never,
    );
    return r.output as Output;
  };
  return { turn, convo, read, draft: (text: string) => call("query_draft", { text }), call };
}

/** The table per dataset the chat drafted: the cohort's scans grouped by the dataset they came from. */
const PER_DATASET = `ast_version: 1
name: subjects of study-a per dataset
scheme: default
sets:
  scope:  {grain: cohort, where: [["=", {}, ["field", {}, "name"], "study-a"]]}
  people: {grain: subject, of: scope}
  visits: {grain: session, of: people}
  stacks: {grain: stack, of: visits}
  per_dataset:
    grain: group
    group: {of: stacks, by: [["field", {}, "dataset"]]}
    bind:
      n_subjects: ["distinct", {set: stacks}, ["field", {}, "subject.code"]]
keep: [per_dataset]
out: {set: per_dataset, level: aggregate}
`;
const TABLE = {
  level: "aggregate",
  columns: ["dataset", "n_subjects"],
  rows: [
    ["site-2", 110],
    ["site-1", 80],
    ["study-b", 40],
    ["study-c", 12],
  ],
};
/** Whether the people of study-b's dataset are also in site-1's. */
const datasetDraftOf = (name: string) => `ast_version: 1
name: subjects of the dataset ${name} also in site-1
scheme: default
sets:
  here:  {grain: stack, where: [["=", {}, ["field", {}, "dataset"], "${name}"]]}
  there: {grain: stack, where: [["=", {}, ["field", {}, "dataset"], "site-1"]]}
  found: {grain: subject, has: [{set: here, min: 1}, {set: there, min: 1}]}
keep: [found]
out: {set: found, level: count}
`;
const COHORT_B = `ast_version: 1
name: the members of study-b
scheme: default
sets:
  scope:  {grain: cohort, where: [["=", {}, ["field", {}, "name"], "study-b"]]}
  people: {grain: subject, of: scope}
keep: [people]
out: {set: people, level: count}
`;
const FOLLOW_UP = "Aren't study-b and study-c the same subjects in site-1? Why you count them extra?";

describe("a name the turn before showed as a dataset", () => {
  it("keeps the dataset reading after a table per dataset, and holds the draft to it", async () => {
    draft = {};
    preview = TABLE;
    const one = turnOf("shown-1", "Tell me about study-a. How many sites and per each how many subjects");
    expect((await one.draft(PER_DATASET)).document).toBe(71);
    expect(one.convo.shown.names).toEqual(["site-2", "site-1", "study-b", "study-c"]);
    preview = { level: "count", columns: ["rows", "subjects"], rows: [[40, 40]] };
    const two = turnOf("shown-1", FOLLOW_UP);
    expect(two.read.readings).toEqual([
      { name: "study-b", as: "dataset", kept: true },
      { name: "study-c", as: "dataset", kept: true },
    ]);
    expect(two.read.shown).toEqual(["study-b", "study-c"]);
    expect(two.turn.datasets).toEqual(["site-1", "study-b", "study-c"]);
    expect(shownNote(two.read.shown)).toMatch(/The turn before showed study-b and study-c as a dataset/u);
    // the draft about the dataset reaches the registry
    const out = await two.draft(datasetDraftOf("study-b"));
    expect(out.refused).toBeUndefined();
    expect(out.document).toBe(71);
    // one that asks the cohort of that name instead is sent back once
    const cohort = await two.draft(COHORT_B);
    expect(cohort.refused).toBe(true);
    expect(String(cohort.why)).toMatch(
      /the draft asks the cohort study-b by its name, and the person's words go on about the dataset named before/u,
    );
  });

  it("is the cohort without that table, and when the words call it a cohort", async () => {
    draft = {};
    preview = { level: "count", columns: ["rows", "subjects"], rows: [[40, 40]] };
    const fresh = turnOf("shown-2", FOLLOW_UP);
    expect(fresh.read.readings).toEqual([
      { name: "study-b", as: "cohort", kept: false },
      { name: "study-c", as: "cohort", kept: false },
    ]);
    const out = await fresh.draft(datasetDraftOf("study-b"));
    expect(out.refused).toBe(true);
    expect(String(out.why)).toMatch(/the draft narrows to the dataset study-b with the field dataset/u);
    // after the table, words that call it a cohort keep the cohort
    preview = TABLE;
    await turnOf("shown-3", "How many subjects of study-a per dataset?").draft(PER_DATASET);
    const called = turnOf("shown-3", "How many members does the study-b cohort have?");
    expect(called.read.readings).toEqual([{ name: "study-b", as: "cohort", kept: false }]);
  });

  it("is shown by a dataset clause too, and given up once a later result shows it no more", async () => {
    draft = {};
    preview = { level: "count", columns: ["rows", "subjects"], rows: [[12, 12]] };
    const one = turnOf("shown-4", "How many subjects are in the dataset study-c?");
    await one.draft(datasetDraftOf("study-c"));
    expect(one.convo.shown.names).toEqual(["study-c", "site-1"]);
    // a turn that reads no result keeps what the last one showed
    turnOf("shown-4", "Thanks.");
    const two = turnOf("shown-4", "And study-c, how many have a FLAIR?");
    expect(two.read.readings).toEqual([{ name: "study-c", as: "dataset", kept: true }]);
    await two.draft(COHORT_B);
    expect(two.convo.shown.names).toEqual([]);
    const three = turnOf("shown-4", "And study-c?");
    expect(three.read.readings).toEqual([{ name: "study-c", as: "cohort", kept: false }]);
  });

  it("reads the dataset column of a result, whatever its place", () => {
    expect(datasetRows(TABLE)).toEqual(["site-2", "site-1", "study-b", "study-c"]);
    expect(
      datasetRows({
        columns: [{ name: "n" }, { name: "stack.dataset" }],
        rows: [
          [1, "site-1"],
          [2, null],
        ],
      }),
    ).toEqual(["site-1"]);
    expect(datasetRows({ columns: ["cohort", "n"], rows: [["study-b", 1]] })).toEqual([]);
    expect(datasetRows(null)).toEqual([]);
  });
});

// ------------------------------------------------------------------ people once each

const OVERLAP = { distinct: 120, in_groups: 127, overlap: true };

describe("the people of a grouped answer", () => {
  it("says the people once each beside the rows, and keeps them for the check", async () => {
    draft = {};
    preview = { ...TABLE, subjects: OVERLAP };
    const t = turnOf("people-1", "How many subjects of study-a per dataset?");
    const out = await t.draft(PER_DATASET);
    expect((out.preview as Output).subjects_in_all).toBe(
      "120 distinct subjects over all the groups, 127 counted group by group: the groups overlap, and a subject in two groups is counted under each. Say 120 as the subjects in all, each counted once, and that the groups overlap.",
    );
    expect(t.turn.people.get(71)).toEqual(OVERLAP);
    // the rows read again say it too
    const rows = await t.call("query_read_rows", { document: 71 });
    expect(rows.subjects_in_all).toMatch(/^120 distinct subjects/u);
    // groups that do not overlap say the total plainly; an engine without the field says nothing
    expect(peopleOf({ subjects: { distinct: 9, in_groups: 9, overlap: false } })).toEqual({
      distinct: 9,
      in_groups: 9,
      overlap: false,
    });
    preview = TABLE;
    const old = turnOf("people-2", "How many subjects of study-a per dataset?");
    const plain = await old.draft(PER_DATASET);
    expect((plain.preview as Output).subjects_in_all).toBeUndefined();
    expect(old.turn.people.size).toBe(0);
    expect(peopleOf({ subjects: null })).toBeNull();
    expect(peopleOf({ subjects: { distinct: "9" } })).toBeNull();
  });

  it("sends back an answer from overlapping groups that does not state the people once each and say they overlap", async () => {
    const t = newTurn("people-3", "How many sites and how many subjects per site?");
    t.drafted.push(71);
    t.people.set(71, OVERLAP);
    const right = [
      "study-a's 120 people (each once) are spread over the datasets; the groups overlap, so the rows add up to 127 (document 71).",
      "Site-2 110, site-1 80. In all 120 distinct subjects, since some are counted under more than one dataset.",
    ];
    for (const a of right) expect(overlapComplaint(t, a), a).toBeNull();
    for (const wrong of [
      "Site-2 has 120 subjects, site-1 80, study-b 40 and study-c 12 (document 71).",
      "The groups overlap: 127 subjects counted over the datasets.",
    ])
      expect(overlapComplaint(t, wrong), wrong).toBe(
        "document 71 counts subjects group by group, and its groups overlap: 120 distinct subjects in all, 127 over the groups. Give 120 as the subjects in all, each counted once, and say in one short clause that the groups overlap, since a subject in two groups is counted under each",
      );
    // groups that do not overlap ask nothing; nor does a turn with no such answer, or one that asked the person
    t.people.set(71, { distinct: 120, in_groups: 120, overlap: false });
    expect(overlapComplaint(t, "Site-2 has 80 subjects.")).toBeNull();
    t.people.set(71, OVERLAP);
    t.asked = true;
    expect(overlapComplaint(t, "Which cohort?")).toBeNull();
    t.asked = false;
    // it is among the checks before the turn settles, which send a turn back once
    t.texts.push("Site-2 has 120 subjects and site-1 80 (document 71).");
    const c = { turn: t, convo: conversationOf("people-3"), conversation: "people-3", validate: null };
    expect((await complaintsOf(c)).join(" ")).toMatch(/its groups overlap: 120 distinct subjects in all/u);
    // rows read of a question of an earlier turn: the one read last
    const rows = newTurn("people-4", "Show me the rows again");
    rows.people.set(64, OVERLAP);
    expect(overlapComplaint(rows, "Site-2 has 120 subjects.")).toMatch(/^document 64 counts subjects/u);
  });
});

describe("people the default kinds of scan dropped", () => {
  it("sends the draft back once to count at the subject grain, and holds an answer that rests on it", async () => {
    draft = {
      diagnosis: {
        valid: true,
        issues: [],
        funnel: [],
        warnings: [
          {
            code: "people_dropped_by_default",
            path: "sets.stacks",
            message: "the default disposition clause dropped 31 of 240 subjects",
            dropped: 31,
            next: "count the people at the subject grain (data_tier tells who holds usable images), or name every kind of image in the stack set",
          },
        ],
      },
    };
    preview = TABLE;
    const t = turnOf("dropped-1", "How many subjects of study-a per site?");
    const out = await t.draft(PER_DATASET);
    expect(String(out.about_warnings)).toMatch(
      /^Do not answer from this count yet: people_dropped_by_default means the kinds of scan the registry counts by default left out subjects/u,
    );
    expect(String(out.about_warnings)).toMatch(/a cohort's members grouped by joined_through or data_tier/u);
    expect(t.turn.flawed).toEqual([{ document: 71, code: "people_dropped_by_default" }]);
    expect(flawedComplaint(t.turn, "Site-2 has 120 subjects (document 71).")).toMatch(
      /stored with the warning people_dropped_by_default: .*count the subjects at the subject grain/u,
    );
    // an answer that says the count is of people with images stands
    expect(flawedComplaint(t.turn, "120 subjects with usable images joined from site-2 (document 71).")).toBe(
      "",
    );
    // the second time it comes, the answer says so and nothing more is drafted
    const again = await t.draft(PER_DATASET);
    expect(String(again.about_warnings)).toMatch(/is still there after another draft: draft no more for it/u);
    draft = {};
  });
});

// ------------------------------------------------------------------ a cohort the summary's line answers

describe("words that name a cohort whose line answers them", () => {
  it("are told to answer from the line, and an answer that states its numbers needs no question", () => {
    const named = cohortsAnswered(
      "Tell me about study-a. How many sites and per each how many subjects",
      COHORTS,
    );
    expect(named.map((c) => c.name)).toEqual(["study-a"]);
    const hint = cohortHint(named, "Anything narrower is drafted.");
    expect(hint).toContain(cohortLine(COHORTS[0]));
    expect(hint).toMatch(/is answered from that line, with no question drafted/u);
    expect(
      citesCohort(
        "study-a has 240 members: 133 joined through site-2, 95 through site-1, 12 by hand.",
        named,
      ),
    ).toBe(true);
    expect(citesCohort("study-a holds 4,321 scans.", named)).toBe(false);
    // the digits of a reason's date, and a count under ten, are no citation of the line
    expect(citesCohort("study-a has 2 sites, and 11 scans were taken on the 5th.", named)).toBe(false);
    expect(citesCohort("207 of them hold usable images.", named)).toBe(true);
    // a name read as the dataset, or a cohort whose line says nothing more, is none
    expect(cohortsAnswered("Tell me about study-a", COHORTS, ["study-a"])).toEqual([]);
    expect(cohortsAnswered("Tell me about study-a", OLD_COHORTS)).toEqual([]);
    expect(cohortsAnswered("Tell me about study-a", undefined)).toEqual([]);
    // words that ask something narrower than the line holds are drafted, with the hint of finding data
    for (const words of [
      "How many subjects of study-a have a 3D FLAIR?",
      "How many members of study-a have an EDSS of 6 or more?",
      "How many subjects of study-a were scanned since 2015?",
    ])
      expect(cohortsAnswered(words, COHORTS), words).toEqual([]);
    for (const words of [
      "How many members of study-a have usable images?",
      "How many of study-a are also in study-b?",
      "How many subjects joined study-a by hand?",
    ])
      expect(cohortsAnswered(words, COHORTS).length, words).toBeGreaterThan(0);
  });
});
