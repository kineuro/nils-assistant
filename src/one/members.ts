// SPDX-License-Identifier: AGPL-3.0-only
// People counted once (the membership round, 2026-12-06). Asked how many
// sites a cohort has and how many subjects each, a chat grouped the cohort's
// scans by dataset: the default kinds of scan dropped the members whose only
// images are reformats, one site had no row, and two datasets that hold
// copies of the same people's files were listed as sites. Asked why those
// people were counted twice, its draft about the two datasets was sent back
// as a cohort's, and it ended with no corrected table.
// A subject is one person; a cohort is who belongs, each member joined
// through a dataset's bring-in or by hand; a dataset is where files came
// from. The engine serves how members joined, their tiers and who two
// cohorts share in the catalog, and the distinct people beside a grouped
// answer (`subjects`). Here: that total as the model reads it and the check
// that an answer from overlapping groups states it; the names a turn showed
// as a dataset, which the next turn keeps; and the hint for words that name
// a cohort whose summary line answers them.

import { type CatalogCohort, cohortLine, membershipText } from "../stations/prelude.ts";
import { idiomsOfQuestion } from "../stations/select.ts";
import { namesOneOf } from "./datasets.ts";
import { datasetsAsked, readDraft } from "./readings.ts";
import { type ConversationState, keptDocument, type People, type TurnState } from "./state.ts";

const rec = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const whole = (x: unknown): number | null =>
  typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.trunc(x) : null;

// ------------------------------------------------------------------ the people of a grouped answer

/** The people of a grouped answer, as the engine gives them beside its rows; null where it gives none. */
export function peopleOf(body: unknown): People | null {
  const s = rec(rec(body).subjects);
  const distinct = whole(s.distinct);
  const inGroups = whole(s.in_groups);
  if (distinct === null || inGroups === null) return null;
  return { distinct, in_groups: inGroups, overlap: s.overlap === true || inGroups > distinct };
}

/** What the model reads beside the rows of a grouped answer about people: the people once each, and whether the groups overlap. */
export function peopleSaid(p: People): string {
  return p.overlap
    ? `${p.distinct} distinct subjects over all the groups, ${p.in_groups} counted group by group: the groups overlap, and a subject in two groups is counted under each. Say ${p.distinct} as the subjects in all, each counted once, and that the groups overlap.`
    : `${p.distinct} distinct subjects over all the groups; no subject is in two groups.`;
}

/**
 * Keep the people of a question's grouped answer for the check before the turn settles, and give the line the model
 * reads beside its rows; nothing where the answer gives none (an engine from before the membership round).
 */
export function notePeople(
  turn: Pick<TurnState, "people">,
  document: number | null,
  body: unknown,
): { subjects_in_all?: string } {
  const p = peopleOf(body);
  if (p === null) return {};
  if (document !== null) {
    // the newest read last, so a turn that drafted nothing answers from the one it read last
    turn.people.delete(document);
    turn.people.set(document, p);
  }
  return { subjects_in_all: peopleSaid(p) };
}

/** Words that say the groups of a table overlap: a person counted under more than one. */
const OVERLAP_SAID =
  /\boverlap\w*|\bmore than one\b|\btwice\b|\bdouble\w*|\bboth\b|\bseveral\b|\bmultiple\b|\bshared?\b|\bunder each\b|\bin two or more\b/iu;

