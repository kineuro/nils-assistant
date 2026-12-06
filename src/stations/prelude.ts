// SPDX-License-Identifier: AGPL-3.0-only
// The general context a station carries into every turn (Wave 4c §9.11,
// as reworked for the local model): what the registry holds, rendered
// compactly from the engine's own catalog and guide, so the model reads
// the names that exist instead of paging for them. Fetched through the
// seam under the person's own token, once per epoch and subject, and
// cached in the process; never a row, never a value of a quasi-identifying
// field, only the catalog's own enumerations.

import type { Seam } from "../seam/client.ts";

interface Field {
  path: string;
  type: string;
  class: string;
  dated?: boolean;
  description?: string;
  /** The values a categorical field holds, where the catalog lists them (the acquisition family of a stack). */
  values?: string[];
}
interface Level {
  level: string;
  fields: Field[];
  /** Where the engine paged the level's fields: the path the next page begins after; absent or null once every field is here. */
  next?: string | null;
  /** How many fields the level has in all, as the engine counts them. */
  total?: number;
}
/**
 * One value of an axis as the catalog lists it. What it means (`description`), the other words a person knows it by
 * (`terms`), and its place under a coarser axis (`within`) or over a finer one (`covers`) are served since the
 * engine's catalog of 2026-11; each is absent where the pack says nothing, and on an older engine.
 */
export interface AxisValue {
  id: string;
  label?: string;
  /** The names the value had before, which a document may still write. */
  aliases?: string[];
  /** What a row stores, where it is not the label. */
  stored?: string;
  description?: string;
  terms?: string[];
  /** On a coarse axis: the values of the finer axis this value covers. */
  covers?: string[];
  /** On a finer axis: the coarser value that covers this one, the wider choice. */
  within?: { axis: string; value: string }[];
  /**
   * On a finer axis: the wider value the registry reads this one as when a clause names it alone (a lone
   * `body_part = brain` is read as `body_region = head`). How it is kept alone is said by the registry's reading of
   * a draft, never by the summary or the search.
   */
  read_as?: { axis: string; value: string };
}
export interface Axis {
  name: string;
  multi?: boolean;
  /** The finer axis this axis is the coarse form of. */
  coarse_of?: string;
  /**
   * The values a question counts unless it names others: the registry adds them to a stack set that keeps no
   * clause on this axis (the kinds of scan, on the disposition axis) and says so in a reading.
   */
  ask_default?: string[];
  values: AxisValue[];
}
/**
 * One acquisition family as the pack files it and the catalog serves it (2026-11-28): what one acquisition of the
 * family leaves in a session, each image with the clauses that find it, worked examples, and what the header text
 * tells where the axes do not split. Every part is the pack's; the assistant writes none of it.
 */
export interface Family {
  family: string;
  label?: string;
  /** The words a person uses for it. */
  terms?: string[];
  summary?: string;
  products?: {
    id: string;
    what?: string;
    /** True where the scanner acquired it; false where it is computed or made from others. */
    acquired?: boolean;
    /** The clauses that find it, as a document writes them; all must hold. */
    where?: unknown[];
    note?: string;
  }[];
  /** Worked examples: the words, and the sets of a document as text. */
  ask?: { words?: string; sets?: string; note?: string }[];
  raw?: { field: string; what?: string }[];
}
export interface Catalog {
  epoch?: number;
  pack?: { name?: string; version?: string };
  grains?: { grain: string; key?: string; day?: string | null; carries?: string[] }[];
  edges?: { from: string; to: string; cardinality?: string; standing?: string[] }[];
  levels?: Level[];
  axes?: Axis[];
  /** The acquisition families the pack files, in the order of their ids; absent where the pack has none. */
  families?: Family[];
  kinds?: {
    name: string;
    category?: string;
    value_type?: string | null;
    unit?: string | null;
    precision?: string;
  }[];
  diseases?: { name: string; courses?: string[] }[];
  namespaces?: string[];
  /** The ID types an answer may name, the values of the subject field `id_types` (the membership round, 2026-12-06). */
  id_types?: string[];
  /** Since the engine's catalog of 2026-10-12, when each was made (`YYYY-MM-DDTHH:MM:SSZ`). */
  cohorts?: CatalogCohort[];
  /**
   * Wave 7a: the datasets in force, by name, that the ask's `dataset` field compares with; since the membership
   * round (2026-12-06) an engine may give each as a record with the distinct subjects whose files it holds.
   */
  datasets?: (string | { name: string; subjects?: number })[];
  /** The registry's distinct subjects in all, each person once, and their tiers (the membership round, 2026-12-06). */
  subjects?: { distinct?: number; tiers?: Tiers };
  schemes?: { name: string; digest?: string; window_days?: number; anchor?: string }[];
  roles?: string[];
  pick_models?: string[];
  derived?: { name: string; grain: string; params?: [string, string][]; description?: string }[];
  presets?: { name: string; days: number }[];
  functions?: Record<string, string[]>;
  comparability_levels?: { name: string; description?: string }[];
}

