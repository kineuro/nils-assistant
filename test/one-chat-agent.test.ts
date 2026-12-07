// SPDX-License-Identifier: AGPL-3.0-only
// One chat (2026-10-09): the one agent on Flue, a scripted model and a stub
// engine. A find turn activates its skill, drafts a question and leaves it
// offered as a new version; the turn's facts arrive as one message; the
// tools follow the person's grants; the repeat detector warns and stops; an
// answer in engine words is sent back once, and marked replaced where a
// page reads it; a question card ends the turn; an analysis is proposed,
// never run; a dataset the words name is answered from its own counts,
// never said not to be there, and a follow-up keeps it.
// What is true now (2026-10-09): the jobs are read in every state, newest
// first, the queue's own rows left out, and a question about them is no
// question of the data; a dataset the words name comes with which of its
// steps have run, read once a turn, and nothing where the engine has none.
// And (2026-10-10): until body part or post-contrast has run, the facts say
// what the headers answer of it and what is not known yet, never that
// nothing is known.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Context, getCurrentTools } from "@earendil-works/pi-ai";
import { init } from "@flue/runtime";
import { sqlite, start } from "@flue/runtime/node";
import { createAgentRouter } from "@flue/runtime/routing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "one-agent-"));
process.env.ASSISTANT_LEDGER = join(dir, "seam.sqlite");
process.env.ASSISTANT_LINEAGE = join(dir, "lineage.sqlite");
process.env.ASSISTANT_NOTES = join(dir, "notes.sqlite");
process.env.ASSISTANT_LADDER = join(dir, "ladder.sqlite");

const { stubEngine } = await import("./child/stub-engine.ts");
const { scriptedProvider } = await import("./child/loop-provider.ts");
const { probeEngineAuth, registerStation, theLedger, theLineage, theNotes } = await import(
  "../src/seam/for.ts"
);
const { loadManifests } = await import("../src/stations/manifest.ts");
const { ChangeStore, theChanges, useChangeStore } = await import("../src/one/changes.ts");
const { oneAgent, notePerson } = await import("../src/one/agent.ts");
const { TURN_BUDGET, answerOf, keptDocument, turnOf } = await import("../src/one/state.ts");

const CATALOG = {
  epoch: 3,
  pack: { name: "mri", version: "1.0.0" },
  levels: [{ level: "subject", fields: [{ path: "code", type: "text", class: "plain" }] }],
  axes: [{ name: "technique", values: [{ id: "MPRAGE" }] }],
  kinds: [{ name: "EDSS", value_type: "number" }],
  cohorts: [
    { name: "ms-cohort-a", members: 24 },
    { name: "ms-cohort-b", members: 24 },
  ],
};

/**
 * The job table as the engine keeps it: one old analysis run still going, a run of jobs after it (one failed), and
 * the queue's own rows, one per lane, newest of all. The jobs door lists the open jobs without the queue's rows,
 * and with `all` the newest of every state, the queue's rows among them.
 */
const KINDS = ["pseudonymize", "digest", "fingerprint", "classify"];
const JOBS = [
  {
    id: 57,
    kind: "pipeline",
    name: "synthseg over cohort-d",
    state: "running",
    started_at: "2026-10-08 22:00:00",
  },
  ...Array.from({ length: 44 }, (_, i) => ({
    id: 60 + i,
    kind: 60 + i === 102 ? "digest" : KINDS[i % 4],
    name: `study-a-2026-10-${String(1 + (i % 9)).padStart(2, "0")}`,
    state: 60 + i === 102 ? "failed" : "done",
    started_at: `2026-10-09 ${String(8 + Math.floor(i / 6)).padStart(2, "0")}:0${i % 6}:00`,
    finished_at: `2026-10-09 ${String(8 + Math.floor(i / 6)).padStart(2, "0")}:0${i % 6}:40`,
    ...(60 + i === 102
      ? { error: `the folder study-a/derivatives/dcm-anon is gone; ${"x".repeat(900)}` }
      : {}),
  })),
  {
    id: 110,
    kind: "pipeline-worker",
    name: "pipelines",
    state: "running",
    started_at: "2026-10-09 19:00:00",
  },
  { id: 111, kind: "picture-worker", name: "queue", state: "running", started_at: "2026-10-09 19:00:00" },
  { id: 112, kind: "worker", name: "queue", state: "running", started_at: "2026-10-09 19:00:00" },
].map((j) => ({
  pid: 4242,
  host: "lab",
  heartbeat_at: "2026-10-09 19:20:00",
  finished_at: null,
  progress: null,
  error: null,
  args: { queued: [j.kind, "--pack", "mri"], principal: "anna@n" },
  result: j.kind === "classify" ? { judged: 1003, previews: 1003 } : null,
  chain: { before: null, after: null },
  ...j,
}));
const OPEN = ["queued", "running", "cancelling"];

/** A dataset's summary as the Data page's door answers it: sorted but for twelve scans, body part served and not run, no model for post-contrast. */
const SUMMARY = {
  dataset: "study-a",
  dataset_id: 4,
  detail: "sensitive",
  state: "anonymised",
  subjects: 63,
  sessions: 63,
  studies: 63,
  scans: 1003,
  sure: 990,
  need_a_look: 1,
  unsorted: 12,
  kinds: [
    { kind: "T2w", scans: 400 },
    { kind: "T1w", scans: 271 },
  ],
  body_regions: [],
  steps: [
    { step: "found", state: "done", job: null, files: 9000, tree: "anon" },
    { step: "read", state: "done", job: 101, files: 9000, refused: 0, reads: 1 },
    { step: "sorted", state: "waiting", job: 103, scans: 991, of: 1003, look: 1, passes: 0, unsorted: 12 },
    {
      step: "body_part",
      state: "waiting",
      job: null,
      run: null,
      served: true,
      answered: 0,
      look: 0,
      of: 1003,
    },
    {
      step: "post_contrast",
      state: "off",
      job: null,
      run: null,
      served: false,
      answered: 0,
      look: 0,
      of: 1003,
    },
    { step: "main_scans", state: "done", job: 103, picked: 120, borders: 3 },
    { step: "pictures", state: "done", job: 103, made: 1003, of: 1003, in_sort: true },
    { step: "views", state: "waiting", job: null, made: 0, of: 1003 },
  ],
};