/** Whether an answer states a number, as digits, grouped in thousands or not. */
function states(answer: string, n: number): boolean {
  for (const m of answer
    .replace(/[*_`]/gu, "")
    .matchAll(/\d{1,3}(?:[,\u00a0\u2009\u202f ]\d{3})+(?!\d)|\d+/gu))
    if (Number(m[0].replace(/\D/gu, "")) === n) return true;
  return false;
}

/**
 * What is missing from an answer built from a grouped answer whose groups overlap (2026-12-06): a table of people
 * per site, per dataset or per ID type counts a person under each group they are in, and its rows add up to more
 * people than there are. The answer states the distinct total and says the groups overlap; null when it does, when
 * the answer rests on no such question (those it names, else the one the turn keeps, else the one read last), or
 * when the turn ended with a question to the person.
 */
export function overlapComplaint(
  t: Pick<TurnState, "people" | "drafted" | "asked">,
  answer: string,
): string | null {
  if (t.people.size === 0 || t.asked || answer.trim() === "") return null;
  const named = [...t.people.keys()].filter((d) =>
    new RegExp(String.raw`\b(?:documents?|questions?)\b[^.!?]{0,40}?(?<!\d)${d}(?!\d)`, "iu").test(answer),
  );
  const kept = keptDocument(t.drafted, answer);
  const about = named.length
    ? named
    : kept !== undefined && t.people.has(kept)
      ? [kept]
      : t.drafted.length === 0
        ? [...t.people.keys()].slice(-1)
        : [];
  for (const d of about) {
    const p = t.people.get(d);
    if (!p?.overlap) continue;
    if (states(answer, p.distinct) && OVERLAP_SAID.test(answer)) continue;
    return `document ${d} counts subjects group by group, and its groups overlap: ${p.distinct} distinct subjects in all, ${p.in_groups} over the groups. Give ${p.distinct} as the subjects in all, each counted once, and say in one short clause that the groups overlap, since a subject in two groups is counted under each`;
  }
  return null;
}

// ------------------------------------------------------------------ the names a turn showed as a dataset

/** The values of a result's dataset column (a table per dataset): the names it showed as datasets. */
export function datasetRows(body: unknown): string[] {
  const b = rec(body);
  const cols = (Array.isArray(b.columns) ? b.columns : []).map((c) =>
    typeof c === "string" ? c : String(rec(c).name ?? ""),
  );
  const at = cols.flatMap((c, i) => (c === "dataset" || c.endsWith(".dataset") ? [i] : []));
  if (at.length === 0) return [];
  const out = new Set<string>();
  for (const r of Array.isArray(b.rows) ? b.rows : [])
    if (Array.isArray(r))
      for (const i of at) if (typeof r[i] === "string" && r[i].trim()) out.add((r[i] as string).trim());
  return [...out];
}

/** The datasets a draft names in a clause on the field dataset. */
export function datasetClauses(text: string): string[] {
  const doc = readDraft(text);
  return doc ? datasetsAsked(doc) : [];
}

/**
 * Keep the names a result of this turn showed as a dataset (2026-12-06). The first result a turn reads starts the
 * list again, so what the next turn reads is what the last turn that read a result showed; a turn that read none
 * leaves it as it was.
 */
export function noteShown(convo: Pick<ConversationState, "shown" | "turns">, names: readonly string[]): void {
  if (convo.shown.turn !== convo.turns) convo.shown = { turn: convo.turns, names: [] };
  for (const n of names) if (!convo.shown.names.includes(n)) convo.shown.names.push(n);
}

// ------------------------------------------------------------------ a cohort the summary's line answers

/** What the words ask that a cohort's line cannot hold: a kind of scan, a score, an age, a time, a first or a latest. */
const NARROWER = ["imaging", "clinical", "age", "time", "near", "ordinal"];

/**
 * The cohorts the words name whose summary line says how their members joined: what such a line answers. None where
 * the words ask something narrower than the line holds (a kind of scan, a score, an age, a time), which is drafted.
 */
export function cohortsAnswered(
  message: string,
  cohorts: readonly CatalogCohort[] | undefined,
  asDataset: readonly string[] = [],
): CatalogCohort[] {
  const idioms = idiomsOfQuestion(message);
  if (NARROWER.some((i) => idioms.has(i))) return [];
  return (cohorts ?? []).filter(
    (c) =>
      typeof c?.name === "string" &&
      !asDataset.some((d) => d.toLowerCase() === c.name.toLowerCase()) &&
      namesOneOf(message, [c.name]) &&
      membershipText(c) !== null,
  );
}

/**
 * The hint for words that name a cohort whose summary line holds its members, how they joined, their tiers and who
 * it shares (2026-12-06): "tell me about" such a cohort, how many sites it has and how many members each, are that
 * line, with no question drafted; anything narrower is drafted.
 */
export function cohortHint(cohorts: readonly CatalogCohort[], then: string): string {
  const lines = cohorts.map((c) => cohortLine(c)).join("; and ");
  return `Hint from the words: they name a cohort whose line in the summary says ${lines}. What it holds (the members, each subject once; how many joined through each dataset, a site's bring-in, or by hand; the tiers; the members another cohort shares) is answered from that line, with no question drafted, and "tell me about" the cohort is that line in plain words. ${then}`;
}

/** Whether an answer states a number of the cohort lines the hint gave: an answer from the summary, which needs no question. */
export function citesCohort(answer: string, cohorts: readonly CatalogCohort[]): boolean {
  // the line's counts only (members, each way in, the tiers, each cohort shared), never digits of a reason's text;
  // a count under ten, such as "2 sites" would match, says nothing of where an answer came from
  const own = new Set<number>();
  const add = (x: unknown) => {
    const n = whole(x);
    if (n !== null && n >= 10) own.add(n);
  };
  for (const c of cohorts) {
    add(c.members);
    for (const j of Array.isArray(c.joined) ? c.joined : []) add(rec(j).members);
    for (const v of Object.values(rec(c.tiers))) add(v);
    for (const s of Array.isArray(c.shared) ? c.shared : []) add(rec(s).members);
  }
  for (const n of own) if (states(answer, n)) return true;
  return false;
}

/**
 * The cohorts as the cohorts door lists them, each with how its members joined, their tiers and who it shares, in a
 * few words, from the door's own row where it gives them, else from the catalog's (2026-12-06); as they were where
 * neither does.
 */
export function withMembership<T extends { name: string }>(
  listed: readonly T[],
  body: unknown,
  catalog: readonly CatalogCohort[] | undefined,
): (T & { membership?: string })[] {
  const rows = Array.isArray(body) ? body : rec(body).cohorts;
  const raw = (Array.isArray(rows) ? rows : []).map(rec);
  return listed.map((c) => {
    const own = raw.find((r) => r.name === c.name);
    const text =
      (own ? membershipText(own as unknown as CatalogCohort) : null) ??
      membershipText((catalog ?? []).find((x) => x.name === c.name) ?? { name: c.name });
    return text ? { ...c, membership: text } : { ...c };
  });
}
