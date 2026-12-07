// SPDX-License-Identifier: AGPL-3.0-only
// Words with two readings, read one way and held in the draft (2026-11-15,
// from live use). Two faults:
// - A name that is a cohort's and a dataset's was asked of the dataset in
//   some chats and of the cohort in others, for the same kind of question,
//   and the counts differed a little. The ruling: the cohort, unless the
//   words say dataset (src/one/datasets.ts reads it); a follow-up keeps the
//   reading of the turn before.
// - "Scans at least five years apart" was counted between consecutive
//   visits, where the plain reading is a subject's first to last; and the
//   earlier day was put first in days_between, which is the first day minus
//   the second, so nothing passed.
// The skill says both. Here the reading is also held where it is made: a
// draft that goes against it is sent back before it reaches the registry,
// with the exact shape to use. Each fault is sent back once a turn; a draft
// that keeps it after that goes on as it is, so a check can never loop.
// One fault more goes back every time (2026-11-28, from a trial): a value
// kept alone with `exact: true` before the registry read it in the turn.
// The option is the way to keep a fine value after the registry read it as
// its wider one, and written first it was the way round that reading.

import { parse } from "yaml";
import type { Catalog } from "../stations/prelude.ts";
import {
  cohortShape,
  type DatasetFact,
  datasetsNamed,
  leavesDatasets,
  namesOneOf,
  sharedReadings,
} from "./datasets.ts";
import { familyExtraFaults, familyFaults, familyNegationFaults } from "./family-guard.ts";
import { spellingFaults } from "./spellings.ts";
import { starredFaults } from "./starred.ts";
import type { ConversationState, TurnState } from "./state.ts";

// ------------------------------------------------------------------ the names a turn is about

export interface NamesRead {
  /** The datasets the words name, without the shared names they read as the cohort. */
  named: DatasetFact[];
  /** The datasets named before that a follow-up keeps. */
  carried: DatasetFact[];
  /** The shared names the words read as the cohort. */
  cohorts: string[];
  /** The shared names read as the cohort before that a follow-up keeps. */
  keptCohorts: string[];
  /** The shared names the words call a dataset. */
  asDataset: string[];
  /** The shared names the turn before showed as a dataset, which the words do not call a cohort: read as the dataset. */
  shown: string[];
  /** How the turn reads each shared name: what a draft is held to. */
  readings: TurnState["readings"];
}

/**
 * The datasets and the shared names a turn is about, from its words and the turn before. Words that name one set
 * what the conversation keeps; words that name none keep it (`follows`: they look like a question of the data),
 * until they turn elsewhere: a cohort named ends a dataset, and the word dataset or another cohort's name ends a
 * shared name read as the cohort. A name the words call both a cohort and a dataset is kept as both and held to
 * neither.
 */
export function readNames(
  message: string,
  list: readonly DatasetFact[],
  cohortNames: readonly string[],
  convo: Pick<ConversationState, "datasets" | "cohorts"> & Partial<Pick<ConversationState, "shown">>,
  follows: boolean,
): NamesRead {
  const all = [...cohortNames, ...list.flatMap((x) => x.feeds ?? [])];
  // a name the turn before showed as a dataset stays the dataset unless the words call it a cohort (2026-12-06)
  const shared = sharedReadings(message, list, all, convo.shown?.names ?? []);
  const cohorts = shared.filter((r) => r.as === "cohort").map((r) => r.name);
  const shown = shared.filter((r) => r.as === "dataset" && r.shown).map((r) => r.name);
  const asDataset = shared.filter((r) => r.as === "dataset" && !r.shown).map((r) => r.name);
  const named = datasetsNamed(message, list).filter((x) => !cohorts.includes(x.name));
  if (named.length || cohorts.length) {
    convo.datasets = named.map((x) => x.name);
    convo.cohorts = shared.filter((r) => r.as !== "dataset").map((r) => r.name);
    return {
      named,
      carried: [],
      cohorts,
      keptCohorts: [],
      asDataset,
      shown,
      readings: [
        ...cohorts.map((name) => ({ name, as: "cohort" as const, kept: false })),
        ...asDataset.map((name) => ({ name, as: "dataset" as const, kept: false })),
        // held as a follow-up's reading: the words go on about the dataset the turn before showed
        ...shown.map((name) => ({ name, as: "dataset" as const, kept: true })),
      ],
    };
  }
  let carried: DatasetFact[] = [];
  if (leavesDatasets(message, cohortNames)) convo.datasets = [];
  else if (follows) carried = list.filter((x) => convo.datasets.includes(x.name));
  if (/\bdata\s?sets?\b/iu.test(message) || namesOneOf(message, cohortNames)) convo.cohorts = [];
  // a name kept as both is held to neither
  const keptCohorts = convo.cohorts.filter((n) => !convo.datasets.includes(n));
  const are = new Set(all.map((c) => c.toLowerCase()));
  return {
    named,
    carried,
    cohorts,
    keptCohorts,
    asDataset,
    shown,
    readings: [
      ...keptCohorts.map((name) => ({ name, as: "cohort" as const, kept: true })),
      ...carried
        .filter((x) => are.has(x.name.toLowerCase()) && !convo.cohorts.includes(x.name))
        .map((x) => ({ name: x.name, as: "dataset" as const, kept: true })),
    ],
  };
}