const engine = await stubEngine((c) => {
  const p = c.path.split("?")[0];
  // the person's detail as the engine answers it: run_read reads a run's error words at quasi and above
  if (p === "/api/capabilities") return { body: { auth: "off", policy: [], detail: "sensitive" } };
  // a run that stopped before any unit ran, as two runs did on 2026-10-12: its input could not be released
  if (p === "/api/pipeline-runs/2")
    return {
      body: {
        id: 2,
        pipeline_id: 5,
        pipeline: "n4-bias-correction@1",
        status: "failed",
        error:
          "run 2 the release of the input failed: dcm2niix is not runnable (No such file or directory (os error 2)). dcm2niix is a prerequisite of a deployment: install a current build from rordenlab/dcm2niix, which a distribution's package lags, and pass --dcm2niix if it is not on the path.",
        summary: { units: { total: 0, succeeded: 0, failed: 0, skipped: 0, unreported: 0 } },
      },
    };
  if (p === "/api/pipelines/5")
    return { body: { id: 5, name: "n4-bias-correction", version: 1, level: "session", parameters: [] } };
  if (p === "/api/review") return { body: { items: [] } };
  if (p === "/api/jobs") {
    const q = new URL(c.path, "http://stub").searchParams;
    const all = q.get("all") === "1";
    const rows = [...JOBS]
      .sort((a, b) => b.id - a.id)
      .filter((j) => all || (OPEN.includes(j.state) && !j.kind.endsWith("worker")))
      .slice(0, Number(q.get("limit") ?? 50));
    return { body: { count: rows.length, jobs: rows } };
  }
  if (/^\/api\/jobs\/\d+$/u.test(p)) {
    const j = JOBS.find((x) => `/api/jobs/${x.id}` === p);
    return j ? { body: j } : { status: 404, body: { error: "no such job" } };
  }
  // the summary door answers for study-a; for study-b it is missing, as on an engine before the Data page
  if (p === "/api/datasets/study-a/summary") return { body: SUMMARY };
  if (p === "/api/ask/catalog") return { body: CATALOG };
  if (p === "/api/ask/guide") return { body: { grounding: ["a session is one subject on one day"] } };
  // a group's youngest and oldest age at the first scan, which this person's detail shows as shapes (record 55 K7)
  if (p === "/api/ask/draft" && JSON.stringify(c.body).includes("youngest"))
    return { body: { document: 813, hash: "h", diagnosis: [{ set: "first", rows: 24 }] } };
  if (p === "/api/ask/preview" && (c.body as { document_id?: number } | null)?.document_id === 813)
    return {
      body: {
        level: "aggregate",
        columns: ["youngest", "oldest", "_subjects"],
        rows: [["99", "99", 24]],
        truncated: false,
        shaped: ["youngest", "oldest"],
      },
    };
  // a group's spread of the age, a measure the preview leaves out and a run computes (round 4)
  // a question with its stage counts: what the people, the visits and the answer kept
  if (p === "/api/ask/draft" && JSON.stringify(c.body).includes("three such visits"))
    return {
      body: {
        document: 816,
        hash: "h",
        diagnosis: {
          funnel: [
            { set: "people", stage: "source", rows: 1204, subjects: 1204 },
            { set: "visits", stage: "source", rows: 5310, subjects: 1204 },
            { set: "answer", stage: "has both", rows: 632, subjects: 632 },
          ],
        },
      },
    };
  if (p === "/api/ask/preview" && (c.body as { document_id?: number } | null)?.document_id === 816)
    return { body: { level: "count", columns: ["rows", "subjects"], rows: [[632, 632]], truncated: false } };
  if (p === "/api/ask/draft" && JSON.stringify(c.body).includes("stddev"))
    return { body: { document: 815, hash: "h", diagnosis: [{ set: "first", rows: 38 }] } };
  if (p === "/api/ask/preview" && (c.body as { document_id?: number } | null)?.document_id === 815)
    return {
      body: { level: "aggregate", columns: ["mean_age", "_subjects"], rows: [[40.76, 38]], truncated: false },
    };
  if (p === "/api/ask/run" && (c.body as { document_id?: number } | null)?.document_id === 815)
    return {
      body: {
        handle: 815,
        columns: ["_key", "mean_age", "_subjects", "stddev.age"],
        rows: [[1, 40.76, 38, 4.76]],
        truncated: false,
        shaped: [],
        held_back: [],
      },
    };
  // a table of a cohort's people per dataset, whose groups overlap (the membership round, 2026-12-06)
  if (p === "/api/ask/draft" && JSON.stringify(c.body).includes("per dataset of"))
    return { body: { document: 817, hash: "h", diagnosis: { funnel: [] } } };
  if (p === "/api/ask/preview" && (c.body as { document_id?: number } | null)?.document_id === 817)
    return {
      body: {
        level: "aggregate",
        columns: ["dataset", "n_subjects"],
        rows: [
          ["site-1", 14],
          ["study-b", 4],
        ],
        truncated: false,
        subjects: { distinct: 15, in_groups: 18, overlap: true },
      },
    };
  if (p === "/api/ask/draft")
    return { body: { document: 812, hash: "h", diagnosis: [{ set: "people", rows: 24 }] } };
  if (p === "/api/ask/preview") return { body: { level: "count", columns: ["n_subjects"], rows: [[24]] } };
  if (p === "/api/ask/validate") return { body: { valid: true, issues: [] } };
  if (p === "/api/pipelines")
    return {
      body: {
        pipelines: [
          {
            id: 3,
            name: "synthseg",
            version: 2,
            level: "session",
            parameters: [{ id: "robust", type: "Flag", "default-value": false }],
            outputs: [{ kind: "table", columns: [{ name: "left_hippocampus" }] }],
          },
        ],
      },
    };
  if (p === "/api/cohorts") return { body: [{ name: "cohort-d", subjects: 9, sessions: 20 }] };
  if (p === "/api/sources")
    return {
      body: {
        count: 3,
        sources: [
          {
            name: "study-big",
            dataset: { kind: "dataset", state: "identified", cohort: null },
            digests: { count: 1, last: { name: "today", finished_at: "2026-10-09 09:00:00" } },
            totals: { subjects: 120, sessions: 340, stacks: 5210, to_sort: 310, sure: 4900, unsorted: 0 },
          },
          {
            name: "study-a",
            dataset: { kind: "dataset", state: "anonymised", cohort: null },
            digests: { count: 1, last: { name: "study-a-2026-10-09", finished_at: "2026-10-09 08:00:00" } },
            totals: { subjects: 63, sessions: 63, stacks: 1003, to_sort: 1, sure: 990, unsorted: 12 },
          },
          {
            name: "study-b",
            // a cohort of the same name is fed by it
            dataset: { kind: "dataset", state: "identified", cohort: "study-b" },
            digests: { count: 1, last: { name: "study-b-2026-10-01", finished_at: "2026-10-01 08:00:00" } },
            totals: { subjects: 4, sessions: 8, stacks: 40, to_sort: 0, sure: 40, unsorted: 0 },
          },
        ],
      },
    };
  // question 77: rows for the analysis workspace
  if (p === "/api/ask/run" && (c.body as { document_id?: number } | null)?.document_id === 77)
    return {
      body: {
        handle: 77,
        columns: ["base", "n_slices"],
        rows: [
          ["T1w", 176],
          ["T2w", 30],
          ["T1w", 160],
          ["FLAIR", 40],
        ],
        pages: 1,
        truncated: false,
      },
    };
  if (p === "/api/ask/run") return { body: { handle: 55, truncated: false } };
  if (p.startsWith("/api/pipelines/") && p.endsWith("/preflight"))
    return {
      body: {
        ready: true,
        units: { total: 20, ready: 18, missing: 2 },
        missing: [{ why: "no T1w" }, { why: "no T1w" }],
        estimate: { seconds: 3600 },
      },
    };
  return null;
});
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
useChangeStore(() => new ChangeStore(join(dir, "changes.sqlite")));

type Step = { tool: string; args: Record<string, unknown> } | { text: string };
let script: Step[] = [];
let seen: Context[] = [];
let calls = 0;
const provider = scriptedProvider("kvasir-nils", (context) => {
  seen.push(structuredClone(context));
  const next = script[Math.min(calls, script.length - 1)];
  calls += 1;
  return next;
});
function play(steps: Step[]): void {
  script = steps;
  seen = [];
  calls = 0;
}

const Nils = oneAgent({ model: "m", arm: "skill", stationDirs: ["./stations"] });
let flue: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  flue = await start({ agents: [Nils], db: sqlite(join(dir, "flue.sqlite")), providers: [provider] });
});
afterAll(async () => {
  await flue.stop();
  engine.close();
});

/** Every batch the store holds for a conversation, as text. */
function recorded(id: string): string {
  const db = new DatabaseSync(join(dir, "flue.sqlite"));
  const rows = db
    .prepare("SELECT data FROM flue_conversation_stream_batches WHERE path LIKE ?")
    .all(`%${id}%`) as { data: string }[];
  db.close();
  return rows.map((r) => r.data).join("\n");
}

/** The conversation as a page reads it when it opens it: one message per answer, its steps' parts in order. */
type History = { messages: { role: string; parts: { type: string; text?: string }[] }[] };
async function history(id: string): Promise<History> {
  return (await (await createAgentRouter(Nils).request(`/${id}?view=history`)).json()) as History;
}

const text = (c: Context): string => JSON.stringify(c.messages);
/** The tools the request carried: pi puts them on the transcript's system message, an older context on `tools`. */
const toolNames = (c: Context): string[] =>
  (getCurrentTools(c.messages as never).length ? getCurrentTools(c.messages as never) : (c.tools ?? [])).map(
    (t) => t.name,
  );
/** The messages after the head: what the turn appended. */
const appended = (c: Context): string =>
  JSON.stringify(c.messages.filter((m) => (m.role as string) !== "system"));