/** How many subjects hold only IDs, other data only, or a usable image (the engine's `data_tier`). */
export interface Tiers {
  ids_only?: number;
  other_data?: number;
  usable_images?: number;
}

/**
 * A cohort as the catalog gives it. Since the membership round (2026-12-06) also how its members joined (one row a
 * dataset whose bring-in added them, or `by_hand`), their tiers, and how many of them are members of each other
 * cohort; each absent on an older engine.
 */
export interface CatalogCohort {
  name: string;
  owner?: string;
  members?: number;
  created_at?: string;
  /** `through` is null for a bring-in whose dataset the registry no longer holds. */
  joined?: { through: string | null; members: number; reason?: string }[];
  tiers?: Tiers;
  shared?: { cohort: string; members: number }[];
}

export interface Guide {
  grounding?: string[];
  examples?: { question: string; document: unknown; note?: string }[];
  schema_digest?: string;
}

const HIDE = new Set(["id"]);

/** One level as one line per field, the technical ids left out, a quasi-identifying class marked; the fields a page left unread counted. */
function renderLevel(l: Level): string {
  const fields = l.fields
    .filter((f) => !HIDE.has(f.path))
    .map(
      (f) =>
        `${f.path} (${f.type}${f.class === "quasi_identifying" ? ", quasi-identifying" : ""}${f.dated ? ", dated" : ""})`,
    )
    .join(", ");
  const unread = l.next ? Math.max(0, (l.total ?? 0) - l.fields.length) : 0;
  return `- ${l.level}: ${fields}${unread > 0 ? `; and ${unread} more not listed here, found by their names` : ""}`;
}

/** The most pages of one level's fields the prelude reads after the first: 8 KB a page, far more than any level holds. */
export const LEVEL_PAGES = 20;

/**
 * Every field of every level (2026-10-12). The catalog door answers each level's fields in pages of 8 KB and names
 * the path the next page begins after; the level's own door answers the rest with `?after=`. Only the first page
 * was read, so a stack's fields stopped at `kvp` (its slice thickness, repetition time and series description
 * among those left out) and the chat said its list was cut off. A page that cannot be read leaves the level as far
 * as it got, with where it stopped and how many it has, and the rendering counts what is missing.
 */
export async function wholeLevels(
  seam: Seam,
  levels: readonly Level[],
  ctx: { toolCallId: string; phase: string },
): Promise<Level[]> {
  return Promise.all(
    levels.map(async (l) => {
      const fields = [...l.fields];
      let next = l.next ?? null;
      for (let page = 1; next && page <= LEVEL_PAGES; page++) {
        const a = await seam.call({
          method: "GET",
          path: `/api/ask/catalog/${encodeURIComponent(l.level)}?after=${encodeURIComponent(next)}`,
          toolCallId: `${ctx.toolCallId}-catalog-${l.level}-${page}`,
          phase: ctx.phase,
        });
        if (a.kind !== "ok") break;
        const body = (a.body ?? {}) as { fields?: Field[]; next?: string | null };
        const more = (body.fields ?? []).filter((f) => !fields.some((x) => x.path === f.path));
        // a page that brings nothing new would be read again and again
        if (more.length === 0) break;
        fields.push(...more);
        next = body.next ?? null;
      }
      return next
        ? { level: l.level, fields, next, total: l.total ?? fields.length }
        : { level: l.level, fields };
    }),
  );
}