// ------------------------------------------------------------------ how far apart in time

/** Words that ask how far apart in time two scans or visits of a subject are. */
const APART =
  /\bapart\b|\b(?:of|from)\s+(?:each\s+other|one\s+another)\b|\bspan(?:s|ned|ning)?\b|\bfollow[- ]?up\s+(?:of|for|over|spanning)\s+(?:at least|more than|over|a minimum of|\d)|\bfollowed(?:\s+up)?\s+(?:for|over)\b/iu;
/** Words that ask it of one visit and the one before. */
const CONSECUTIVE =
  /\bconsecutive(?:ly)?\b|\bsuccessive\b|\bbetween\s+(?:(?:two|the|their|his|her|each|any|following|subsequent|adjacent|one|and|next)\s+){0,3}(?:visits|sessions|scans)\b|\bgaps?\b|\bintervals?\s+between\b|\bprevious\b|\bthe\s+one\s+before\b|\badjacent\b|\bin\s+a\s+row\b|\bback[- ]to[- ]back\b/iu;
/** A length of time, which makes a word of consecutive visits a question of time. */
const LENGTH = /\b(?:days?|weeks?|months?|years?)\b/iu;
/** A length of time with its number: five years, 180 days, a year, six and a half months. */
const QUANTITY = String.raw`(?:\d+(?:[.,]\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|half\s+an?)\s+(?:and\s+a\s+half\s+)?(?:days?|weeks?|months?|years?)`;
/** A length the words set as the most: less than 180 days, within six months, at most a year. */
const AT_MOST = new RegExp(
  String.raw`\b(?:less\s+than|fewer\s+than|within|under|below|at\s+most|no\s+more\s+than|not\s+more\s+than|no\s+longer\s+than|closer\s+than|shorter\s+than|up\s+to|a\s+maximum\s+of)\s+${QUANTITY}\b`,
  "giu",
);
/** A length the words set as the least: at least five years, more than a year, five years or more. */
const AT_LEAST = new RegExp(
  String.raw`\b(?:at\s+least|more\s+than|over|above|longer\s+than|greater\s+than|exceeding|a\s+minimum\s+of|no\s+less\s+than|not\s+less\s+than)\s+${QUANTITY}\b|\b${QUANTITY}\s+(?:apart\s+)?or\s+(?:more|longer)\b`,
  "iu",
);
const BARE = new RegExp(String.raw`\b${QUANTITY}\b`, "iu");
/** A most said of the two visits themselves: the length, then apart or of each other. */
const MOST_APART = new RegExp(
  String.raw`${AT_MOST.source}(?:\s+\S+){0,2}?\s+(?:apart|(?:of|from)\s+(?:each\s+other|one\s+another))\b`,
  "iu",
);
/** A least and a most together: four to five years, between two and three months. */
const RANGE = new RegExp(String.raw`\b(?:\d+(?:[.,]\d+)?|[a-z]+)\s+(?:to|and)\s+${QUANTITY}\b`, "iu");

