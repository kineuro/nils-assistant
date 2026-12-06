// SPDX-License-Identifier: AGPL-3.0-only
// The checks before a turn settles (one chat, 2026-10-09): the stations'
// own checks, keyed on the skill the turn activated (or the tool it used
// that belongs to it), and the plain-words check on the answer, run when the
// model would stop. A complaint sends the turn back once with what to fix;
// the second time the turn settles as it is, so a check can never loop.

import { VERBS } from "../host/ladder.ts";
import type { Seam } from "../seam/client.ts";
import type { HeldBack } from "../seam/shaped.ts";
import { heldReading, shapeCounts } from "../stations/identity-check.ts";
import { ladderStore } from "../stations/operator.ts";
import { saysNotThere } from "./datasets.ts";
import { overlapComplaint } from "./members.ts";
import { countsNotGiven, countsStated, noteNumbers } from "./numbers.ts";
import {
  answerOf,
  type ConversationState,
  keptDocument,
  runPlanned,
  runSteps,
  slowDocument,
  type TurnState,
} from "./state.ts";
import { alikePairs, EMPTIED_WARNING, NARROW_WARNING, PEOPLE_DROPPED } from "./tools.ts";
import { unplainWords } from "./words.ts";

const SQL =
  /\bselect\b[\s\S]{0,600}?\bfrom\b|\b(?:insert\s+into|delete\s+from|update\s+\w+\s+set|create\s+table|drop\s+table)\b/iu;
const PERSONAL = /\b(?:19|20)\d{6}-?\d{4}\b|\b\d+(?:\.\d+){5,}\b/u;

/** Words that say a value is not shown at the person's detail. */
const NOT_SHOWN =
  /\b(?:shapes?|detail|hidden|withheld|masked|not (?:shown|visible|known|available|open)|(?:does|do|did) not show|(?:does|do|did)n['\u2019]?t show|cannot (?:see|show|give|tell|share)|can['\u2019]?t (?:see|show|give|tell|share))\b/iu;
/** Who can give the access. */
const WHO_GIVES = /\badmin(?:istrator)?s?\b/iu;
/** A value as an answer gives one: a range, an age or a span of time, a year or a date. */
const VALUE =
  /\b\d+(?:[.,]\d+)?\s*(?:to|and|[-\u2013])\s*\d+(?:[.,]\d+)?\b|\b\d+(?:[.,]\d+)?\s*(?:years?|yrs?|y\/o|months?|weeks?|days?)\b|\baged? \d+|\b(?:19|20)\d{2}(?:-\d{2}){0,2}\b/iu;
/** Words of a column's name that say nothing of what it holds. */
const GENERIC = new Set([
  "min",
  "max",
  "avg",
  "mean",
  "sum",
  "total",
  "count",
  "share",
  "all",
  "per",
  "the",
  "and",
  "subject",
  "subjects",
  "session",
  "sessions",
  "stack",
  "stacks",
  "scan",
  "scans",
]);

/** The words of the columns' names that say what they hold: `age_first` holds an age at a first visit. */
export function columnWords(columns: readonly string[]): string[] {
  const words = columns.flatMap((c) => c.toLowerCase().split(/[^a-z]+/u));
  return [...new Set(words.filter((w) => w.length >= 3 && !GENERIC.has(w)))];
}

/** The value an answer gives in a sentence about columns that came back as shapes; null when it gives none. */
export function valueGiven(answer: string, shaped: readonly string[]): string | null {
  const words = columnWords(shaped);
  for (const sentence of answer.split(/(?<=[.!?;:])\s+/u)) {
    const lower = sentence.toLowerCase();
    if (!words.some((w) => new RegExp(`\\b${w}`, "u").test(lower))) continue;
    const m = VALUE.exec(sentence);
    if (m) return m[0];
  }
  return null;
}

