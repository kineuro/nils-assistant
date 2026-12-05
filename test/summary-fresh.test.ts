// SPDX-License-Identifier: AGPL-3.0-only
// The registry summary as the registry is now (2026-12-05). The summary was
// read once per person and kept for the process's life: two cohorts made
// after a start were missing from it a week later, the search said one of
// them was not there, and "tell me about" a cohort said it had no
// description when its record holds one. The summary is now read again each
// turn and as a conversation opens, made again where the registry's epoch or
// the pack moved, the guide read again only with the pack; a count that moved
// tells the cohort lines again, not the whole summary; and the cohorts door's
// description reaches the chat.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { cohortsApart, factsOf, factsSummary, TOLD_NOTHING } from "../src/one/facts.ts";
import { searchCatalog } from "../src/one/tools.ts";
import { Seam, type Station } from "../src/seam/client.ts";
import { Ledger } from "../src/seam/ledger.ts";
import { cohortsOf } from "../src/stations/pipelines.ts";
import { catalogOf, forgetPrelude, prelude, preludeOf, warmPrelude } from "../src/stations/prelude.ts";

const dir = mkdtempSync(join(tmpdir(), "summary-fresh-"));
const station: Station = {
  id: "nils.ask-help",
  version: "t",
  grant: { guide: { calls: 99 }, catalog: { calls: 99 }, "catalog/{level}": { calls: 99 } },
  ceiling: "operator",
  content: "rows",
  model: "none",
};

interface Engine {
  /** The registry's epoch; absent, the catalog names none. */
  epoch?: number;
  pack: string;
  cohorts: { name: string; members: number; created_at: string }[];
  /** The catalog door answers this status; 200 by default. */
  status?: number;
  /** The levels' second page of fields, read only when the first says there is one. */
  paged?: boolean;
}

/** A seam over an engine the test changes between reads; the paths it was asked, in order. */
function seamOver(engine: Engine) {
  const calls: string[] = [];
  const seam = new Seam({
    engine: "http://engine.test",
    station,
    conversation: `fresh-${Math.random().toString(36).slice(2)}`,
    token: () => null,
    authOff: () => true,
    ledger: new Ledger(join(dir, `seam-${Math.random().toString(36).slice(2)}.sqlite`)),
    fetch: (async (url: string | URL) => {
      const u = new URL(String(url));
      calls.push(`${u.pathname}${u.search}`);
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      if (u.pathname === "/api/ask/catalog") {
        if (engine.status && engine.status !== 200) return json(engine.status, { error: "down" });
        return json(200, {
          ...(engine.epoch === undefined ? {} : { epoch: engine.epoch }),
          pack: { name: "mri", version: engine.pack },
          levels: [
            {
              level: "stack",
              fields: [{ path: "dataset", type: "text", class: "plain" }],
              ...(engine.paged ? { next: "dataset" } : {}),
            },
          ],
          cohorts: engine.cohorts,
        });
      }
      if (u.pathname === "/api/ask/catalog/stack")
        return json(200, { fields: [{ path: "series_time", type: "text", class: "plain" }], next: null });
      if (u.pathname === "/api/ask/guide")
        return json(200, { grounding: [`the guide of pack ${engine.pack}`] });
      return json(404, {});
    }) as typeof fetch,
  });
  return { seam, calls };
}

const ctx = { toolCallId: "t", phase: "turn" };
const MADE = "2026-11-29T10:00:00Z";