/** How the words ask the time between a subject's visits. */
export type TimeReading = "span" | "closest" | "consecutive";

/**
 * How the words ask the time between a subject's visits; null when they ask none of these, or carry no length
 * the reading could be told from.
 * - `consecutive`: a visit against the one before, as the words say (consecutive, successive, between visits, a
 *   gap, an interval between).
 * - `span`: apart, a span or a follow-up with a length as the least (at least five years apart, five years or
 *   more): from the earliest to the latest visit that holds what is asked.
 * - `closest`: apart with a length as the most (less than 180 days apart, within six months of each other): two
 *   such visits that close are a visit and the one before it, since the closest pair is always a consecutive
 *   one; first to last would count a subject seen at day 0, 100 and 900 as 900 apart.
 * A length said bare ("five years apart") is read as the least: so far apart or more. Words that set both a
 * least and a most (four to five years apart) are a pair in a window, which is neither.
 */
export function timeReading(message: string): TimeReading | null {
  if (CONSECUTIVE.test(message)) return APART.test(message) || LENGTH.test(message) ? "consecutive" : null;
  if (!APART.test(message)) return null;
  // "no more than a year" sets no least: the lengths set as the most are taken out before the least is looked for
  const rest = message.replace(AT_MOST, " ");
  const least = AT_LEAST.test(rest) || /\bfollowed(?:\s+up)?\s+(?:for|over)\b/iu.test(rest);
  // the most is said of the two visits (less than 180 days apart, within six months of each other); a most said
  // of something else (a score within a year of its date) leaves the reading open
  if (MOST_APART.test(message)) return least ? null : "closest";
  if (least) return "span";
  if (rest !== message || RANGE.test(message)) return null;
  return BARE.test(message) ? "span" : null;
}

/** The unit a length is said in, which names the function that measures it: weeks are counted in days. */
export type LengthUnit = "day" | "month" | "year";

/** The unit of the first length the words carry (five years, six months, 180 days); days where they carry none. */
export function lengthUnit(message: string): LengthUnit {
  const unit = new RegExp(String.raw`\b${QUANTITY}\b`, "iu")
    .exec(message)?.[0]
    .match(/(day|week|month|year)s?$/iu)?.[1];
  const u = unit?.toLowerCase();
  return u === "year" || u === "month" ? u : "day";
}

/** The function that measures a length said in a unit: whole calendar months and years, or days. */
const between = (unit: LengthUnit): string => `${unit}s_between`;

/** Which function a length takes, said wherever a shape is given. */
const UNIT_RULE =
  "A length said in years is `years_between` and in months `months_between`, the whole calendar years or months with the number as the words say it (5, 6); a length in days or weeks is `days_between`.";

/**
 * The first-to-last shape for a length in a unit, for a draft sent back: the latest and the earliest day as
 * totals inside the one value, the latest first. The worked example `first-to-last-span-a` is this shape in years.
 */
export const spanShape = (unit: LengthUnit): string =>
  `the sessions that hold what is asked (\`holding: {grain: session, from: visits, has: [{set: <the scans>, min: 1}]}\`), then a group by subject over them with the span bound from its latest and its earliest day, the latest first, \`spans: {grain: group, group: {of: holding, by: [["field", {}, "subject.code"]]}, bind: {span_${unit}s: ["${between(unit)}", {}, ["max", {set: holding}, ["field", {}, "first"]], ["min", {set: holding}, ["field", {}, "first"]]]}, where: [[">=", {}, ["field", {}, "span_${unit}s"], <${unit}s>]]}\`, answered with \`out: {set: spans, level: count}\``;

/**
 * The closest-pair shape for a length in a unit, for a draft sent back: a visit against the one before it among
 * those that hold what is asked. The worked example `two-sessions-close-a` is this shape in days.
 */