describe("the one agent", () => {
  it("finds data through its skill: the facts first, the examples on activation, the question offered as a version", async () => {
    play([
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "query_draft", args: { text: "ast_version: 1\nname: cohort b\n" } },
      { text: "Cohort B has 24 subjects." },
    ]);
    const h = init(Nils, { id: "oc-find" });
    const reply = await h.read(await h.dispatch("How many subjects are in cohort B?"));
    expect(reply.text).toMatch(/24 subjects/u);
    // the facts: the summary in plain words, what the person may do, the hint, in one message before the first call
    const first = appended(seen[0]);
    expect(first).toMatch(/What the registry holds/u);
    expect(first).toMatch(/ms-cohort-b \(24 members\)/u);
    expect(first).toMatch(/This person may look up data/u);
    expect(first).toMatch(/this looks like the find-data skill/u);
    expect(first).not.toMatch(/epoch/u);
    // the tools in their fixed order, the head the same
    expect(toolNames(seen[0])).toEqual(
      expect.arrayContaining(["registry_summary", "query_draft", "propose_change", "activate_skill"]),
    );
    // the analysis workspace's three of Flue's own tools come first, then the agent's, in their fixed order
    expect(toolNames(seen[0]).filter((n) => !["task", "activate_skill"].includes(n))).toEqual([
      "bash",
      "read",
      "write",
      "registry_summary",
      "registry_search",
      "subject_resolve",
      "registry_describe",
      "query_draft",
      "query_run_readonly",
      "query_read_rows",
      "analysis_table",
      "jobs_read",
      "run_read",
      "plan_update",
      "ask_user",
      "propose_change",
      "remember",
      "forget",
      "recall_memory",
    ]);
    expect(text(seen[0])).toMatch(/You are NILS/u);
    // the skill's body, with the worked examples closest to the words
    expect(text(seen[1])).toMatch(/Worked examples closest/u);
    // the draft's answer carries the document, and the turn records the skill and the document
    expect(text(seen[2])).toMatch(/"document":812/u);
    const turn = turnOf("oc-find");
    expect([...turn.skills]).toContain("find-data");
    expect(turn.drafted).toEqual([812]);
    // the question is offered as the conversation's new version, as a card the desk decides on its feedback door
    const changes = theChanges().of("oc-find");
    expect(changes.map((c) => c.kind)).toEqual(["query_version"]);
    const log = recorded("oc-find");
    expect(log).toMatch(/"kind":"approval"/u);
    expect(log).toMatch(/"change":"query_version"/u);
    expect(log).toMatch(/"kind":"progress","call":"call_2","text":"Writing the query"/u);
    // the engine was read through the find seam under this conversation
    expect(
      theLedger()
        .rows("oc-find")
        .map((r) => r.operation),
    ).toEqual(expect.arrayContaining(["draft", "preview", "validate"]));
  }, 60_000);

  it("reads a measure the question declares from a run, which the preview leaves out (round 4, 2026-10-12)", async () => {
    play([
      {
        tool: "query_draft",
        args: {
          text: "ast_version: 1\nname: spread\nout:\n  set: whole\n  measures:\n    - {stddev: {of: age}}\n",
        },
      },
      { text: "The mean age is 40.8 years, with a standard deviation of 4.8 years (document 815)." },
    ]);
    const h = init(Nils, { id: "oc-measure" });
    await h.read(await h.dispatch("What is the spread of the age at the first scan in ms-cohort-a?"));
    const out = lastResult(seen[1]);
    expect(out.document).toBe(815);
    expect((out.measures as { registry_data: unknown }).registry_data).toEqual({
      columns: ["stddev.age"],
      rows: [[4.76]],
    });
  }, 60_000);

  it("offers the question the answer names, not a nearby one drafted after it (round 4, 2026-10-12)", async () => {
    play([
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "query_draft", args: { text: "ast_version: 1\nname: cohort b\n" } },
      { tool: "query_draft", args: { text: "ast_version: 1\nname: youngest and oldest\n" } },
      { text: "Cohort B has 24 subjects (document 812); document 813 shows their ages as shapes." },
    ]);
    const h = init(Nils, { id: "oc-kept" });
    await h.read(await h.dispatch("How many subjects are in cohort B?"));
    expect(turnOf("oc-kept").drafted).toEqual([812, 813]);
    const log = recorded("oc-kept");
    expect(log).toMatch(/"change":"query_version"[^}]*"ref":\{"document":812,"parent":null\}/u);
    expect(log).not.toMatch(/"ref":\{"document":813/u);
    // naming none, the last drafted stays the one offered
    expect(keptDocument([812, 813], "Cohort B has 24 subjects.")).toBe(813);
    // a document the turn did not draft is never the one offered
    expect(keptDocument([813], "Document 812 still holds; document 813 counts them.")).toBe(813);
    expect(keptDocument([], "document 812")).toBeUndefined();
  });

  it("answers how much a dataset holds from its own counts, and sends back an answer that says it is not there", async () => {
    play([
      { text: "There's no cohort or dataset called study-big in the registry." },
      { text: "study-big holds 5210 scans from 120 subjects over 340 visits." },
    ]);
    const h = init(Nils, { id: "oc-dataset" });
    const reply = await h.read(await h.dispatch("How many T1 scans with contrast are in study-big?"));
    // the facts carry the datasets with their counts, and the hint names the dataset in place of drafting
    const first = appended(seen[0]);
    expect(first).toMatch(/## The datasets \(where the scans came from\)/u);
    expect(first).toMatch(
      /- study-big \(identified\): 120 subjects, 340 visits, 5210 scans \(4900 sure, 310 need a look\); feeds no cohort/u,
    );
    expect(first).toMatch(/they name the dataset study-big/u);
    expect(first).toMatch(
      /Anything narrower [^.]* is a question that names the dataset: activate the find-data skill/u,
    );
    expect(first).not.toMatch(/this looks like the find-data skill/u);
    expect(turnOf("oc-dataset").datasets).toEqual(["study-big"]);
    // the answer that said there was no such dataset went back once, and the count stands
    expect(calls).toBe(2);
    expect(text(seen[1])).toMatch(/the words name the dataset study-big, which the registry holds/u);
    expect(reply.text).toMatch(/5210 scans/u);
    expect(
      theLedger()
        .rows("oc-dataset")
        .map((r) => r.operation),
    ).toEqual(expect.arrayContaining(["sources", "cohorts"]));
  }, 60_000);

  it("keeps the dataset named before in a follow-up, which drafts a question that names it", async () => {
    play([
      { text: "study-big holds 5210 scans from 120 subjects over 340 visits." },
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "query_draft", args: { text: "ast_version: 1\nname: 3D scans in study-big\n" } },
      { text: "24 of them are 3D." },
    ]);
    const h = init(Nils, { id: "oc-dataset-follow" });
    await h.read(await h.dispatch("How many scans are in study-big?"));
    // the count in all is the facts': no question drafted, nothing sent back
    expect(calls).toBe(1);
    expect(turnOf("oc-dataset-follow").drafted).toEqual([]);
    const reply = await h.read(await h.dispatch("How many of them are 3D?"));
    expect(reply.text).toMatch(/24 of them are 3D/u);
    const second = appended(seen[1]);
    expect(second).toMatch(
      /earlier in this conversation the person named the dataset study-big \(identified\)/u,
    );
    expect(second).toMatch(
      /keep it: activate the find-data skill and draft the question with the dataset named/u,
    );
    // the datasets were told on the first turn and have not changed since
    expect(second.match(/## The datasets/gu)).toHaveLength(1);
    expect(turnOf("oc-dataset-follow").datasets).toEqual(["study-big"]);
    expect(turnOf("oc-dataset-follow").drafted).toEqual([812]);
    // words that turn to a cohort leave the dataset
    play([{ text: "Cohort B has 24 subjects." }]);
    await h.read(await h.dispatch("How many subjects are in cohort B?"));
    expect(turnOf("oc-dataset-follow").datasets).toEqual([]);
    expect(appended(seen[0])).toMatch(/this looks like the find-data skill/u);
  }, 60_000);

  it("reads a name that is a cohort's and a dataset's as the cohort, sends back a draft of the dataset, and keeps the cohort in a follow-up", async () => {
    const ofDataset = (name: string) =>
      `ast_version: 1\nname: ${name}\nscheme: default\nsets:\n  flair:\n    grain: stack\n    where:\n      - ["=", {}, ["field", {}, "dataset"], "study-b"]\n      - ["has", {}, ["axis", {}, "modifier"], "FLAIR"]\n  found: {grain: subject, has: [{set: flair, min: 1}]}\nkeep: [found]\nout: {set: found, level: count}\n`;
    const ofCohort = (name: string) =>
      `ast_version: 1\nname: ${name}\nscheme: default\nsets:\n  scope:  {grain: cohort, where: [["=", {}, ["field", {}, "name"], "study-b"]]}\n  people: {grain: subject, of: scope}\n  visits: {grain: session, of: people}\n  flair:  {grain: stack, of: visits, where: [["has", {}, ["axis", {}, "modifier"], "FLAIR"]]}\n  found:  {grain: subject, from: people, has: [{set: flair, min: 1}]}\nkeep: [found]\nout: {set: found, level: count}\n`;
    const sent = (name: string) =>
      engine.seen.filter((x) => x.path === "/api/ask/draft" && JSON.stringify(x.body).includes(name)).length;
    play([
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "query_draft", args: { text: ofDataset("shared name, the dataset") } },
      { tool: "query_draft", args: { text: ofCohort("shared name, the cohort") } },
      { text: "24 members of the cohort study-b have a FLAIR (document 812)." },
      { tool: "query_draft", args: { text: ofDataset("shared name, the dataset again") } },
      { tool: "query_draft", args: { text: ofCohort("shared name, the cohort again") } },
      { text: "24 of them have a 3D one (document 812)." },
    ]);
    const h = init(Nils, { id: "oc-shared-name" });
    const reply = await h.read(await h.dispatch("How many subjects in study-b have a FLAIR?"));
    const first = appended(seen[0]);
    // the hint reads the name as the cohort, with the shape, and names no dataset
    expect(first).toMatch(
      /The words name study-b, which is a cohort and a dataset of the same name, and do not say dataset/u,
    );
    expect(first).toMatch(/people: \{grain: subject, of: scope\}/u);
    expect(first).not.toMatch(/they name the dataset study-b/u);
    expect(turnOf("oc-shared-name").datasets).toEqual([]);
    expect(turnOf("oc-shared-name").readings).toEqual([{ name: "study-b", as: "cohort", kept: false }]);
    // the dataset's draft went back before the registry saw it, with the shape; the cohort's was stored
    const back = lastResult(seen[2]);
    expect(back).toMatchObject({ refused: true, stored: false });
    expect(String(back.why)).toMatch(
      /was not sent to the registry: the draft narrows to the dataset study-b/u,
    );
    expect(String(back.next)).toMatch(
      /scope: \{grain: cohort, where: \[\["=", \{\}, \["field", \{\}, "name"\], "study-b"\]\]\}/u,
    );
    expect(sent("shared name, the dataset")).toBe(0);
    expect(sent("shared name, the cohort")).toBe(1);
    expect(turnOf("oc-shared-name").drafted).toEqual([812]);
    expect(reply.text).toMatch(/24 members of the cohort study-b/u);
    // nothing else sent the turn back: four calls of the model, and the answer stood
    expect(calls).toBe(4);
    // a follow-up that names nothing keeps the cohort: the hint says so, and the dataset's draft goes back again
    const then = await h.read(await h.dispatch("And how many of them have a 3D one?"));
    const second = appended(seen[4]);
    expect(second).toMatch(
      /Earlier in this conversation the words named study-b, read as the cohort \(a dataset has the same name\)/u,
    );
    expect(second).not.toMatch(/the person named the dataset study-b/u);
    expect(turnOf("oc-shared-name").readings).toEqual([{ name: "study-b", as: "cohort", kept: true }]);
    expect(String(lastResult(seen[5]).why)).toMatch(
      /go on about the cohort named before and do not say dataset/u,
    );
    expect(sent("shared name, the dataset again")).toBe(0);
    expect(sent("shared name, the cohort again")).toBe(1);
    expect(then.text).toMatch(/24 of them have a 3D one/u);
    expect(calls).toBe(7);
  }, 60_000);

  it("lets an answer settle whose counts the question's result holds, and sends back one that states another", async () => {
    const draft = { tool: "query_draft", args: { text: "ast_version: 1\nname: three such visits\n" } };
    const right = "632 of the 1,204 subjects have three such visits, out of 5,310 visits (document 816).";
    play([{ tool: "activate_skill", args: { name: "find-data" } }, draft, { text: right }]);
    let h = init(Nils, { id: "oc-count" });
    let reply = await h.read(await h.dispatch("How many subjects of cohort B have three such visits?"));
    // the count, the stage counts: nothing is sent back
    expect(reply.text).toBe(right);
    expect(calls).toBe(3);
    expect(turnOf("oc-count").known.has(5310)).toBe(true);
    // a count of sessions no result holds: sent back once, named as the answer wrote it
    play([
      { tool: "activate_skill", args: { name: "find-data" } },
      draft,
      { text: "632 subjects have three such visits, 4,721 such visits in all (document 816)." },
      { text: right },
    ]);
    h = init(Nils, { id: "oc-count-back" });
    reply = await h.read(await h.dispatch("How many subjects of cohort B have three such visits?"));
    expect(appended(seen[3])).toMatch(
      /the answer states .{1,8}4,721 such visits.{1,8}, which no result of this turn holds/u,
    );
    expect(calls).toBe(4);
    expect(reply.text).toMatch(/out of 5,310 visits \(document 816\)\.$/u);
  }, 60_000);

  it("mounts from the person's grants: no data tools for a person without query:see", async () => {
    notePerson("oc-refuse", { grants: ["assistant:use"], detail: "plain" });
    play([{ text: "Your account cannot look up data here; an admin can give it." }]);
    const h = init(Nils, { id: "oc-refuse" });
    await h.read(await h.dispatch("How many subjects are in cohort B?"));
    // what a person keeps across conversations is their own: no grant opens it (2026-10-12)
    expect(toolNames(seen[0]).filter((n) => n !== "task")).toEqual([
      "registry_summary",
      "plan_update",
      "ask_user",
      "propose_change",
      "remember",
      "forget",
      "recall_memory",
    ]);
    expect(appended(seen[0])).toMatch(/may only ask what the registry holds/u);
    expect(appended(seen[0])).toMatch(/this person may not do that here/u);
  }, 60_000);

  it("warns at the third same call, stops at the fifth, and ends the tools at the sixth", async () => {
    play([
      { tool: "registry_search", args: { words: "mprage" } },
      { tool: "registry_search", args: { words: "mprage" } },
      { tool: "registry_search", args: { words: "mprage" } },
      { tool: "registry_search", args: { words: "mprage" } },
      { tool: "registry_search", args: { words: "mprage" } },
      { tool: "registry_search", args: { words: "mprage" } },
      { text: "I could not find MPRAGE scans by that name; try another word." },
      { text: "never reached" },
    ]);
    const h = init(Nils, { id: "oc-loop" });
    const reply = await h.read(await h.dispatch("Which scans are MPRAGE?"));
    const log = recorded("oc-loop");
    expect(log).toMatch(/called 3 times with the same salient arguments/u);
    expect(log).toMatch(/the same call came five times/u);
    expect(log).toMatch(/Answer the person now/u);
    // the sixth call ends the tools; a turn that wrote nothing yet is sent back once for its words (2026-10-12)
    expect(calls).toBe(7);
    expect(text(seen[6])).toMatch(/you have written nothing the person can read/u);
    expect(reply.text).toMatch(/could not find MPRAGE scans/u);
    expect(reply.text).not.toMatch(/never reached/u);
  }, 60_000);

  it("holds the framework's own tools to the same guards: a skill activated five times stops the turn", async () => {
    play([
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "activate_skill", args: { name: "find-data" } },
      { text: "Nothing more." },
    ]);
    const h = init(Nils, { id: "oc-loop-framework" });
    await h.read(await h.dispatch("Which scans are MPRAGE?"));
    const log = recorded("oc-loop-framework");
    expect(log).toMatch(/the same call came five times/u);
    expect(turnOf("oc-loop-framework").stopped).toBe("the same call came five times");
    // the sixth is refused before it runs, and the turn still ends
    expect(calls).toBeLessThanOrEqual(8);
  }, 60_000);

  it("ends a turn whose model never answers at the turn's guards, not at the submission's hour (2026-10-10)", async () => {
    // a model that never writes a word: it keeps activating skills and reading skill files with ever new arguments.
    // A guard stops it, it gets one call to answer, and the framework tool it calls instead ends the turn.
    const skills = [
      "find-data",
      "plan-work",
      "plan-analysis",
      "read-run",
      "tune-sorting-words",
      "check-identities",
    ];
    play(
      Array.from({ length: 400 }, (_, i) =>
        i % 2 === 0
          ? { tool: "activate_skill", args: { name: skills[(i / 2) % skills.length] } }
          : { tool: "read_skill_resource", args: { name: "find-data", path: `notes-${i}.md` } },
      ),
    );
    const h = init(Nils, { id: "oc-never-answers" });
    const started = Date.now();
    await h.read(await h.dispatch("Which scans are MPRAGE?"));
    expect(turnOf("oc-never-answers").stopped).not.toBeNull();
    expect(calls).toBeLessThanOrEqual(TURN_BUDGET.turns + 2);
    expect(recorded("oc-never-answers")).toMatch(/the turn ends here/u);
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 30_000);

  it("tells the facts again, whole, once a summary of the earlier turns took them (2026-10-10)", async () => {
    // the facts the turn was told: the last message of its context that carries the hint
    const lastFacts = (c: Context): string =>
      JSON.stringify(
        [...c.messages].reverse().find((m) => JSON.stringify(m).includes("Hint from the words")) ?? null,
      );
    theLineage().open({ id: "oc-summarized", station: "nils", subject: "anonymous" });
    play([{ text: "There are two cohorts, ms-cohort-a and ms-cohort-b." }]);
    const h = init(Nils, { id: "oc-summarized" });
    await h.read(await h.dispatch("Which cohorts are there?"));
    expect(lastFacts(seen[0])).toMatch(/What the registry holds/u);
    // an ordinary next turn: the summary was told and has not changed
    play([{ text: "Both have 24 members." }]);
    await h.read(await h.dispatch("And how big are they?"));
    expect(lastFacts(seen[0])).not.toMatch(/What the registry holds/u);
    // the runtime summarized the earlier turns, the facts' messages among them: the next turn tells them again
    theLineage().noteCompaction("oc-summarized");
    play([{ text: "Cohort A has 24 members." }]);
    await h.read(await h.dispatch("And cohort A alone?"));
    expect(lastFacts(seen[0])).toMatch(/What the registry holds/u);
    expect(lastFacts(seen[0])).toMatch(/This person may look up data/u);
    // and only once: the turn after it is ordinary again
    play([{ text: "Yes." }]);
    await h.read(await h.dispatch("Is that all?"));
    expect(lastFacts(seen[0])).not.toMatch(/What the registry holds/u);
  }, 60_000);

  it("sends an answer in engine words back once, and the new answer stands", async () => {
    play([{ text: "The ask-help station counted 24 subjects." }, { text: "Cohort B has 24 subjects." }]);
    const h = init(Nils, { id: "oc-plain" });
    const reply = await h.read(await h.dispatch("Which cohorts are there?"));
    expect(calls).toBe(2);
    expect(text(seen[1])).toMatch(
      /Before you finish: the answer uses words a person should not need: station/u,
    );
    expect(reply.text).toMatch(/Cohort B has 24 subjects/u);
    // the answer sent back is marked replaced, and a reload finds the mark right after its words (2026-10-11)
    expect(recorded("oc-plain")).toMatch(/"kind":"replaced"/u);
    const answer = (await history("oc-plain")).messages.filter((m) => m.role === "assistant");
    expect(answer).toHaveLength(1);
    expect(answer[0].parts.filter((p) => p.type === "text" || p.type === "data-replaced")).toEqual([
      expect.objectContaining({ type: "text", text: "The ask-help station counted 24 subjects." }),
      { type: "data-replaced", data: { kind: "replaced" } },
      expect.objectContaining({ type: "text", text: "Cohort B has 24 subjects." }),
    ]);
  }, 60_000);

  it("marks nothing replaced where the turn settles at once", async () => {
    play([{ text: "Cohort B has 24 subjects." }]);
    const h = init(Nils, { id: "oc-plain-once" });
    await h.read(await h.dispatch("Which cohorts are there?"));
    expect(calls).toBe(1);
    expect(recorded("oc-plain-once")).not.toMatch(/"kind":"replaced"/u);
  }, 60_000);

  it("states and guesses no value of a column that came back as shapes, and says who can give access (record 55 K7)", async () => {
    const asked = "What are the youngest and the oldest age at the first scan in ms-cohort-a?";
    const draft = {
      tool: "query_draft",
      args: { text: "ast_version: 1\nname: youngest and oldest age at the first scan\n" },
    };
    // the guess of the live run of 2026-10-12, which the model made up from the rows' own keys
    const guess = "In ms-cohort-a the youngest was 21 and the oldest 61 at their first scan.";
    const right =
      "Your account's detail does not show ages, so I cannot give the youngest or the oldest age in ms-cohort-a; an admin can give that access.";
    play([{ tool: "activate_skill", args: { name: "find-data" } }, draft, { text: guess }, { text: right }]);
    const h = init(Nils, { id: "oc-shaped" });
    await h.read(await h.dispatch(asked));
    // the head holds the rule, and the draft's answer says which columns came back as shapes, beside the rows
    expect(text(seen[0])).toMatch(
      /Never state, compute or guess a value of a column a tool's answer says came back as shapes/u,
    );
    expect(text(seen[2])).toContain(
      "These columns came back as shapes at your detail: youngest, oldest; their values are not known to you.",
    );
    expect(turnOf("oc-shaped").shaped).toEqual(["youngest", "oldest"]);
    // the guess went back once, naming the columns; the answer that stands states no value and guesses none
    expect(calls).toBe(4);
    expect(text(seen[3])).toMatch(
      /Before you finish: the columns youngest, oldest came back as shapes at this person's detail, so no value of them is known: never state or guess one; say plainly that their detail does not show them, and that an admin can give that access/u,
    );
    const parts = (await history("oc-shaped")).messages
      .filter((m) => m.role === "assistant")
      .flatMap((m) => m.parts.filter((p) => p.type === "text" || p.type === "data-replaced"));
    expect(parts).toEqual([
      expect.objectContaining({ type: "text", text: guess }),
      { type: "data-replaced", data: { kind: "replaced" } },
      expect.objectContaining({ type: "text", text: right }),
    ]);
    const stands = answerOf(turnOf("oc-shaped"));
    expect(stands).toBe(right);
    expect(stands).not.toMatch(/\d/u);
    // an answer that keeps to the rule settles at once
    play([{ tool: "activate_skill", args: { name: "find-data" } }, draft, { text: right }]);
    const once = init(Nils, { id: "oc-shaped-once" });
    await once.read(await once.dispatch(asked));
    expect(calls).toBe(3);
    expect(recorded("oc-shaped-once")).not.toMatch(/"kind":"replaced"/u);
  }, 60_000);

  it("ends the turn with a question card", async () => {
    play([
      {
        tool: "ask_user",
        args: {
          question: "Which cohort?",
          options: [{ label: "ms-cohort-a", count: 24 }, { label: "ms-cohort-b" }],
        },
      },
      { text: "never reached" },
    ]);
    const h = init(Nils, { id: "oc-ask" });
    await h.read(await h.dispatch("How many in the cohort?"));
    expect(calls).toBe(1);
    expect(recorded("oc-ask")).toMatch(/"kind":"clarification","question":"Which cohort\?"/u);
  }, 60_000);

  it("sends back once a turn that wrote nothing the person can read (2026-10-12)", async () => {
    play([{ text: "" }, { text: "There are two cohorts, ms-cohort-a and ms-cohort-b." }]);
    const h = init(Nils, { id: "oc-silent" });
    const reply = await h.read(await h.dispatch("Which cohorts are there?"));
    expect(calls).toBe(2);
    expect(text(seen[1])).toMatch(/you have written nothing the person can read/u);
    expect(reply.text).toMatch(/two cohorts/u);
    // and only once: a model that still writes nothing ends the turn
    play([{ text: "" }]);
    const again = init(Nils, { id: "oc-silent-twice" });
    await again.read(await again.dispatch("Which cohorts are there?"));
    expect(calls).toBe(2);
  }, 60_000);

  it("answers a file asked for in words: the answer's card has Download CSV (2026-10-12)", async () => {
    play([
      { tool: "activate_skill", args: { name: "find-data" } },
      { tool: "query_draft", args: { text: "ast_version: 1\nname: subjects of cohort b\n" } },
      {
        text: "Here is the question of cohort B's subjects; its card has Download CSV, which saves its rows as a file.",
      },
    ]);
    const h = init(Nils, { id: "oc-file" });
    const reply = await h.read(await h.dispatch("can you make a csv of cohort B and upload it here?"));
    expect(reply.text).toMatch(/Download CSV/u);
    expect(appended(seen[0])).toMatch(/a file is asked for/u);
    expect(appended(seen[0])).toMatch(/Download CSV on the answer's card in this chat/u);
    expect(text(seen[0])).toMatch(
      /A file of a question's answer is saved as a CSV with Download CSV on the answer's card/u,
    );
    // the question is drafted, so the card the answer names is there, offered as the conversation's version
    expect(turnOf("oc-file").drafted).toEqual([812]);
    expect(recorded("oc-file")).toMatch(/"change":"query_version"/u);
  });

  it("analyses in its workspace: the rows put in, Python and the chart command run, a chart and a file handed over", async () => {
    play([
      { tool: "activate_skill", args: { name: "analyse-table" } },
      { tool: "analysis_table", args: { document: 77, name: "scans" } },
      {
        tool: "bash",
        args: {
          command:
            "chart bar /data/scans.csv --x base --title 'Scans by base' --out /out/scans-by-base.svg && python3 -c \"import csv,statistics as s; r=list(csv.DictReader(open('/data/scans.csv'))); open('/out/median.csv','w').write('median\\n%s\\n' % s.median(int(x['n_slices']) for x in r))\"",
        },
      },
      { text: "The 4 scans have a median of 100 slices; the chart and the table are below." },
    ]);
    const h = init(Nils, { id: "oc-workspace" });
    const reply = await h.read(await h.dispatch("Analyse the scans and chart them by base contrast."));
    // the skill is loaded as well as mounted: activating it gives its instructions, never a miss (2026-10-12)
    expect(text(seen[1])).toMatch(/You compute over the rows of a question the person can already see/u);
    expect(text(seen[1])).toMatch(/## Limits/u);
    expect(reply.text).toMatch(/median of 100 slices/u);
    const chart = reply.data.chart?.at(-1) as { items: { name: string; title: string; media: string }[] };
    expect(chart.items).toEqual([
      expect.objectContaining({ name: "scans-by-base.svg", title: "Scans by base", media: "image/svg+xml" }),
    ]);
    const file = reply.data.file?.at(-1) as { items: { name: string; data: string; rows: number | null }[] };
    expect(file.items).toEqual([
      expect.objectContaining({ name: "median.csv", data: "median\n100.0\n", rows: 1 }),
    ]);
    // the rows went to the workspace, and the model read only the file's name and shape
    const read = JSON.stringify(seen.at(-1));
    expect(read).toContain("/data/scans.csv");
    expect(read).not.toContain("FLAIR,40");
    expect(turnOf("oc-workspace").tools).toEqual(["analysis_table", "bash"]);
  }, 60_000);

  it("proposes an analysis with the engine's own check, and runs nothing", async () => {
    play([
      { tool: "activate_skill", args: { name: "plan-analysis" } },
      {
        tool: "propose_change",
        args: {
          kind: "analysis_plan",
          pipeline: "synthseg",
          params: { robust: true },
          cohorts: ["cohort-d"],
          sessions: "all",
          question: "hippocampal volumes",
          why: "volumes",
          sentence: "Measure the hippocampus with synthseg.",
        },
      },
      {
        text: "I propose synthseg over cohort D: 18 of 20 units are ready; it runs when you approve it.",
      },
    ]);
    const h = init(Nils, { id: "oc-analysis" });
    await h.read(await h.dispatch("What are the hippocampal volumes in cohort D?"));
    const out = JSON.stringify(seen[2].messages.filter((m) => m.role === "toolResult"));
    expect(out).toMatch(/"kind":"analysis_plan"/u);
    expect(out).toMatch(/"pipeline":"synthseg"/u);
    expect(out).toMatch(/"cohorts":\["cohort-d"\]/u);
    expect(out).toMatch(/"sessions":"all"/u);
    const [c] = theChanges().of("oc-analysis");
    expect(c.kind).toBe("analysis_plan");
    expect(c.state).toBe("open");
    expect(c.payload.command).toEqual(["run", "synthseg@2", "--handle", "55", "--param", "robust=true"]);
    // the card names whom the queued run covers and its settings, not only the model's sentence (2026-10-10)
    const card = recorded("oc-analysis");
    expect(card).toMatch(/runs over every session of cohort-d/u);
    expect(card).toMatch(/settings: robust=true/u);
    expect(engine.seen.some((x) => x.method === "POST" && x.path === "/api/jobs")).toBe(false);
    expect(recorded("oc-analysis")).toMatch(/"change":"job_plan"/u);
  }, 60_000);
});

/** The results of the tools the turn called so far, as the model read them. */
const toolResults = (c: Context): string => JSON.stringify(c.messages.filter((m) => m.role === "toolResult"));
/** What the last tool call gave, as the model read it in its next request. */
function lastResult(c: Context): Record<string, unknown> {
  const m = c.messages.filter((x) => x.role === "toolResult").at(-1) as { content?: { text?: string }[] };
  return JSON.parse(m?.content?.[0]?.text ?? "{}") as Record<string, unknown>;
}
/** The jobs one jobs_read call gave. */
const jobsGiven = (c: Context): Record<string, unknown>[] =>
  (lastResult(c).registry_data as { jobs?: Record<string, unknown>[] } | undefined)?.jobs ?? [];

describe("the one agent tells what is true now (2026-10-09)", () => {
  it("reads the newest jobs of every state, the queue's own rows left out, and answers what the last job did", async () => {
    // asked what the last job was, the chat read the open jobs alone and said there were none
    play([
      { tool: "jobs_read", args: {} },
      { text: "The last job was job 103, a classify of study-a; it finished done at 15:01." },
    ]);
    const h = init(Nils, { id: "oc-jobs" });
    const reply = await h.read(await h.dispatch("What is the last job and how did it go?"));
    // the door is asked for every state, and for the open ones
    const asked = engine.seen.filter((x) => x.path.startsWith("/api/jobs?")).map((x) => x.path);
    expect(asked).toEqual(expect.arrayContaining(["/api/jobs?all=1&limit=40", "/api/jobs?limit=40"]));
    // the newest ten, newest first, and the old run still going; no row of the queue's own
    const jobs = jobsGiven(seen[1]);
    expect(jobs.map((j) => j.id)).toEqual([103, 102, 101, 100, 99, 98, 97, 96, 95, 94, 57]);
    expect(jobs.every((j) => !String(j.kind).endsWith("worker"))).toBe(true);
    expect(jobs[0]).toEqual({
      id: 103,
      kind: "classify",
      name: "study-a-2026-10-08",
      state: "done",
      started_at: "2026-10-09 15:01:00",
      finished_at: "2026-10-09 15:01:40",
    });
    // a failed job says why, shortly; one still going has no end yet
    expect(jobs[1]).toMatchObject({ id: 102, state: "failed" });
    expect(String(jobs[1].error)).toMatch(/^the folder study-a\/derivatives\/dcm-anon is gone/u);
    expect(String(jobs[1].error).length).toBeLessThanOrEqual(201);
    expect(jobs[10]).toEqual({
      id: 57,
      kind: "pipeline",
      name: "synthseg over cohort-d",
      state: "running",
      started_at: "2026-10-08 22:00:00",
    });
    // small: no command lines, results or progress, about five hundred tokens in all
    const given = JSON.stringify(lastResult(seen[1]));
    expect(given).not.toMatch(/"args"|"result"|"progress"|"pid"|"host"/u);
    expect(given.length).toBeLessThan(2000);
    // the words are about the jobs, not a question of the data: the answer stands, never sent back to draft one
    const first = appended(seen[0]);
    expect(first).not.toMatch(/find-data skill/u);
    expect(first).toMatch(/the registry's jobs are asked about[^"]*jobs_read/u);
    expect(calls).toBe(2);
    expect(reply.text).toMatch(/job 103/u);
  }, 60_000);

  it("still reads one job whole by its id", async () => {
    play([{ tool: "jobs_read", args: { job: 102 } }, { text: "Job 102 failed: the folder was gone." }]);
    const h = init(Nils, { id: "oc-job-one" });
    await h.read(await h.dispatch("Why did job 102 fail?"));
    expect(engine.seen.some((x) => x.path === "/api/jobs/102")).toBe(true);
    const out = lastResult(seen[1]);
    expect(out).toMatchObject({ job: 102, state: "failed" });
    expect(String(out.error)).toMatch(/^the folder study-a\/derivatives\/dcm-anon is gone/u);
    // the whole job, as the door gave it
    expect(out.registry_data).toMatchObject({
      id: 102,
      kind: "digest",
      args: { queued: ["digest", "--pack", "mri"] },
    });
  }, 60_000);

  it("says why a run failed before any unit ran, and what to do, from the run's own error (2026-10-12)", async () => {
    play([
      { tool: "run_read", args: { run: 2 } },
      {
        text: "Run 2 stopped before any scan was looked at: dcm2niix is not installed. Install it, then run it again.",
      },
    ]);
    const h = init(Nils, { id: "oc-run-stopped" });
    await h.read(await h.dispatch("How did run 2 go?"));
    const out = lastResult(seen[1]);
    // no zeros to read back as "no unit failed" (round 4): the units are said as none tried, and no count is given
    expect(out).toMatchObject({ run: 2, status: "failed" });
    expect(String(out.units)).toMatch(/^none: the run stopped before its first unit/u);
    expect(out.failed_units).toBeUndefined();
    expect(out.failed_by_reason).toBeUndefined();
    expect(String((out.run_failure as { error?: unknown }).error)).toMatch(/dcm2niix is not runnable/u);
    expect(String(out.say)).toMatch(/failed before any unit ran/u);
    expect(String(out.say)).toMatch(/what to do about it, as its error says/u);
    expect(String(out.say)).not.toMatch(/that no unit failed/u);
  }, 60_000);

  it("says which steps have run on a dataset the words name, and what the headers answer until they have", async () => {
    // asked for the T1 scans with contrast, the chat counted the scans whose header weighting reads T1 and called
    // them contrast-enhanced; then the facts said nothing was known of contrast until post-contrast ran, which was
    // false: the sorting marks the scans whose headers say contrast was given
    play([
      {
        text: "12 T1 scans in study-a are marked in their headers as given contrast; there may be more, since post-contrast has not run on it yet.",
      },
    ]);
    const h = init(Nils, { id: "oc-steps" });
    await h.read(await h.dispatch("How many T1 scans with contrast are in study-a?"));
    const first = appended(seen[0]);
    expect(first).toMatch(/they name the dataset study-a \(anonymised\): 63 subjects/u);
    expect(first).toMatch(
      /The steps of study-a: sorted 991 of 1003 scans; body part not run \(from the headers only\); post-contrast not run \(from the headers only\); main scans picked; pictures made\./u,
    );
    expect(first).toMatch(
      /Body part and post-contrast have not run on study-a: a scan's body part is known where the headers name it, not yet elsewhere\. The scans the headers mark as given contrast or as not given are counted, and there may be more of either; whether an unmarked scan was given contrast is not known yet\. Never count another field in their place\./u,
    );
    expect(first).not.toMatch(/whether a scan was given contrast are not known|has no answer for it yet/u);
    // read once, through the seam that reads the datasets
    expect(engine.seen.filter((x) => x.path === "/api/datasets/study-a/summary")).toHaveLength(1);
    expect(
      theLedger()
        .rows("oc-steps")
        .map((r) => r.operation),
    ).toContain("datasets/{name}/summary");
  }, 60_000);

  it("leaves the steps out, and says nothing of it, where the engine has no summary of the dataset", async () => {
    play([{ text: "study-b holds 40 scans from 4 subjects over 8 visits." }]);
    const h = init(Nils, { id: "oc-steps-none" });
    await h.read(await h.dispatch("How many scans are in the dataset study-b?"));
    const first = appended(seen[0]);
    expect(engine.seen.some((x) => x.path === "/api/datasets/study-b/summary")).toBe(true);
    expect(first).toMatch(/they name the dataset study-b \(identified\): 4 subjects, 8 visits, 40 scans/u);
    expect(first).not.toMatch(/steps of study-b|run on study-b|summary|no door|404/u);
    expect(calls).toBe(1);
  }, 60_000);

  it("reads a dataset's steps once a turn: its description in the same turn has them from there", async () => {
    play([
      { tool: "registry_describe", args: { what: "dataset", name: "study-a" } },
      {
        text: "study-a is sorted but for twelve scans; body part and post-contrast have not run on it, so only what the headers say of them is known.",
      },
    ]);
    const before = engine.seen.filter((x) => x.path === "/api/datasets/study-a/summary").length;
    const h = init(Nils, { id: "oc-steps-describe" });
    await h.read(await h.dispatch("What has been done to study-a so far?"));
    const out = toolResults(seen[1]);
    expect(out).toMatch(
      /\\"steps\\":\\"sorted 991 of 1003 scans; body part not run \(from the headers only\); post-contrast not run \(from the headers only\); main scans picked; pictures made\\"/u,
    );
    expect(out).toMatch(
      /\\"known_so_far\\":\\"Body part and post-contrast have not run on study-a: a scan's body part is known where the headers name it, not yet elsewhere\. The scans the headers mark as given contrast or as not given are counted, and there may be more of either; whether an unmarked scan was given contrast is not known yet\./u,
    );
    expect(out).not.toMatch(/not_known|whether a scan was given contrast are not known/u);
    expect(engine.seen.filter((x) => x.path === "/api/datasets/study-a/summary").length).toBe(before + 1);
  }, 60_000);
});

describe("the one agent remembers across conversations (2026-10-12)", () => {
  const who = "alva@n";
  /** A conversation of this person, as the host opens it before its first turn. */
  const conversation = (id: string) => {
    theLineage().open({ id, station: "nils", subject: who, owner: who });
    return init(Nils, { id });
  };

  it("keeps what the person asks it to remember, in the store the Memory page shows", async () => {
    play([
      { tool: "remember", args: { text: "My name is Alva", asked: true } },
      { text: "Kept: your later conversations start with it, and the Memory page shows it." },
    ]);
    const h = conversation("oc-remember");
    const reply = await h.read(
      await h.dispatch("Remember that my name is Alva, so you have it in other chats."),
    );
    expect(reply.text).toMatch(/Kept/u);
    expect(
      theNotes()
        .people(who)
        .map((n) => [n.text, n.source]),
    ).toEqual([["My name is Alva", "said"]]);
    // the desk shows it in the turn, with a way to the Memory page
    expect(recorded("oc-remember")).toMatch(/"kind":"memory","state":"saved","text":"My name is Alva"/u);
    expect(lastResult(seen[1])).toMatchObject({ kept: true, next: expect.stringMatching(/Memory page/u) });
    // the head says what it remembers and how, never that it has no memory
    expect(text(seen[0])).toMatch(/You have a memory across conversations, the person's own/u);
    expect(text(seen[0])).toMatch(/Memory page of the Assistant/u);
    expect(text(seen[0])).not.toMatch(/nowhere to write|cannot write to (my|any) memory/u);
  }, 60_000);

  it("starts a new conversation with what was kept, the install's instructions and the notes of the work", async () => {
    theNotes().writeInstructions("Cohort A means the MS patients scanned from 2019 to 2021.", "admin@n");
    theNotes().add({
      subject: who,
      kind: "correction",
      station: "desk",
      text: "rejected document 9: a count of all stacks",
    });
    play([{ text: "Yes: your name is Alva." }]);
    const h = conversation("oc-remembers");
    await h.read(await h.dispatch("Do you know my name?"));
    const facts = appended(seen[0]);
    expect(facts).toMatch(
      /What you remember across this person's conversations, read when this one started/u,
    );
    expect(facts).toMatch(/\[\d+\] My name is Alva/u);
    expect(facts).toMatch(
      /The install's instructions, from its admin \(version \d+\):\\nCohort A means the MS patients/u,
    );
    expect(facts).toMatch(/rejected document 9: a count of all stacks/u);
    // read once and held: the next turn is told nothing of it again, and a memory kept since does not change it
    theNotes().remember(who, "I count subjects by cohort", "page");
    play([{ text: "Alva." }]);
    await h.read(await h.dispatch("And again?"));
    expect(appended(seen[0])).not.toMatch(/I count subjects by cohort/u);
    expect(JSON.stringify(seen[0].messages.at(-1))).not.toMatch(/What you remember/u);
    // the memories read are marked as used, as the Memory page shows
    expect(
      theNotes()
        .people(who)
        .find((n) => n.text === "My name is Alva")?.used_at,
    ).not.toBeNull();
  }, 60_000);

  it("forgets one by its number, keeps nothing while paused, and refuses a subject's data", async () => {
    const id = theNotes()
      .people(who)
      .find((n) => n.text === "My name is Alva")?.id;
    play([{ tool: "forget", args: { id } }, { text: "Forgotten." }]);
    const h = conversation("oc-forget");
    await h.read(await h.dispatch("Forget my name."));
    expect(
      theNotes()
        .people(who)
        .map((n) => n.text),
    ).not.toContain("My name is Alva");
    expect(recorded("oc-forget")).toMatch(/"kind":"memory","state":"forgotten"/u);
    // a subject code is a person's data: refused, and nothing is kept
    play([
      { tool: "remember", args: { text: "S-0001 is the index case", asked: true } },
      { text: "Not kept." },
    ]);
    const s = conversation("oc-remember-code");
    await s.read(await s.dispatch("Remember that S-0001 is the index case."));
    expect(lastResult(seen[1])).toMatchObject({ refused: true, why: expect.stringMatching(/subject code/u) });
    // paused: the facts say so, and nothing is kept
    theNotes().pause(who, true);
    try {
      play([
        { tool: "remember", args: { text: "I like short answers", asked: true } },
        { text: "Memory is paused." },
      ]);
      const p = conversation("oc-remember-paused");
      await p.read(await p.dispatch("Remember that I like short answers."));
      expect(appended(seen[0])).toMatch(/This person paused memory/u);
      expect(lastResult(seen[1])).toMatchObject({ refused: true, why: expect.stringMatching(/paused/u) });
      expect(
        theNotes()
          .people(who)
          .map((n) => n.text),
      ).not.toContain("I like short answers");
    } finally {
      theNotes().pause(who, false);
    }
  }, 60_000);
});

describe("the one agent counts people once (the membership round, 2026-12-06)", () => {
  it("answers a cohort from its summary line, sends back a table whose groups overlap, and keeps a dataset it showed", async () => {
    // the catalog of an engine that says how the members joined, their tiers and who a cohort shares
    const a = CATALOG.cohorts[0];
    Object.assign(a, {
      joined: [
        { through: "site-1", members: 14 },
        { through: "site-2", members: 10 },
      ],
      tiers: { ids_only: 1, other_data: 3, usable_images: 20 },
      shared: [{ cohort: "ms-cohort-b", members: 4 }],
    });
    CATALOG.epoch = 4;
    try {
      play([{ text: "ms-cohort-a has 24 members: 14 joined through site-1 and 10 through site-2." }]);
      const h = init(Nils, { id: "oc-members" });
      const one = await h.read(
        await h.dispatch("Tell me about ms-cohort-a. How many sites and per each how many subjects"),
      );
      const first = appended(seen[0]);
      expect(first).toMatch(/Cohort ms-cohort-a: 24 members; joined through site-1 14, site-2 10/u);
      expect(first).toMatch(/they name a cohort whose line in the summary says Cohort ms-cohort-a/u);
      expect(first).toMatch(/is answered from that line, with no question drafted/u);
      // answered from the line, with no question drafted: nothing sent it back
      expect(one.text).toMatch(/24 members/u);
      expect(calls).toBe(1);

      // a table per dataset whose groups overlap: an answer without the people once each goes back once
      const table =
        'ast_version: 1\nname: subjects per dataset of ms-cohort-a\nscheme: default\nsets:\n  scope: {grain: cohort, where: [["=", {}, ["field", {}, "name"], "ms-cohort-a"]]}\n  people: {grain: subject, of: scope}\n  stacks: {grain: stack, of: people}\n  per_dataset: {grain: group, group: {of: stacks, by: [["field", {}, "dataset"]]}, bind: {n_subjects: ["distinct", {set: stacks}, ["field", {}, "subject.code"]]}}\nkeep: [per_dataset]\nout: {set: per_dataset, level: aggregate}\n';
      play([
        { tool: "activate_skill", args: { name: "find-data" } },
        { tool: "query_draft", args: { text: table } },
        { text: "site-1 has 14 subjects and study-b 4 (document 817)." },
        {
          text: "15 people in all, each counted once; the groups overlap: site-1 14, study-b 4 (document 817).",
        },
      ]);
      const two = await h.read(await h.dispatch("And how many subjects per dataset?"));
      expect(JSON.stringify(lastResult(seen[2]).preview)).toMatch(
        /15 distinct subjects over all the groups, 18 counted group by group: the groups overlap/u,
      );
      expect(appended(seen[3])).toMatch(
        /its groups overlap: 15 distinct subjects in all, 18 over the groups/u,
      );
      expect(two.text).toMatch(/15 people in all/u);
      expect(calls).toBe(4);
      expect(recorded("oc-members")).toMatch(/"replaced"/u);

      // the next turn names study-b, a dataset row of that table and a cohort's name: the dataset is kept
      const ofDataset =
        'ast_version: 1\nname: study-b with site-1\nscheme: default\nsets:\n  here: {grain: stack, where: [["=", {}, ["field", {}, "dataset"], "study-b"]]}\n  there: {grain: stack, where: [["=", {}, ["field", {}, "dataset"], "site-1"]]}\n  found: {grain: subject, has: [{set: here, min: 1}, {set: there, min: 1}]}\nkeep: [found]\nout: {set: found, level: count}\n';
      play([
        { tool: "query_draft", args: { text: ofDataset } },
        { text: "All 24 subjects of study-b also have files in site-1 (document 812)." },
      ]);
      await h.read(
        await h.dispatch("Aren't study-b and site-1 the same subjects? Why you count them extra?"),
      );
      expect(turnOf("oc-members").readings).toEqual([{ name: "study-b", as: "dataset", kept: true }]);
      expect(appended(seen[0])).toMatch(/The turn before showed study-b as a dataset/u);
      expect(lastResult(seen[1])).toMatchObject({ document: 812 });
    } finally {
      for (const k of ["joined", "tiers", "shared"]) delete (a as Record<string, unknown>)[k];
      CATALOG.epoch = 3;
    }
  }, 60_000);
});