describe("the registry summary", () => {
  beforeEach(() => forgetPrelude());

  it("is kept between reads that are not fresh, with no call", async () => {
    const engine: Engine = {
      epoch: 1,
      pack: "1.5.3",
      cohorts: [{ name: "iaid", members: 10, created_at: MADE }],
    };
    const { seam, calls } = seamOver(engine);
    const first = await prelude(seam, "p1", ctx);
    expect(first).toContain("iaid (10 members)");
    expect(first).toContain("the guide of pack 1.5.3");
    expect(calls.sort()).toEqual(["/api/ask/catalog", "/api/ask/guide"]);
    calls.length = 0;
    engine.cohorts.push({ name: "kipro", members: 3, created_at: "2026-12-05T15:18:54Z" });
    engine.epoch = 2;
    expect(await prelude(seam, "p1", ctx)).toBe(first);
    expect(calls).toEqual([]);
  });

  it("read fresh at the same epoch and pack costs one call of the catalog and gives the same text", async () => {
    const engine: Engine = {
      epoch: 1,
      pack: "1.5.3",
      cohorts: [{ name: "iaid", members: 10, created_at: MADE }],
      paged: true,
    };
    const { seam, calls } = seamOver(engine);
    const first = await prelude(seam, "p1", ctx);
    expect(first).toContain("series_time");
    calls.length = 0;
    expect(await prelude(seam, "p1", ctx, { fresh: true })).toBe(first);
    expect(calls).toEqual(["/api/ask/catalog"]);
  });

  it("read fresh after the registry moved has a cohort made since, in the text, the catalog and the search", async () => {
    const engine: Engine = {
      epoch: 1,
      pack: "1.5.3",
      cohorts: [{ name: "iaid", members: 10, created_at: MADE }],
    };
    const { seam, calls } = seamOver(engine);
    await prelude(seam, "p1", ctx);
    expect(searchCatalog(catalogOf("p1"), "kipro cohort")).toEqual([]);
    engine.cohorts.push({ name: "kipro", members: 3, created_at: "2026-12-05T15:18:54Z" });
    engine.epoch = 2;
    calls.length = 0;
    const now = await prelude(seam, "p1", ctx, { fresh: true });
    expect(now).toContain("kipro (3 members)");
    expect(preludeOf("p1")).toBe(now);
    expect(catalogOf("p1")?.cohorts?.map((c) => c.name)).toEqual(["iaid", "kipro"]);
    expect(searchCatalog(catalogOf("p1"), "kipro cohort").join("\n")).toContain("cohort kipro");
    // the guide moves with the pack only: not read again
    expect(calls).toEqual(["/api/ask/catalog"]);
    expect(now).toContain("the guide of pack 1.5.3");
  });

  it("reads the guide again when the pack moved", async () => {
    const engine: Engine = { epoch: 1, pack: "1.5.3", cohorts: [] };
    const { seam, calls } = seamOver(engine);
    await prelude(seam, "p1", ctx);
    engine.pack = "1.5.4";
    calls.length = 0;
    const now = await prelude(seam, "p1", ctx, { fresh: true });
    expect(calls.sort()).toEqual(["/api/ask/catalog", "/api/ask/guide"]);
    expect(now).toContain("the guide of pack 1.5.4");
    expect(now).not.toContain("1.5.3");
  });

  it("keeps the last one read when a fresh read fails", async () => {
    const engine: Engine = {
      epoch: 1,
      pack: "1.5.3",
      cohorts: [{ name: "iaid", members: 10, created_at: MADE }],
    };
    const { seam } = seamOver(engine);
    const first = await prelude(seam, "p1", ctx);
    engine.status = 503;
    engine.epoch = 2;
    expect(await prelude(seam, "p1", ctx, { fresh: true })).toBe(first);
    expect(catalogOf("p1")?.epoch).toBe(1);
  });

  it("is kept per person: one person's fresh read leaves another's as it was", async () => {
    const engine: Engine = {
      epoch: 1,
      pack: "1.5.3",
      cohorts: [{ name: "iaid", members: 10, created_at: MADE }],
    };
    const { seam } = seamOver(engine);
    await prelude(seam, "p1", ctx);
    await prelude(seam, "p2", ctx);
    engine.cohorts.push({ name: "kipro", members: 3, created_at: MADE });
    engine.epoch = 2;
    await prelude(seam, "p1", ctx, { fresh: true });
    expect(preludeOf("p1")).toContain("kipro");
    expect(preludeOf("p2")).not.toContain("kipro");
  });

  it("is warmed as a conversation opens, read again where one was kept", async () => {
    const engine: Engine = {
      epoch: 1,
      pack: "1.5.3",
      cohorts: [{ name: "iaid", members: 10, created_at: MADE }],
    };
    const { seam } = seamOver(engine);
    await warmPrelude(seam, "p1");
    expect(preludeOf("p1")).toContain("iaid");
    engine.cohorts.push({ name: "multiple_ms", members: 5, created_at: "2026-12-04T09:23:14Z" });
    engine.epoch = 2;
    await warmPrelude(seam, "p1");
    expect(preludeOf("p1")).toContain("multiple_ms (5 members)");
  });

  it("keeps the text told before when only the epoch moved, and the new catalog under it", async () => {
    const engine: Engine = {
      epoch: 1,
      pack: "1.5.3",
      cohorts: [{ name: "iaid", members: 10, created_at: MADE }],
    };
    const { seam } = seamOver(engine);
    const first = await prelude(seam, "p1", ctx);
    engine.epoch = 2;
    expect(await prelude(seam, "p1", ctx, { fresh: true })).toBe(first);
    expect(catalogOf("p1")?.epoch).toBe(2);
    // and a change after it is still seen
    engine.epoch = 3;
    engine.cohorts[0] = { name: "iaid", members: 11, created_at: MADE };
    expect(await prelude(seam, "p1", ctx, { fresh: true })).toContain("iaid (11 members)");
  });

  it("is made again when the catalog names no epoch", async () => {
    const engine: Engine = { pack: "1.5.3", cohorts: [{ name: "iaid", members: 10, created_at: MADE }] };
    const { seam } = seamOver(engine);
    await prelude(seam, "p1", ctx);
    engine.cohorts.push({ name: "kipro", members: 3, created_at: MADE });
    expect(await prelude(seam, "p1", ctx, { fresh: true })).toContain("kipro (3 members)");
  });

  it("leaves no rejection unhandled when the catalog's read throws on a first read", async () => {
    let guideRejected = false;
    const seam = {
      call: async (c: { path: string }) => {
        if (c.path === "/api/ask/guide") {
          await new Promise((r) => setTimeout(r, 20));
          guideRejected = true;
          throw new Error("the guide's read broke");
        }
        throw new Error("the catalog's read broke");
      },
    } as unknown as Seam;
    await expect(prelude(seam, "p1", ctx)).rejects.toThrow("the catalog's read broke");
    // the guide's read, started beside it, ends after: its failure is kept as no guide, never left unhandled
    await new Promise((r) => setTimeout(r, 60));
    expect(guideRejected).toBe(true);
    expect(preludeOf("p1")).toBeNull();
  });
});