/**
 * What is wrong with an answer about columns that came back as shapes at the person's detail (record 55 K7,
 * 2026-10-12): it may state or guess no value of them, and says plainly that the person's detail does not show
 * them and that an admin can give that access; null when it does. A plain reader was once told "ages 21 to 61",
 * which the model had made up.
 */
export function shapedComplaint(answer: string, shaped: readonly string[]): string | null {
  if (shaped.length === 0 || answer.trim() === "") return null;
  const given = valueGiven(answer, shaped);
  if (given === null && NOT_SHOWN.test(answer) && WHO_GIVES.test(answer)) return null;
  const [these, it] = shaped.length === 1 ? ["the column", "it"] : ["the columns", "them"];
  return `${these} ${shaped.join(", ")} came back as shapes at this person's detail, so no value of ${it} is known${given === null ? "" : ` (the answer gives ${given})`}: never state or guess one; say plainly that their detail does not show ${it}, and that an admin can give that access`;
}

/** Asked what the chat would look for: the question is still drafted, so the person has it and its count. */
const WOULD_LOOK =
  /\bwhat (?:would|will|do|should) you (?:look|search) (?:for|at)\b|\bhow would you (?:find|look for|search for)\b/iu;

/** Words that say a value was held back. */
const HELD_SAID =
  /\b(?:held back|withheld|withhold|not (?:shown|given|reported|available)|(?:is|are|was|were) hidden|suppressed|left out|left blank|blank|null|not disclosed)\b/iu;
/** Why: the group is too small. */
const HELD_WHY = /\b(?:5|five)\b|\btoo (?:few|small)\b|\bsmall(?:er)? (?:group|number)s?\b|\bfewer\b/iu;

/**
 * What is wrong with an answer about columns whose values were held back at the person's detail (record 55 K7, the
 * ruling on aggregates of 2026-10-12): a group's mean, spread or count of distinct values of an age is null where
 * the group holds fewer than 5 subjects. The answer says which values were held back and why, as it says what came
 * back as shapes; null when it does. That it states no held value is the rules' and the tool's line: the column's
 * other groups have values it may give.
 */
export function heldBackComplaint(answer: string, held: readonly HeldBack[]): string | null {
  if (held.length === 0 || answer.trim() === "") return null;
  if (HELD_SAID.test(answer) && HELD_WHY.test(answer)) return null;
  const whys = [...new Set(held.map((h) => h.why))].join("; ");
  return `some values of ${held.map((h) => h.column).join(", ")} were held back at this person's detail (${whys}) and are not known: say which values were held back and why, and never state or guess them`;
}

/** Words that take a held list for an empty one, or give it a size. */
const LIST_NONE =
  /\b(?:no|zero|0)\s+(?:rows?|results?|subjects?|scans?|sessions?|visits?|matches|people|one)\b|\bthere (?:are|is|were|was) no\b|\bnone\b|\bnothing\b|\bempty\b|\b(?:[1-4]|one|two|three|four)\s+(?:rows?|subjects?|scans?|sessions?|visits?|people)\b/iu;
const LIST_WHY = /^a list of fewer than 5\b/iu;

/**
 * What is wrong with an answer about a list held back whole at the person's detail (record 55 K7, small lists, the
 * ruling of 2026-10-13): an answer that lists 1 to 4 subjects a quasi identifying field chose has no row. The answer
 * says the list is held back to protect a small group; it never says the list has no rows, none, or how many. Null
 * when it does.
 */
export function heldListComplaint(answer: string, held: readonly HeldBack[]): string | null {
  if (!held.some((h) => LIST_WHY.test(h.why)) || answer.trim() === "") return null;
  if (LIST_NONE.test(answer))
    return "the list was held back at this person's detail to protect a small group: it is not empty and its size is not known; say it is held back to protect a small group, never no rows, none or a number";
  if (!/\bheld back\b|\bwithheld\b|\bnot shown\b/iu.test(answer))
    return "the list was held back at this person's detail to protect a small group: say so, and never that it has no rows, none or a number";
  return null;
}