export const closestShape = (unit: LengthUnit): string =>
  `the sessions that hold what is asked (\`holding: {grain: session, from: visits, has: [{set: <the scans>, min: 1}]}\`), then a set drawn from them with the gap to the one before bound and compared, \`close: {grain: session, from: holding, bind: {gap: ["${between(unit)}", {}, ["field", {}, "first"], ["prev", {}, ["field", {}, "first"]]]}, where: [["<", {}, ["field", {}, "gap"], <${unit}s>]]}\`, then the subjects that have one, \`found: {grain: subject, from: people, has: [{set: close, min: 1}]}\`, answered with \`out: {set: found, level: count}\``;

export const SPAN_SHAPE = spanShape("year");
export const CLOSEST_SHAPE = closestShape("day");

/** Where the gap to the one before is bound, said wherever `prev` is the reading. */
const PREV_AMONG =
  "Bind the gap in the set that carries the `has`, or in a set drawn `from` it; never in a set above it (one the sessions that hold what is asked are drawn `from`), where the one before is any visit of the subject, and never beside a `where` that narrows the same set, since the one before is counted before the `where`.";

/** What the hint says of words that ask the time between visits: which reading, in which unit, and that the answer states it. */
export function timeNote(reading: TimeReading | null, unit: LengthUnit = "day"): string {
  const fn = `\`${between(unit)}\``;
  const order =
    unit === "day"
      ? `${fn} is its first day minus its second, so the later day goes first`
      : `${fn} is the whole calendar ${unit}s from its second day to its first, so the later day goes first and the number is as the words say it`;
  if (reading === "span")
    return ` The words ask how far apart in time, so far or more, and do not say consecutive: read it per subject from the earliest to the latest visit that holds what is asked, never against the visit before (\`prev\`). ${order}. Say the reading in the answer in a few words (from the first to the last such visit).`;
  if (reading === "closest")
    return ` The words ask for two visits less than so far apart: the closest pair, which is a visit and the one before it among those that hold what is asked, ${fn} of the visit's day and then \`prev\` of it, compared with \`<\` for less than and \`<=\` for within or at most; never the earliest to the latest visit, which is how far apart at most. ${order}. ${PREV_AMONG} Say the reading in the answer in a few words (two such visits less than so far apart).`;
  if (reading === "consecutive")
    return ` The words ask the time between consecutive visits: each visit against the one before it, ${fn} of the visit's day and then \`prev\` of it. ${order}. ${PREV_AMONG} Say the reading in the answer in a few words (between consecutive visits).`;
  return "";
}

// ------------------------------------------------------------------ the draft, read

type Clause = [string, Record<string, unknown>, ...unknown[]];
const isMap = (x: unknown): x is Record<string, unknown> =>
  Boolean(x) && typeof x === "object" && !Array.isArray(x);
const isClause = (x: unknown): x is Clause =>
  Array.isArray(x) && x.length >= 2 && typeof x[0] === "string" && isMap(x[1]);

/** Every clause under a value, the outer before the inner. */
function clausesOf(x: unknown, out: Clause[] = [], depth = 0): Clause[] {
  if (depth > 40) return out;
  if (isClause(x)) out.push(x);
  if (Array.isArray(x)) for (const y of x) clausesOf(y, out, depth + 1);
  else if (isMap(x)) for (const y of Object.values(x)) clausesOf(y, out, depth + 1);
  return out;
}

/** A draft as a document; null for text that does not read as one, which the registry answers. */
export function readDraft(text: string): Record<string, unknown> | null {
  try {
    const doc = parse(text) as unknown;
    return isMap(doc) && isMap(doc.sets) ? doc : null;
  } catch {
    return null;
  }
}

const fieldOf = (x: unknown): string | null =>
  isClause(x) && x[0] === "field" && typeof x[2] === "string" ? x[2] : null;

/** The names a clause's value stands for: itself, or a parameter's value or list. */
function namesOf(x: unknown, doc: Record<string, unknown>): string[] {
  if (typeof x === "string") return [x];
  if (isClause(x) && x[0] === "param" && typeof x[2] === "string") {
    const p = isMap(doc.params) ? doc.params[x[2]] : null;
    const v = isMap(p) ? p.value : p;
    return (Array.isArray(v) ? v : [v]).filter((s): s is string => typeof s === "string");
  }
  return [];
}