/** A cohort's made date as a person reads it, UTC to the second: `2026-10-12 08:01:02`; null when not given. */
export function madeOn(at: unknown): string | null {
  if (typeof at !== "string" || !at.trim()) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})/u.exec(at.trim());
  return m ? `${m[1]} ${m[2]}` : at.trim();
}

/** The cohorts that say when they were made, oldest first (a tie keeps the catalog's order). */
export function cohortsByMade(
  cohorts: readonly { name: string; created_at?: string }[],
): { name: string; made: string }[] {
  return cohorts
    .map((x, i) => ({ name: x.name, made: madeOn(x.created_at), i }))
    .filter((x): x is { name: string; made: string; i: number } => x.made !== null)
    .sort((a, b) => (a.made < b.made ? -1 : a.made > b.made ? 1 : a.i - b.i))
    .map(({ name, made }) => ({ name, made }));
}

// ------------------------------------------------------------------ who belongs (the membership round, 2026-12-06)

const countOf = (x: unknown): number | null =>
  typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.trunc(x) : null;
const wordOf = (x: unknown): string | null =>
  typeof x === "string" && x.trim() ? x.replace(/\s+/gu, " ").trim() : null;
const isRec = (x: unknown): x is Record<string, unknown> =>
  Boolean(x) && typeof x === "object" && !Array.isArray(x);

/** The most characters of a hand-added membership's reason the summary carries. */
export const REASON_CHARS = 60;

/** The tiers in plain words, the usable images first; null where the catalog gives none. */
export function tiersText(t: unknown): string | null {
  if (!isRec(t)) return null;
  const parts = (
    [
      ["usable_images", "with usable images"],
      ["other_data", "with other data only"],
      ["ids_only", "with IDs only"],
    ] as const
  ).flatMap(([k, words]) => {
    const n = countOf(t[k]);
    return n === null ? [] : [`${n} ${words}`];
  });
  return parts.length ? parts.join(", ") : null;
}

/**
 * What the catalog says of a cohort's members beyond their number, in a few words: how they joined (the dataset
 * that brought each in, or by hand, with its reason), their tiers, and how many are members of each other cohort;
 * null where it says none of it (an engine from before the membership round). Read leniently: a row that is not
 * what the contract says is left out, never a crash.
 */
export function membershipText(c: CatalogCohort): string | null {
  const joined = (Array.isArray(c.joined) ? c.joined : []).flatMap((j: unknown) => {
    if (!isRec(j)) return [];
    // a bring-in whose dataset is gone has no name, and its members still count
    const through = j.through === null ? "a dataset now gone" : wordOf(j.through);
    const n = countOf(j.members);
    if (through === null || n === null) return [];
    const reason = wordOf(j.reason)?.replace(/;/gu, ",") ?? null;
    const why = reason
      ? ` (${reason.length > REASON_CHARS ? `${reason.slice(0, REASON_CHARS).trimEnd()}…` : reason})`
      : "";
    return [`${through === "by_hand" ? "by hand" : through} ${n}${why}`];
  });
  const shared = (Array.isArray(c.shared) ? c.shared : []).flatMap((s: unknown) => {
    if (!isRec(s)) return [];
    const other = wordOf(s.cohort);
    const n = countOf(s.members);
    return other === null || n === null || n === 0 ? [] : [`${other} ${n}`];
  });
  const tiers = tiersText(c.tiers);
  const parts = [
    joined.length ? `joined through ${joined.join(", ")}` : null,
    tiers,
    shared.length ? `members also in ${shared.join(", ")}` : null,
  ].filter((x): x is string => x !== null);
  return parts.length ? parts.join("; ") : null;
}