export interface CheckContext {
  turn: TurnState;
  convo: ConversationState;
  conversation: string;
  /** The seam a document is validated through; null where none is open. */
  validate: ((document: number) => Promise<string | null>) | null;
  /** The skill the words looked like, when the person may use it (the turn's hint). */
  hinted?: string | null;
}

/** The skills a turn counts as active: those it activated, and those whose tools it used. */
export function activeSkills(t: TurnState): Set<string> {
  const s = new Set(t.skills);
  if (t.drafted.length) s.add("find-data");
  for (const p of t.proposed) {
    if (p.kind === "job_plan") s.add("plan-work");
    if (p.kind === "analysis_plan") s.add("plan-analysis");
    if (p.kind === "overlay") s.add("tune-sorting-words");
    if (p.kind === "identity_merge" || p.kind === "identity_rule") s.add("check-identities");
  }
  if (t.runs.length) s.add("read-run");
  return s;
}

/** The lines of an analysis plan that say who is skipped, routed or left out: a pipeline's own, or every step's of a workflow. */
export function skipsOf(details: Record<string, unknown>): string[] {
  if (Array.isArray(details.skipped_and_routed)) return details.skipped_and_routed.map(String);
  const plan = details.plan as { steps?: { lines?: unknown[] }[] } | null | undefined;
  return (plan?.steps ?? []).flatMap((s) => (Array.isArray(s.lines) ? s.lines.map(String) : []));
}

const SMALL = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

/** Whether an answer says a skip line's count: the number after the line's first colon, in digits or in words. */
export function countSaid(answer: string, line: string): boolean {
  const m = /:\s*(\d+)\b/u.exec(line);
  if (!m) return true;
  const n = Number(m[1]);
  const words = [m[1], ...(n < SMALL.length ? [SMALL[n]] : [])];
  return words.some((w) => new RegExp(`\\b${w}\\b`, "iu").test(answer));
}

/**
 * What is missing where the turn stored a question too slow for the chat: its job plan, where the turn never
 * tried to propose one, or its number in the answer. Null when nothing is, or the turn ended with a question.
 */
export function slowComplaint(t: TurnState, answer: string): string | null {
  const document = slowDocument(t);
  if (document === null || t.asked) return null;
  if (!runPlanned(t, document) && !t.tools.includes("propose_change"))
    return `document ${document} is stored and valid, and only too slow to count in the chat: raise its job plan with propose_change, kind job_plan, steps ${runSteps(document)}, then say it is stored as document ${document} and runs as a job once they approve the card`;
  return new RegExp(`\\b(?:document|question)s?\\s+(?:#\\s*)?${document}\\b`, "iu").test(answer)
    ? null
    : `the question is stored as document ${document}: name it by its number, and never say it was not stored`;
}

/**
 * What is wrong with an answer that states a count nothing the turn was given holds: a chat asked for subjects
 * added a count of sessions that was the subject count again, and one stated a total no result gave. Null when
 * every count it states is a number of the turn's results, the facts or the person's words, of an earlier turn of
 * the conversation, or the sum or the difference of two of those.
 */
export function countComplaint(answer: string, known: ReadonlySet<number>): string | null {
  const missing = countsNotGiven(answer, known);
  if (missing.length === 0) return null;
  const said = missing.map((c) => `"${c.text}"`).join(", ");
  const [it, is] = missing.length === 1 ? ["it", "is"] : ["them", "are"];
  return `the answer states ${said}, which no result of this turn holds: every number in the answer is one a result states (the count, the stage counts and drops of the diagnosis, the preview) or the facts give. Leave ${it} out; if the person needs ${it}, say ${it} ${is} another question`;
}

/**
 * What is wrong with an answer that states the count of a step of a question and not the question's own count
 * (2026-11-29): a chat answered with the counts after a step that the registry's default for the kinds of scan then
 * narrowed, and never named the question's count. For the questions the answer names (else the last drafted), where
 * no number the answer states is any stored question's own count of the turn and one is a step's count of that
 * question; null otherwise.
 */