/** The names compared with a field (`=`, `in`, `has`) under a value. */
function comparedWith(x: unknown, doc: Record<string, unknown>, is: (path: string) => boolean): string[] {
  const out: string[] = [];
  for (const c of clausesOf(x)) {
    if (!["=", "in", "has"].includes(c[0])) continue;
    const args = c.slice(2);
    if (!args.some((a) => is(fieldOf(a) ?? ""))) continue;
    for (const a of args) out.push(...namesOf(a, doc));
  }
  return out;
}

/** The datasets a draft narrows to with the field `dataset`. */
export function datasetsAsked(doc: Record<string, unknown>): string[] {
  return comparedWith(doc.sets, doc, (p) => p === "dataset" || p.endsWith(".dataset"));
}

/** The cohorts a draft asks by name: a cohort set's `name`, or `cohort.name` on a set below one. */
export function cohortsAsked(doc: Record<string, unknown>): string[] {
  const out = comparedWith(doc.sets, doc, (p) => p === "cohort.name");
  for (const s of Object.values(doc.sets as Record<string, unknown>))
    if (isMap(s) && s.grain === "cohort") out.push(...comparedWith(s.where, doc, (p) => p === "name"));
  return out;
}

/** The bindings of a draft by name, where one name is bound once. */
function bindingsOf(doc: Record<string, unknown>): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const twice = new Set<string>();
  for (const s of Object.values(doc.sets as Record<string, unknown>))
    for (const [k, v] of Object.entries(isMap(s) && isMap(s.bind) ? s.bind : {})) {
      if (out.has(k)) twice.add(k);
      out.set(k, v);
    }
  for (const k of twice) out.delete(k);
  return out;
}

/** What day a clause stands for, where the draft says: the one before, the earliest or the latest of a column. */
function dayOf(x: unknown, binds: Map<string, unknown>, depth = 0): { kind: string; of: string } | null {
  if (!isClause(x) || depth > 4) return null;
  if (x[0] === "prev" || x[0] === "min" || x[0] === "max")
    return { kind: x[0], of: JSON.stringify([x[1].set ?? null, x[2] ?? null]) };
  const name = fieldOf(x);
  return name !== null && binds.has(name) ? dayOf(binds.get(name), binds, depth + 1) : null;
}

/** The functions that measure from their second day to their first: in days, whole months and whole years. */
const GAPS = ["days_between", "months_between", "years_between"];

/**
 * Whether a draft takes the time between two days the wrong way round: the day before, or the earliest, first.
 * `days_between`, `months_between` and `years_between` are their first day minus their second, so such a draft
 * counts nothing at or above any threshold. The registry warns of it too (`reversed_dates`) once the count came
 * back empty; held here, the draft is mended before it is counted.
 */
export function daysReversed(doc: Record<string, unknown>): boolean {
  const binds = bindingsOf(doc);
  return clausesOf(doc.sets).some((c) => {
    if (!GAPS.includes(c[0])) return false;
    const a = dayOf(c[2], binds);
    const b = dayOf(c[3], binds);
    if (a?.kind === "prev") return b?.kind !== "prev";
    return a?.kind === "min" && b?.kind === "max" && a.of === b.of;
  });
}

/** Whether a draft reads a row against the one before it. */
export const usesPrev = (doc: Record<string, unknown>): boolean =>
  clausesOf(doc.sets).some((c) => c[0] === "prev");

/** Whether a draft measures from the earliest to the latest of a column: the time between a `max` and a `min`. */
export function usesSpan(doc: Record<string, unknown>): boolean {
  const binds = bindingsOf(doc);
  return clausesOf(doc.sets).some((c) => {
    if (!GAPS.includes(c[0])) return false;
    const kinds = [dayOf(c[2], binds)?.kind, dayOf(c[3], binds)?.kind];
    return kinds.includes("min") && kinds.includes("max");
  });
}