/** What the cohort lines of the summary say once, above them, when the catalog says how members joined. */
export const COHORTS_HEAD =
  "Cohorts, one line each (who belongs: a member is one subject, counted once; joined through is the dataset that brought the member in, a site's bring-in, or by hand; a dataset is where files came from and may hold copies of other cohorts' members' files):";

/** One cohort in a line of the summary: its members, how they joined, their tiers, and who it shares. */
export function cohortLine(c: CatalogCohort): string {
  const more = membershipText(c);
  return `Cohort ${c.name}: ${c.members ?? "?"} members${more ? `; ${more}` : ""}`;
}

/** The registry's distinct subjects in all with their tiers, in a line; null where the catalog does not give them. */
export function peopleLine(s: Catalog["subjects"]): string | null {
  const n = isRec(s) ? countOf(s.distinct) : null;
  if (n === null) return null;
  const tiers = tiersText(s?.tiers);
  return `Subjects in the registry in all, each counted once whatever cohorts they are in: ${n}${tiers ? `; ${tiers}` : ""}`;
}

/** A dataset's name as the catalog lists it: a name, or a record with one. */
export function catalogDatasetName(d: unknown): string | null {
  return wordOf(isRec(d) ? d.name : d);
}

/**
 * A derived field as a document writes it, with the options the catalog lists at their defaults:
 * `["derived", {level: loose}, "signature"]`. A search once answered "derived signature (stack)" and the chat
 * spent several more looking for how to say it (2026-11-13).
 */
export function derivedRef(d: { name: string; params?: [string, string][] }): string {
  const opts = (d.params ?? []).map(([k, v]) => `${k}: ${v === "" ? `"<${k}>"` : v}`).join(", ");
  return `["derived", {${opts}}, "${d.name}"]`;
}

/** The most characters of a value's description the summary carries; a search gives it whole. */
export const MEANING_CHARS = 320;

const listed = (xs: readonly string[]): string => xs.join(", ");

/** A value's place beside another axis, in a few words: what it covers of the finer one, or the wider value it is within. */
export function kinOf(v: AxisValue, finer?: string): string {
  const covers = (v.covers ?? []).filter((x) => typeof x === "string");
  const within = (v.within ?? []).filter(
    (w) => w && typeof w.axis === "string" && typeof w.value === "string",
  );
  const parts: string[] = [];
  if (covers.length) parts.push(`covers ${finer ? `${finer} ` : ""}${listed(covers)}`);
  if (within.length) parts.push(`within ${within.map((w) => `${w.axis} ${w.value}`).join(" and ")}`);
  return parts.join("; ");
}

/** One family in a line of the summary: its id, its label and the words a person uses for it. */
export function familyLine(f: Family): string {
  const terms = (f.terms ?? []).filter((t) => typeof t === "string");
  return `${f.family}: ${f.label ?? f.family}${terms.length ? `; words: ${terms.join(", ")}` : ""}`;
}

/** The wider value a fine value is read as when it is written alone, where the catalog says one; null otherwise. */
export function readAsOf(v: AxisValue): { axis: string; value: string } | null {
  const r = v.read_as;
  return r &&
    typeof r === "object" &&
    typeof r.axis === "string" &&
    typeof r.value === "string" &&
    r.axis &&
    r.value
    ? { axis: r.axis, value: r.value }
    : null;
}

/**
 * One axis as the summary carries it: the line of its values as before, and under it one line for each value the
 * catalog says something of, its meaning and its place under a wider value or over finer ones. A person's "brain"
 * was once written as the fine value of that name, where the region was meant, because the summary listed bare
 * names. Only what the catalog gives is written: a value with no description and no relation gets no
 * line, the words a person knows a value by stay with the search, and a catalog without these fields reads as before.
 *
 * A fine value the registry reads as its wider one when it is written alone (`read_as`) says so in a few words on
 * its line, and gets a line for that even where it has no description. How it is kept alone is not said: a chat
 * that read the option here wrote it in its first draft, where the wider value was meant.
 */