export function stageComplaint(t: TurnState, answer: string): string | null {
  if (t.stages.length === 0 || answer.trim() === "" || t.asked) return null;
  const stated = countsStated(answer).map((c) => c.n);
  if (stated.length === 0) return null;
  const finals = new Set(t.stages.flatMap((s) => s.final));
  if (stated.some((n) => finals.has(n))) return null;
  const named = t.stages.filter((s) =>
    new RegExp(String.raw`\b(?:documents?|questions?)\b[^.!?]{0,40}?(?<!\d)${s.document}(?!\d)`, "iu").test(
      answer,
    ),
  );
  const last = keptDocument(t.drafted, answer);
  const about = named.length ? named : t.stages.filter((s) => s.document === last);
  for (const s of about) {
    const hit = s.steps.find((x) => stated.includes(x.n));
    if (!hit) continue;
    return `the answer states ${hit.n.toLocaleString("en-US")}, ${hit.at} (document ${s.document}); the question's count is ${s.final.map((n) => n.toLocaleString("en-US")).join(" and ")}: answer with the question's own count, and name a step's count only beside it`;
  }
  return null;
}

/** Words that say the steps of a question were not counted: a word of the steps beside a word of what is missing. */
const STEP = String.raw`\b(?:steps?|stages?)\b`;
const NOT_DONE = String.raw`(?:\bnot\b|n['\u2019]t\b|\bwithout\b|\bunchecked\b|\bleft out\b|\bmissing\b|\bran (?:out|past)\b)`;
const STEPS_SAID = new RegExp(`${STEP}[^.!?]{0,80}${NOT_DONE}|${NOT_DONE}[^.!?]{0,80}${STEP}`, "iu");

/**
 * What is wrong with an answer from a question whose stage counts the registry left out for time: it gives the
 * number as flatly as one checked step by step. The answer says the steps could not be counted in the time and
 * that the number is the question's own count; null when it does, or when every question it rests on (those it
 * names, else the last drafted) was counted whole.
 */
export function uncountedComplaint(t: TurnState, answer: string): string | null {
  if (t.uncounted.length === 0 || answer.trim() === "" || t.asked) return null;
  const named = t.uncounted.filter((d) =>
    new RegExp(String.raw`\b(?:documents?|questions?)\b[^.!?]{0,40}?(?<!\d)${d}(?!\d)`, "iu").test(answer),
  );
  const last = keptDocument(t.drafted, answer);
  const cut = named.length ? named : t.uncounted.filter((d) => d === last);
  if (cut.length === 0 || STEPS_SAID.test(answer)) return null;
  const which = cut.length === 1 ? `document ${cut[0]}` : `documents ${cut.join(" and ")}`;
  return `the steps of ${which} could not be counted in the time, so nothing checked ${cut.length === 1 ? "its number" : "their numbers"} step by step: say so in one plain sentence (the steps could not be counted in the time, and the number is the question's own count, unchecked step by step)`;
}

/**
 * What is missing from an answer to words that named a cohort and a dataset of one name without saying dataset
 * (the ruling of 2026-11-15): the question counted the cohort's members, and the answer says so in a clause.
 * Null when it does, when the turn drafted nothing, or for a follow-up, which the first answer already told.
 */