describe("the summary in the turn's facts", () => {
  const summaryOf = (cohorts: { name: string; members: number }[], extra = "") =>
    factsSummary(
      [
        "## The registry (pack mri 1.5.3, epoch 7)",
        "Fields per level:",
        `- stack: dataset${extra}`,
        `Cohorts (by name): ${cohorts.map((c) => `${c.name} (${c.members} members)`).join(", ")}`,
        `Cohorts in the order they were made: ${cohorts.map((c) => `${c.name} (made 2026-12-01 10:00:00)`).join(", ")}`,
      ].join("\n"),
    );
  const turn = (told: typeof TOLD_NOTHING, summary: string) =>
    factsOf({ told, summary, grants: "You may read.", hint: "hint", document: null });

  it("tells the summary whole, then nothing while it stands", () => {
    const s = summaryOf([{ name: "iaid", members: 10 }]);
    const one = turn(TOLD_NOTHING, s);
    expect(one.text).toContain("## What the registry holds");
    expect(one.text).toContain("iaid (10 members)");
    const two = turn(one.told, s);
    expect(two.text).not.toContain("What the registry holds");
    expect(two.text).not.toContain("Cohorts");
  });

  it("tells only the cohort lines again when a cohort grew or one was made", () => {
    const one = turn(TOLD_NOTHING, summaryOf([{ name: "iaid", members: 10 }]));
    const grew = turn(one.told, summaryOf([{ name: "iaid", members: 11 }]));
    expect(grew.text).not.toContain("What the registry holds");
    expect(grew.text).toContain("The registry's cohorts now");
    expect(grew.text).toContain("iaid (11 members)");
    const made = turn(
      grew.told,
      summaryOf([
        { name: "iaid", members: 11 },
        { name: "kipro", members: 146 },
      ]),
    );
    expect(made.text).toContain("kipro (146 members)");
    expect(made.text).not.toContain("What the registry holds");
    expect(
      turn(
        made.told,
        summaryOf([
          { name: "iaid", members: 11 },
          { name: "kipro", members: 146 },
        ]),
      ).text,
    ).not.toContain("Cohorts");
  });

  it("tells the summary whole again when anything but the cohorts moved, with the epoch alone moving nothing", () => {
    const s = summaryOf([{ name: "iaid", members: 10 }]);
    const one = turn(TOLD_NOTHING, s);
    expect(turn(one.told, s.replace("epoch 7", "epoch 8")).text).not.toContain("What the registry holds");
    const moved = turn(one.told, summaryOf([{ name: "iaid", members: 10 }], ", series_time"));
    expect(moved.text).toContain("## What the registry holds");
    expect(moved.text).toContain("series_time");
  });

  it("tells a conversation from before the cohorts were told apart the summary whole once", () => {
    const s = summaryOf([{ name: "iaid", members: 10 }]);
    const before = { summary: "an older hash", grants: null, datasets: null, memory: null };
    const one = turn(before, s);
    expect(one.text).toContain("## What the registry holds");
    expect(turn(one.told, s).text).not.toContain("Cohorts");
  });

  it("are told apart by their two lines", () => {
    const { rest, cohorts } = cohortsApart(summaryOf([{ name: "iaid", members: 10 }]));
    expect(cohorts.split("\n")).toHaveLength(2);
    expect(rest).not.toContain("Cohorts");
    expect(rest).toContain("stack: dataset");
  });
});

describe("a cohort as the cohorts door gives it", () => {
  it("keeps its description, and says none where it has none", () => {
    const listed = cohortsOf([
      {
        name: "kipro",
        subjects: 146,
        sessions: 1304,
        created_at: "2026-12-05T15:18:54Z",
        description: " KI prospective MS study ",
      },
      { name: "ctrl", subjects: 78, sessions: 103, created_at: MADE, description: "" },
    ]);
    expect(listed[0]?.description).toBe("KI prospective MS study");
    expect(listed[1]).not.toHaveProperty("description");
  });
});