export function renderAxis(a: Axis, all: readonly Axis[] = []): string[] {
  const coarser = all.filter((x) => x.coarse_of === a.name).map((x) => x.name);
  const counted = (a.ask_default ?? []).filter((x) => typeof x === "string");
  const notes = [
    a.multi ? "multi-valued, use has" : "",
    counted.length ? `a question counts ${counted.join(", ")} unless it names others` : "",
    a.coarse_of
      ? `the coarse form of ${a.coarse_of}, each value covering the ${a.coarse_of} values on its line below`
      : "",
    coarser.length ? `the fine form of ${coarser.join(" and ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  const out = [`- ${a.name}${notes ? ` (${notes})` : ""}: ${a.values.map((v) => v.id).join(", ")}`];
  for (const v of a.values) {
    const means = typeof v.description === "string" ? v.description.replace(/\s+/gu, " ").trim() : "";
    // a coarse value that covers only its namesake says nothing the name does not
    const own = (v.covers ?? []).length === 1 && v.covers?.[0] === v.id;
    const kin = own ? "" : kinOf(v, a.coarse_of);
    const wider = readAsOf(v);
    // on the finer axis the relation is told once, by the coarse value's line: a value with no meaning gets none
    if (!means && !(kin && (v.covers ?? []).length) && !wider) continue;
    const text = means.length > MEANING_CHARS ? `${means.slice(0, MEANING_CHARS).trimEnd()}…` : means;
    const about = [kin, wider ? `alone read as ${wider.axis} = ${wider.value}` : ""]
      .filter(Boolean)
      .join("; ");
    out.push(`  - ${v.id}${about ? ` (${about})` : ""}${text ? `: ${text}` : ""}`);
  }
  return out;
}

/** The catalog as text a small model reads once: grains and how they nest, the fields per level, the axes and their values, the kinds, the cohorts, the schemes, the derived fields, the functions. */
export function renderCatalog(c: Catalog): string {
  const out: string[] = [];
  out.push(`## The registry (pack ${c.pack?.name ?? "?"} ${c.pack?.version ?? ""}, epoch ${c.epoch ?? "?"})`);
  if (c.edges?.length) {
    out.push("Grains and how a set draws from another (`of`):");
    for (const e of c.edges)
      out.push(
        `- ${e.from} -> ${e.to}${e.cardinality ? ` (${e.cardinality})` : ""}${e.standing?.length ? `; standing: ${e.standing.join("; ")}` : ""}`,
      );
    out.push("Also `group` (rows grouped by clauses, with `bind` aggregates) and `pair`.");
  }
  if (c.levels?.length) {
    out.push(
      'Fields per level (`["field", {}, "<path>"]`; a parent\'s field is reached as `<parent>.<path>`, for example `subject.code` from a session or a stack, `session.first` from a stack):',
    );
    for (const l of c.levels) if (l.fields.length) out.push(renderLevel(l));
  }
  if (c.axes?.length) {
    out.push(
      'Axes of a stack (`["axis", {}, "<name>"]`; compare with `=`, or `has` for a multi-valued axis) and their values:',
    );
    for (const a of c.axes) out.push(...renderAxis(a, c.axes));
  }
  const families = (c.families ?? []).filter((f) => f && typeof f.family === "string");
  if (families.length) {
    // one line a family, its images left to the search: the summary names what there is to look up
    out.push(
      "Families of images (what one acquisition of a kind leaves in a session; registry_search with one of a family's words gives it whole, each image with the clauses that find it):",
    );
    for (const f of families) out.push(`- ${familyLine(f)}`);
  }
  if (c.derived?.length) {
    out.push('Derived fields (`["derived", {}, "<name>"]`; one that takes options is written with them):');
    out.push(
      c.derived
        .map(
          (d) =>
            `${d.name} (${d.grain}${d.description ? `: ${d.description}` : ""}${d.params?.length ? `; written \`${derivedRef(d)}\`` : ""})`,
        )
        .join("; "),
    );
  }
  if (c.comparability_levels?.length)
    out.push(
      `Comparability levels (the \`level\` of the derived field signature; two stacks have the same protocol at a level when their signatures are equal): ${c.comparability_levels.map((l) => `${l.name}${l.description ? ` (${l.description})` : ""}`).join("; ")}`,
    );
  if (c.kinds?.length) {
    out.push('Event kinds (`["=", {}, ["field", {}, "kind"], "<name>"]` on a set at grain event):');
    out.push(
      c.kinds
        .map((k) => `${k.name}${k.value_type ? ` (${k.value_type}${k.unit ? ` in ${k.unit}` : ""})` : ""}`)
        .join(", "),
    );
  }
  if (c.diseases?.length)
    out.push(
      `Diseases and courses: ${c.diseases.map((d) => `${d.name} [${(d.courses ?? []).join(", ")}]`).join("; ")}`,
    );
  if (c.cohorts?.length) {
    // how the members joined, their tiers and who a cohort shares: a line each, where the catalog says it
    // (2026-12-06: a per-site count grouped the scans by dataset and lost the members with no usable image)
    if (c.cohorts.some((x) => membershipText(x) !== null)) {
      out.push(COHORTS_HEAD);
      for (const x of c.cohorts) out.push(cohortLine(x));
    } else
      out.push(
        `Cohorts (by name): ${c.cohorts.map((x) => `${x.name} (${x.members ?? "?"} members)`).join(", ")}`,
      );
    // when each was made (round 4, 2026-10-12): "which cohort was made third" had no list to read
    const made = cohortsByMade(c.cohorts);
    if (made.length)
      out.push(
        `Cohorts in the order they were made: ${made.map((x) => `${x.name} (made ${x.made})`).join(", ")}`,
      );
  }
  const people = peopleLine(c.subjects);
  if (people) out.push(people);
  if (c.schemes?.length)
    out.push(`Session schemes: ${c.schemes.map((s) => s.name).join(", ")} (write \`scheme: default\`)`);
  if (c.roles?.length)
    out.push(
      `Roles a pick may name: ${c.roles.join(", ")}; pick models: ${(c.pick_models ?? []).join(", ")}`,
    );
  // the ID types an answer may name, where the catalog lists them: the namespaces and the registry's own
  if (c.id_types?.length)
    out.push(`ID types a subject may hold (the values of the field id_types): ${c.id_types.join(", ")}`);
  else if (c.namespaces?.length) out.push(`Identifier namespaces: ${c.namespaces.join(", ")}`);
  if (c.presets?.length)
    out.push(`Window presets: ${c.presets.map((p) => `${p.name} = ${p.days} days`).join(", ")}`);
  if (c.functions) {
    out.push("Functions, by family:");
    for (const [family, names] of Object.entries(c.functions)) out.push(`- ${family}: ${names.join(", ")}`);
  }
  return out.join("\n");
}

/** The guide's grounding lines, as they are. */
export function renderGuide(g: Guide): string {
  const lines = (g.grounding ?? []).map((l) => `- ${l}`);
  return lines.length ? `## The engine's grounding\n${lines.join("\n")}` : "";
}

/** A person's prelude as read last: its text, the catalog it was rendered from, the guide's text, and what they were read at. */
interface Held {
  text: string;
  catalog: Catalog;
  /** The guide as rendered; null where the guide door did not answer. */
  guide: string | null;
  /** The registry's epoch and the pack the catalog was read at (`markOf`). */
  mark: string;
  /** The pack the guide was read with (`packOf`). */
  pack: string;
}

const cache = new Map<string, Held>();

/** The pack a catalog serves; the guide's grounding moves with it, never with the data. */
const packOf = (c: Catalog): string => `${c.pack?.name ?? ""}@${c.pack?.version ?? ""}`;

/** What a catalog was read at: the registry's epoch, which moves with every change of its data, and the pack it serves. */
const markOf = (c: Catalog): string => `${c.epoch ?? "?"}|${packOf(c)}`;

/** The catalog the prelude fetched for a person, when it did; a tool answers an axis's values from it. */
export function catalogOf(key: string): Catalog | null {
  return cache.get(key)?.catalog ?? null;
}

/** The prelude text already fetched for a person, when it was: a render reads it without a call, so it can sit in the instructions and stay the same across turns and conversations. */
export function preludeOf(key: string): string | null {
  return cache.get(key)?.text ?? null;
}

/** The guide as rendered; null where its door did not answer. Never rejects: on a first read it starts beside the catalog, and a catalog read that throws leaves it unawaited. */
async function readGuide(seam: Seam, ctx: { toolCallId: string; phase: string }): Promise<string | null> {
  try {
    const guide = await seam.call({
      method: "GET",
      path: "/api/ask/guide",
      toolCallId: `${ctx.toolCallId}-guide`,
      phase: ctx.phase,
    });
    return guide.kind === "ok" ? renderGuide(guide.body as Guide) : null;
  } catch {
    return null;
  }
}

/** A prelude's text without its first line, which names the epoch: a text that differs only there is the same summary. */
const withoutHead = (text: string): string => text.replace(/^## The registry \([^)]*\)\n?/u, "");

/**
 * The prelude of one run: the catalog, every page of its levels' fields, and the guide through the seam, kept per
 * person. Kept, it is given as it is; asked `fresh` (each turn of the one chat, each conversation opened), the
 * catalog's first page is read again, one call, and where the registry's epoch or the pack moved since, the summary
 * is made again from the new catalog, so a cohort or dataset made while the assistant runs is in the next turn's
 * summary (2026-12-05: two cohorts made after a start were missing a week later, and the search said one was not
 * there). The guide is read again only when the pack moved. A read that fails keeps the last one.
 */
export async function prelude(
  seam: Seam,
  key: string,
  ctx: { toolCallId: string; phase: string },
  o: { fresh?: boolean } = {},
): Promise<string> {
  const have = cache.get(key);
  if (have && !o.fresh) return have.text;
  // the first read takes the guide beside the catalog, as it always did; a fresh one only when the pack moved
  const guideFirst = have ? null : readGuide(seam, ctx);
  const cat = await seam.call({
    method: "GET",
    path: "/api/ask/catalog",
    toolCallId: `${ctx.toolCallId}-catalog`,
    phase: ctx.phase,
  });
  if (cat.kind !== "ok") {
    if (have) return have.text;
    // no catalog: the guide alone, kept for no one, so the next run reads again
    return (await guideFirst) ?? "";
  }
  let catalog = (cat.body ?? {}) as Catalog;
  const mark = markOf(catalog);
  // a catalog that names no epoch cannot say it is unchanged: it is made again
  if (have && typeof catalog.epoch === "number" && have.mark === mark) return have.text;
  if (catalog.levels?.some((l) => l.next))
    catalog = { ...catalog, levels: await wholeLevels(seam, catalog.levels, ctx) };
  const pack = packOf(catalog);
  const guide = guideFirst
    ? await guideFirst
    : have && have.pack === pack && have.guide !== null
      ? have.guide
      : await readGuide(seam, ctx);
  const parts: string[] = [renderCatalog(catalog)];
  if (guide !== null) parts.push(guide);
  const text = parts.join("\n\n");
  // the epoch moves with every write; where the pack and the rest of the summary did not, the text told before is kept, so the
  // instructions a station carries it in stay the same and a runtime's prefix cache serves them
  if (have && have.pack === pack && withoutHead(have.text) === withoutHead(text)) {
    cache.set(key, { ...have, catalog, mark });
    return have.text;
  }
  cache.set(key, { text, catalog, guide, mark, pack });
  return text;
}

/** Warm the prelude for a person as a conversation opens, so its first render finds it as the registry is now; a failure is logged and the render falls back to a signal. */
export async function warmPrelude(seam: Seam, key: string): Promise<void> {
  try {
    await prelude(seam, key, { toolCallId: "prelude", phase: "resolve" }, { fresh: true });
  } catch (e) {
    console.error(`the prelude did not warm: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function forgetPrelude(): void {
  cache.clear();
}