/** The functions that read a row's place among the rows of its set: the one before, the one after, its number. */
const SEQUENCE = ["prev", "next", "ordinal"];

/** A binding counted over a set's rows that a narrower set below compares. */
export interface SequenceAbove {
  /** The set that binds it. */
  set: string;
  binding: string;
  /** The set, drawn from it, whose `where` reads it after rows were dropped. */
  reader: string;
}

/**
 * The sequences of a draft bound above the set that narrows their rows. A set is worked out in the order source,
 * near, attach, has, same, bind, where, pick: a `prev`, `next` or `ordinal` bound in a set is counted over the
 * rows its `has` kept, and before its `where`. Bound in a set above, and read through `from` by a set that has
 * dropped rows (a `has` of its own, or a `has` or a `where` of a set between), it is still counted over
 * every row of the set above: the gap to "the one before" is then to any visit of the subject, also one that
 * does not hold what is asked. A live count was wrong for it. A `where` that reads the binding in the first set
 * drawn from it, with no `has` there, drops nothing before it reads (the second session of each subject).
 */
export function sequencesAbove(doc: Record<string, unknown>): SequenceAbove[] {
  const sets = Object.entries(doc.sets as Record<string, unknown>).filter(
    (e): e is [string, Record<string, unknown>] => isMap(e[1]),
  );
  const reads = (x: unknown, names: ReadonlySet<string>): boolean =>
    clausesOf(x).some((c) => names.has(fieldOf(c) ?? ""));
  const sequence = (x: unknown): boolean => clausesOf(x).some((c) => SEQUENCE.includes(c[0]));
  const out: SequenceAbove[] = [];
  for (const [above, a] of sets) {
    const bound = Object.entries(isMap(a.bind) ? a.bind : {}).filter(([, v]) => sequence(v));
    if (bound.length === 0) continue;
    const walk = (name: string, names: ReadonlySet<string>, narrowed: boolean, depth: number): void => {
      if (depth > 12) return;
      for (const [below, d] of sets) {
        if (d.from !== name) continue;
        // what the set binds from them carries them on; a name it binds anew is its own
        const carried = new Set(names);
        for (const [k, v] of Object.entries(isMap(d.bind) ? d.bind : {}))
          if (reads(v, names)) carried.add(k);
          else carried.delete(k);
        const has = Array.isArray(d.has) && d.has.length > 0;
        if ((narrowed || has) && reads(d.where, carried))
          out.push({
            set: above,
            binding: bound.map(([k]) => k).find((k) => carried.has(k)) ?? bound[0][0],
            reader: below,
          });
        walk(below, carried, narrowed || has || d.where !== undefined, depth + 1);
      }
    };
    walk(above, new Set(bound.map(([k]) => k)), false, 0);
  }
  return out;
}

// ------------------------------------------------------------------ the draft, held to the reading

/** One fault a draft is sent back for: its key, what is wrong, and the shape to use. */
export interface DraftFault {
  key: string;
  why: string;
  next: string;
  /** Sent back every time it is drafted, not once a turn: there is no draft in which it may stand. */
  every?: true;
}

/**
 * The axis values a draft keeps alone with `exact: true`: each clause that carries the option and names an axis.
 * The option keeps a fine value from being read as its wider one (a lone `body_part = brain` as the head).
 */