export function cohortSaidComplaint(t: TurnState, answer: string): string | null {
  const names = t.readings.filter((r) => r.as === "cohort" && !r.kept).map((r) => r.name);
  if (names.length === 0 || t.drafted.length === 0 || t.asked || answer.trim() === "") return null;
  if (/\bcohort(?:'s|\u2019s|s)?\b/iu.test(answer)) return null;
  const which = names.join(" and ");
  return `${which} is a cohort and a dataset of the same name, and the words do not say dataset, so the question counted the cohort's members: say so in one short clause (the members of the cohort ${which})`;
}

/**
 * What is wrong with an answer that rests on a question the registry warned about: its dates the wrong way round
 * (`reversed_dates`) or a sequence read after its rows were cut (`sequence_inherited`), which mean the count is not
 * what was asked, a filter narrower than the person's word (`narrow_value`), whose count is right only where the
 * words ask for the fine value alone, or a set emptied by two conditions that never hold together (`emptied_by`),
 * whose none is the answer only where the words put both on that item, or subjects counted through the kinds of scan the
 * registry adds by default (`people_dropped_by_default`), right only where the words ask for subjects with images and
 * the answer says so. Null when the question the answer keeps carries no such warning, or when the
 * model drafted again and the warning came a second time: then the tool told it to answer and say so, and nothing
 * loops. The turn is sent back by its checks once at most, so this complaint is made once.
 */
export function flawedComplaint(t: TurnState, answer: string): string | null {
  if (t.flawed.length === 0 || t.asked || answer.trim() === "") return null;
  const kept = keptDocument(t.drafted, answer);
  const codes = [...new Set(t.flawed.filter((f) => f.document === kept).map((f) => f.code))].filter(
    (c) => t.flawed.filter((f) => f.code === c).length === 1,
  );
  if (codes.length === 0) return null;
  // a filter narrower than the person's word: right only where the words ask for the fine value alone
  const narrow = codes.includes(NARROW_WARNING)
    ? `document ${kept} was stored with the warning ${NARROW_WARNING}: its filter names one fine value and kept a small share, where the wider value the warning names holds most of the rest. Unless the person's words ask for that one value alone, write the clause the warning's fix gave and draft it again, then answer from the new count; where they do, say in the answer which value was counted and that the wider one holds more`
    : null;
  // a set emptied by two conditions that never hold together: none only where the words put both on that item
  const emptied = codes.includes(EMPTIED_WARNING)
    ? `document ${kept} was stored with the warning ${EMPTIED_WARNING}: one of its sets keeps no row because two of its conditions never hold together. Unless the person's words put both on that item, leave out the clause the warning named (the item as a set of its own, with the conditions that do apply to it) and draft it again, then answer from the new count and say in one clause which condition was left off which item; where they do, say in the answer which two conditions never hold together`
    : null;
  // people counted through the default kinds of scan: right only where the words ask for people with images
  const dropped =
    codes.includes(PEOPLE_DROPPED) && !WITH_IMAGES.test(answer)
      ? `document ${kept} was stored with the warning ${PEOPLE_DROPPED}: the kinds of scan counted by default left out subjects with no such image. Unless the person's words ask only for subjects with images, count the subjects at the subject grain with no stack set and draft it again, then answer from the new count; where they do, say plainly that the count is of subjects with images of those kinds`
      : null;
  const wrong = codes.filter((c) => c !== NARROW_WARNING && c !== EMPTIED_WARNING && c !== PEOPLE_DROPPED);
  const count = wrong.length
    ? `document ${kept} was stored with the warning ${wrong.join(" and ")}, which means its count is not what was asked: mend the document as the warning's fix said and draft it again, then answer from the new count`
    : null;
  return [count, emptied, narrow, dropped].filter(Boolean).join("; ");
}

/** Words that say a count of people is of those with images of the kinds counted. */
const WITH_IMAGES =
  /\bwith (?:usable |any |such )?(?:images?|scans?)\b|\bwho (?:have|had|hold) (?:usable |any |such )?(?:images?|scans?)\b|\bimages? of (?:those|these|the|that) kinds?\b/iu;

/** A value as an answer may say it: its words whatever joins them (brain-neck, brain neck), a plural allowed. */
function valueSaid(answer: string, value: string): boolean {
  const words = value.split(/[^A-Za-z0-9]+/u).filter(Boolean);
  if (words.length === 0) return true;
  return new RegExp(`(?<![A-Za-z0-9])${words.join("[^A-Za-z0-9]{0,3}")}s?(?![A-Za-z0-9])`, "iu").test(answer);
}

/**
 * What is missing from an answer whose question the registry read wider than it was written: a fine value written
 * alone (`body_part = brain`) counted as its wider value (`body_region = head`). The answer says in a clause which
 * was counted, by the wider value's word. Null when it does, when the question the answer keeps was read as it was
 * written (drafted again with the clause that keeps the fine value alone), or when the turn ended with a question.
 */
export function widerSaidComplaint(t: TurnState, answer: string): string | null {
  if (t.widened.length === 0 || t.asked || answer.trim() === "") return null;
  const kept = keptDocument(t.drafted, answer);
  const missing = t.widened.filter((w) => w.document === kept && !valueSaid(answer, w.as_value));
  if (missing.length === 0) return null;
  const read = missing
    .map((w) => `${w.wrote} written alone as the wider ${w.as_axis} = ${w.as_value}`)
    .join(" and ");
  const word = missing.map((w) => w.as_value).join(" and ");
  return `the registry read ${read}, and document ${kept} counted that: say in one short clause which was counted, with the word ${word}`;
}

/**
 * What is missing from an answer whose question compares a maker, a scanner model, a station or a site with
 * spellings the registry stores: the answer says which spellings were counted. Null when it names each (up to
 * five; a longer list is said by its first ones), or when the turn stored no such question.
 */
export function spellingsComplaint(t: TurnState, answer: string): string | null {
  if (t.spellings.size === 0 || t.asked || answer.trim() === "") return null;
  const kept = keptDocument(t.drafted, answer);
  const counted = kept === undefined ? [] : (t.spellings.get(kept) ?? []);
  const must = counted.slice(0, 5);
  const low = answer.toLowerCase();
  const missing = must.filter((s) => !low.includes(s.toLowerCase()));
  if (missing.length === 0) return null;
  return `the question counted the spellings ${counted.map((s) => `"${s}"`).join(", ")}: say in the answer which spellings were counted, as they are stored`;
}

/** What is wrong with the turn as it would settle; empty when nothing is. */
export async function complaintsOf(c: CheckContext): Promise<string[]> {
  const out: string[] = [];
  const answer = answerOf(c.turn);
  const words = unplainWords(answer);
  if (words.length)
    out.push(
      `the answer uses words a person should not need: ${words.join(", ")}. Say it again in everyday words, without them`,
    );
  if (SQL.test(answer)) out.push("the answer carries SQL; say what was counted in words");
  // words written while tools still ran show as steps after an answer (2026-10-12: a quarter of flash-next's turns)
  if (
    process.env.ONE_CHAT_NARRATION_CHECK !== "0" &&
    c.turn.tools.length > 0 &&
    c.turn.texts.slice(0, -1).some((x) => x.trim() !== "")
  )
    out.push(
      "words were written before the last tool call was done; write nothing until the work is done, then the whole answer once",
    );
  if (PERSONAL.test(answer)) out.push("the answer carries an identifier value; leave it out");
  // a column that came back as shapes has no value the chat knows (record 55 K7, 2026-10-12)
  const shaped = shapedComplaint(answer, c.turn.shaped);
  if (shaped) out.push(shaped);
  // a value held back below detail quasi, a group under 5 subjects (record 55 K7, the ruling on aggregates)
  // a list held back whole says so, and is never said to be empty or of a size (record 55 K7, small lists)
  const list = heldListComplaint(answer, c.turn.heldBack ?? []);
  const held = list ? null : heldBackComplaint(answer, c.turn.heldBack ?? []);
  if (list) out.push(list);
  if (held) out.push(held);
  // a dataset the words name and the facts list is there: the chat once said it was not (2026-10-09)
  if (c.turn.datasets.length && saysNotThere(answer, c.turn.datasets))
    out.push(
      `the words name the dataset ${c.turn.datasets.join(" and ")}, which the registry holds: answer from its counts in the facts, and never say it is not there`,
    );
  const active = activeSkills(c.turn);
  // a shared name read as the cohort: the answer says so in a clause, so the person knows which was counted
  const members = cohortSaidComplaint(c.turn, answer);
  if (members) out.push(members);
  // a question stored with a warning that its count is not what was asked: never the one the answer rests on
  const flawed = flawedComplaint(c.turn, answer);
  if (flawed) out.push(flawed);
  // a table of people whose groups overlap: the answer gives the people once each and says so (2026-12-06)
  const overlap = overlapComplaint(c.turn, answer);
  if (overlap) out.push(overlap);
  // a fine value the registry read as its wider one: the answer says which was counted
  const wider = widerSaidComplaint(c.turn, answer);
  if (wider) out.push(wider);
  // a maker, a model, a station or a site named in the question: the answer says which spellings were counted
  const spelled = spellingsComplaint(c.turn, answer);
  if (spelled) out.push(spelled);
  // a question for data answered from memory: the person gets no question to keep, and the number is unchecked
  if (
    c.hinted === "find-data" &&
    !c.turn.asked &&
    ((active.size === 0 &&
      /\d/u.test(answer) &&
      !/\b(no|not|none|nothing|isn't|aren't|cannot|can't)\b/iu.test(answer)) ||
      // asked what the chat would look for, it still drafts the question (round 3), with find-data activated or not;
      // the words alone lost one run of three in rounds 3 and 4 (round 4's: the skill activated, nothing drafted)
      (WOULD_LOOK.test(c.turn.message) && c.turn.drafted.length === 0 && !c.turn.tools.includes("task")))
  )
    out.push(
      "this asks for data: activate the find-data skill and draft the question, so the number is the registry's and the person gets the question to keep",
    );
  if (active.has("find-data") && c.turn.drafted.length && c.validate) {
    const last = c.turn.drafted.at(-1) as number;
    const why = await c.validate(last);
    if (why)
      out.push(
        `the last question drafted (document ${last}) does not validate: ${why}. Fix it and draft again`,
      );
  }
  // a count the answer states is one the turn was given: never where earlier turns went unseen, or where the
  // turn worked numbers out in its workspace
  if (
    active.has("find-data") &&
    !c.convo.unseen &&
    !c.turn.asked &&
    !c.turn.tools.includes("analysis_table")
  ) {
    const known = new Set([...c.convo.known, ...c.turn.known]);
    // what the turn proposed and read of runs is given too
    noteNumbers(known, [c.turn.proposed.map((p) => p.details), c.turn.runs]);
    const count = countComplaint(answer, known);
    if (count) out.push(count);
  }
  // a step's count said where the question's own count is not (2026-11-29)
  const stage = stageComplaint(c.turn, answer);
  if (stage) out.push(stage);
  // the stage counts were left out for time: the answer says the number is unchecked step by step
  const uncounted = uncountedComplaint(c.turn, answer);
  if (uncounted) out.push(uncounted);
  // a valid question too slow for the chat is stored and runs as a job (2026-11-13): the turn raises its plan once,
  // and the answer names the document, never that nothing was stored
  const slow = slowComplaint(c.turn, answer);
  if (slow) out.push(slow);
  if (active.has("plan-work") && !c.turn.asked) {
    const plan = c.turn.proposed.find((p) => p.kind === "job_plan");
    if (!plan)
      out.push(
        "an instruction to act becomes a plan: propose it with propose_change, kind job_plan, or say in one sentence why it cannot be planned",
      );
    else {
      const id = plan.details.plan_id;
      const store = ladderStore();
      for (const s of typeof id === "string" && store ? store.steps(id) : [])
        if (!VERBS[s.verb]) out.push(`step ${s.n} names no verb the plan knows`);
    }
  }
  if (active.has("plan-analysis")) {
    const plan = c.turn.proposed.find((p) => p.kind === "analysis_plan");
    const pf = plan?.details.preflight as { units?: { ready?: number } } | null | undefined;
    const named = String(plan?.details.workflow ?? plan?.details.pipeline ?? "");
    if (plan && !answer.toLowerCase().includes(named.toLowerCase()))
      out.push(`say which ${plan.details.workflow ? "workflow" : "analysis"} it is: ${named}`);
    if (plan && typeof pf?.units?.ready === "number" && !answer.includes(String(pf.units.ready)))
      out.push(`restate the check's own number: ${pf.units.ready} units ready`);
    // record 57 P9: every session skipped, routed or left out is said with its count and its reason
    for (const line of plan ? skipsOf(plan.details) : [])
      if (!countSaid(answer, line)) out.push(`say this line's count and reason: ${line}`);
  }
  if (active.has("read-run")) {
    const r = c.turn.runs.at(-1);
    const a = answer.toLowerCase();
    if (r && r.failed > 0 && !a.includes(String(r.failed)))
      out.push(`say how many units failed: ${r.failed}, by reason`);
    for (const m of r?.metrics ?? [])
      if (!a.includes(m.toLowerCase())) out.push(`name the check on ${m} and its count`);
  }
  if (active.has("tune-sorting-words")) {
    const r = c.convo.rehearsal;
    const p = c.turn.proposed.find((x) => x.kind === "overlay");
    if (p && r) {
      const unknown = r.prediction.flip.filter((g) => !c.convo.groups.has(g));
      if (unknown.length)
        out.push(`the groups predicted to close are not ones the signals showed: ${unknown.join(", ")}`);
    }
  }
  if (active.has("check-identities")) {
    const a = answer.toLowerCase();
    const p = c.convo.probes.at(-1);
    const held = p ? c.convo.held.get(p.dataset) : undefined;
    if (p?.candidates && held?.length) {
      const reading = heldReading(held, p.candidates[0] ? shapeCounts(p.candidates[0]) : null);
      if (reading.map_needed && !/\bmap\b/u.test(a))
        out.push("identifiers of the rule's own kind are held: say a map releases them, with the word map");
      if (
        (reading.reading === "second_kind" || reading.reading === "mixed") &&
        !/second kind|another kind|other kind|unlike/u.test(a)
      )
        out.push("a held shape is unlike the rule's: say a second kind of identifier is on this dataset");
    }
    if (
      alikePairs(c.convo).length &&
      !c.turn.proposed.some((x) => x.kind === "identity_merge") &&
      p &&
      Date.now() - p.at < 600_000
    )
      out.push(
        "the probe found two subjects alike: propose their merge with propose_change, kind identity_merge",
      );
  }
  return out;
}

/** A document validated through the find seam: why it is not clean, or null. */
export function validator(seam: () => Seam): (document: number) => Promise<string | null> {
  return async (document) => {
    const a = await seam().call({
      method: "POST",
      path: "/api/ask/validate",
      body: { document_id: document, mode: "strict" },
      toolCallId: `check-${document}-${Date.now()}`,
      phase: "check",
    });
    if (a.kind !== "ok") return null;
    const b = a.body as { valid?: boolean; issues?: unknown[] };
    return b.valid === false || (b.issues?.length ?? 0) > 0
      ? JSON.stringify(b.issues ?? []).slice(0, 300)
      : null;
  };
}

/**
 * Whether a turn would end with something the person can read: its words, a question it asked, or a change it
 * proposed on a card (2026-10-12). A turn once ended with its steps and nothing else.
 */
export function readable(t: TurnState): boolean {
  return answerOf(t) !== "" || t.asked || t.proposed.length > 0;
}

/** The signal that sends back a turn that wrote nothing the person can read. */
export const SILENT_BACK =
  "Before you finish: you have written nothing the person can read. Answer them now, in plain words, with what you have; if something is missing or cannot be done here, say what and what they can do instead.";

/** The signal that sends a turn back: what to fix, and that the new answer replaces the old. */
export function sendBack(complaints: string[]): string {
  return `Before you finish: ${complaints.join("; ")}. Then give the person the whole answer again in plain words; it replaces the one before.`;
}