export function keptAlone(doc: Record<string, unknown>): { axis: string; values: string[]; op: string }[] {
  const out: { axis: string; values: string[]; op: string }[] = [];
  for (const c of clausesOf(doc.sets)) {
    if (c[1].exact !== true && c[1].exact !== "true") continue;
    const args = c.slice(2);
    const axis = args.flatMap((a) =>
      isClause(a) && a[0] === "axis" && typeof a[2] === "string" ? [a[2]] : [],
    );
    if (axis.length === 0) continue;
    out.push({ axis: axis[0] as string, values: args.flatMap((a) => namesOf(a, doc)), op: c[0] });
  }
  return out;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** What the conversation looked up, and the registry's device fields: what a draft's spellings are held to. */
export interface Spellings {
  looked: ConversationState["looked"];
  fields: readonly string[];
}

/**
 * What a draft does against the turn's readings, against the rule of spellings where `spellings` is given, and
 * against the family the person's words name where the registry's `catalog` is given; empty for one that keeps
 * them, or that does not read as a document.
 */
export function draftFaults(
  text: string,
  turn: Pick<TurnState, "message" | "readings"> &
    Partial<Pick<TurnState, "widened" | "sentBack" | "familyEmptied">>,
  spellings: Spellings | null = null,
  catalog: Catalog | null = null,
): DraftFault[] {
  const doc = readDraft(text);
  if (!doc) return [];
  const out: DraftFault[] = [];
  // an image of a family the person's words name is asked under that family, where the registry recognises it
  // (src/one/family-guard.ts): once a turn for each family, and once more for the sets a later draft still leaves
  out.push(...familyFaults(doc, turn.message, catalog, turn.sentBack, turn.familyEmptied));
  // a family left out keeps the stacks of no family, which are part of no such acquisition (2026-11-29)
  out.push(...familyNegationFaults(doc, catalog));
  // a set asked under a family holds its image's own clauses, never a value some makers do not write (2026-11-29)
  out.push(...familyExtraFaults(doc, catalog));
  // a weighting the words write with a star (T2*w) is never the one named the same without it (2026-11-29)
  out.push(...starredFaults(doc, turn.message, catalog));
  // `exact: true` is written only after the registry read the value wider in this turn: a chat that wrote it in
  // its first draft counted the fine value where the words meant the wider one, and nothing then warns of it
  const first = keptAlone(doc).filter((k) => !(turn.widened ?? []).some((w) => w.axis === k.axis));
  if (first.length) {
    const said = (k: (typeof first)[number]): string => `${k.axis} = ${k.values.join(", ") || "its value"}`;
    const plain = first
      .map(
        (k) =>
          `\`["${k.op}", {}, ["axis", {}, "${k.axis}"], ${k.values.length === 1 ? JSON.stringify(k.values[0]) : "<the value>"}]\``,
      )
      .join(" and ");
    out.push({
      key: `exact-first:${[...new Set(first.map((k) => k.axis))].join(",")}`,
      every: true,
      why: `the draft keeps ${[...new Set(first.map(said))].join(" and ")} alone with \`exact: true\` before the registry read that value in this turn: the option is never written first`,
      next: `Write the value plainly, ${plain}, with empty options. The registry reads it and says what it read (\`readings\`). \`exact: true\` is for the draft after that, and only when the person's words ask for the fine value alone.`,
    });
  }
  const datasets = datasetsAsked(doc);
  const cohorts = cohortsAsked(doc);
  for (const r of turn.readings) {
    if (r.as === "cohort" && datasets.some((d) => same(d, r.name)))
      out.push({
        key: `cohort:${r.name.toLowerCase()}`,
        why: `the draft narrows to the dataset ${r.name} with the field dataset, and the person's words ${r.kept ? "go on about the cohort named before and " : ""}do not say dataset: ${r.name} is a cohort and a dataset of the same name, and without the word dataset it is the cohort`,
        next: `Take out every clause on the field dataset that names ${r.name}, and ask the cohort's members: the sets ${cohortShape(r.name)}, with the sessions \`of: people\` and the scans \`of\` those sessions, as the worked examples show. Say in the answer, in one short clause, that the members of the cohort ${r.name} were counted.`,
      });
    if (r.as === "dataset" && cohorts.some((c) => same(c, r.name)))
      out.push({
        key: `dataset:${r.name.toLowerCase()}`,
        why: `the draft asks the cohort ${r.name} by its name, and the person's words ${r.kept ? "go on about the dataset named before" : "say dataset"}: ${r.name} is a cohort and a dataset of the same name, and the words ask the dataset`,
        next: `Take the cohort set named ${r.name} out, with the sets drawn \`of\` it, and name the dataset in the \`where\` of the set that is counted: \`["=", {}, ["field", {}, "dataset"], "${r.name}"]\`, on sets with no cohort above them. Say in the answer, in one short clause, that the dataset ${r.name} was counted.`,
      });
  }
  if (daysReversed(doc))
    out.push({
      key: "days-reversed",
      why: "the draft takes the time between two days with the earlier day first; days_between, months_between and years_between are the first day minus the second, so every row gets zero or less and nothing passes a threshold",
      next: 'Put the later day first: `["days_between", {}, ["field", {}, "first"], ["prev", {}, ["field", {}, "first"]]]` for a visit and the one before, `["years_between", {}, ["max", {set: holding}, ["field", {}, "first"]], ["min", {set: holding}, ["field", {}, "first"]]]` for a subject\'s latest and earliest.',
    });
  if (spellings) out.push(...spellingFaults(doc, spellings.looked, spellings.fields));
  const time = timeReading(turn.message);
  const unit = lengthUnit(turn.message);
  if (time === "span" && usesPrev(doc))
    out.push({
      key: "span",
      why: "the draft measures each visit against the one before it (`prev`), and the person's words ask how far apart, so far or more, without saying consecutive: that is each subject's earliest to latest visit that holds what is asked",
      next: `Take \`prev\` out and use ${spanShape(unit)}. ${UNIT_RULE} Say in the answer, in a few words, that it is from the first to the last such visit.`,
    });
  if (time === "closest" && usesSpan(doc) && !usesPrev(doc))
    out.push({
      key: "closest",
      why: "the draft measures from each subject's earliest to latest visit, and the person's words ask for two visits less than so far apart: a subject seen often over many years has two close visits and a long way from first to last, so the closest pair is asked, a visit and the one before it",
      next: `Take the group with the earliest and the latest day out and use ${closestShape(unit)}. ${UNIT_RULE} Compare with \`<\` for less than and \`<=\` for within or at most. Say in the answer, in a few words, that it is two such visits less than so far apart.`,
    });
  // held for the words that ask a visit against the one before it; elsewhere a number counted over every visit
  // and read after a narrowing can be what is asked (the first visit of all, when it holds a kind)
  const above = time === "closest" || time === "consecutive" ? sequencesAbove(doc) : [];
  if (above.length) {
    const { set, binding, reader } = above[0];
    out.push({
      key: "sequence-above",
      why: `the set ${reader} compares ${binding}, which is bound in ${set}, a set above the one that keeps the sessions holding what is asked: there it is counted over every visit of the subject, so the one before is also a visit that does not hold it`,
      next: `Take ${binding} out of ${set} and bind it in the set that carries the \`has\`, or in a set drawn \`from\` it: \`holding: {grain: session, from: ${set}, has: [{set: <the scans>, min: 1}], bind: {gap: ["${between(unit)}", {}, ["field", {}, "first"], ["prev", {}, ["field", {}, "first"]]]}}\`, with the \`where\` on it in a set drawn from that one.`,
    });
  }
  return out;
}

/**
 * What a draft is sent back with before it reaches the registry: every fault it has that this turn was not sent
 * back for yet, in one answer; null when there is none, so the same fault never sends a draft back twice. The one
 * fault with no draft it may stand in (`every`: a value kept alone before the registry read it) goes back each
 * time; the turn's own guards on its tool calls bound it.
 */
export function sendDraftBack(
  text: string,
  turn: Pick<TurnState, "message" | "readings" | "sentBack"> &
    Partial<Pick<TurnState, "widened" | "familyEmptied">>,
  spellings: Spellings | null = null,
  catalog: Catalog | null = null,
): { why: string; next: string } | null {
  const faults = draftFaults(text, turn, spellings, catalog).filter(
    (f) => f.every || !turn.sentBack.has(f.key),
  );
  if (faults.length === 0) return null;
  for (const f of faults) turn.sentBack.add(f.key);
  return {
    why: `the draft was not sent to the registry: ${faults.map((f) => f.why).join("; and ")}`,
    next: `${faults.map((f) => f.next).join(" ")} Change only that and draft the whole document again.`,
  };
}
