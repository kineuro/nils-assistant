// SPDX-License-Identifier: AGPL-3.0-only
// The lookup of an acquisition family (2026-11-28). The registry's pack says
// how each family of images is filed: what one acquisition leaves in a
// session, and the clauses that find each of those images. The catalog
// serves the families, and here the one a person's words name is found and
// shown whole, with clauses a document can copy. Nothing of any family is
// written here: its words, its images and its clauses are the pack's, so a
// family is added or changed by a pack release and no code changes.
//
// Where the words name no sorting value and no family, the scanners' own
// header text (the series description, the protocol name) is the last place
// to look; what is found there is said as header text, never as a sorting
// value.

import { type Family, familyLine } from "../stations/prelude.ts";

export { familyLine };

/** The most characters of families one search answers: a family whole where it fits, its parts in order where not. */
export const FAMILY_CHARS = 4000;
/** The most header texts one field answers a search with, and the most characters of each. */
export const HEADER_VALUES = 8;
export const HEADER_VALUE_CHARS = 80;
/** The text fields of a stack a scanner's own words are looked for in, where the catalog lists them. */
export const HEADER_TEXT_FIELDS: readonly string[] = ["text_series_description", "text_protocol_name"];

/** A word or a name with case, spaces, hyphens and every other mark folded away: `Glow-Weighted` is `glowweighted`. */
export const folded = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/gu, "");

/**
 * Every run of up to five neighbouring words of a search, folded, so a name of several words is found however the
 * person joins them ("glow weighted", "glow-weighted", "GlowWeighted"); a plural of a longer run is also its
 * singular.
 */
function runsOf(words: string): Set<string> {
  const ws = words
    .split(/\s+/u)
    .map(folded)
    .filter((w) => w !== "");
  const out = new Set<string>();
  for (let i = 0; i < ws.length; i++)
    for (let n = 1; n <= 5 && i + n <= ws.length; n++) {
      const run = ws.slice(i, i + n).join("");
      out.add(run);
      if (run.length > 3 && run.endsWith("s")) out.add(run.slice(0, -1));
    }
  return out;
}

/** The names a family is found by: its id, each of its terms, its label and the parts of it in or before brackets. */
function namesOf(f: Family): string[] {
  const label = typeof f.label === "string" ? f.label : "";
  return [f.family, ...(f.terms ?? []), label, ...label.split(/[()[\],;]/u)].filter(
    (n): n is string => typeof n === "string" && folded(n).length >= 2,
  );
}

/** A family a search's words name: the names of it they hold, and the ids of its images they hold. */
export interface FamilyFound {
  family: Family;
  by: string[];
  products: string[];
}

/**
 * The families a search's words name, by a family's id, one of its terms or its label, or by the id of one of its
 * images; case, spaces and hyphens folded, a name found only as whole words. Those named by their own word come
 * first, then those found by an image's id alone, each in the catalog's order.
 */
export function familiesFound(families: readonly Family[] | undefined, words: string): FamilyFound[] {
  const runs = runsOf(words);
  if (runs.size === 0) return [];
  const out: FamilyFound[] = [];
  for (const f of families ?? []) {
    if (!f || typeof f.family !== "string") continue;
    const by = [...new Set(namesOf(f).filter((n) => runs.has(folded(n))))];
    const products = (f.products ?? [])
      .map((p) => p?.id)
      .filter((id): id is string => typeof id === "string" && folded(id).length >= 2 && runs.has(folded(id)));
    if (by.length || products.length) out.push({ family: f, by, products });
  }
  return [...out.filter((x) => x.by.length), ...out.filter((x) => !x.by.length)];
}

/** A clause or a list of clauses as a document writes it: `["=", {}, ["axis", {}, "base"], "T2w"]`. */
export function clauseText(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(clauseText).join(", ")}]`;
  if (x && typeof x === "object")
    return `{${Object.entries(x)
      .map(([k, v]) => `${k}: ${clauseText(v)}`)
      .join(", ")}}`;
  return typeof x === "string" ? JSON.stringify(x) : String(x);
}

const sentence = (s: unknown): string => {
  const t = typeof s === "string" ? s.replace(/\s+/gu, " ").trim() : "";
  return t === "" || /[.!?]$/u.test(t) ? t : `${t}.`;
};

/**
 * The families found, as a search answers them: each whole, one line a part, every line saying which family it is
 * of. Its head (label, what it is, the words it is known by), then each image it leaves with what it is, whether the
 * scanner acquired it and the clauses that find it, then what the header text tells, then its worked examples. A
 * family found by an image's id alone shows that image and names the others. Bounded: what does not fit in the
 * budget is counted, with how to ask for one image alone.
 */
export function familyLines(found: readonly FamilyFound[], budget = FAMILY_CHARS): string[] {
  const out: string[] = [];
  let used = 0;
  for (const { family: f, by, products } of found) {
    const all = (f.products ?? []).filter((p) => p && typeof p.id === "string");
    const first = all.filter((p) => products.includes(p.id));
    const shown = by.length ? [...first, ...all.filter((p) => !products.includes(p.id))] : first;
    const terms = (f.terms ?? []).filter((t) => typeof t === "string");
    const parts: string[] = [
      [
        `family ${f.family}: ${sentence(f.label ?? f.family)}`,
        sentence(f.summary),
        terms.length ? `Known as: ${terms.join(", ")}.` : "",
        all.length ? `Its images: ${all.map((p) => p.id).join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      ...shown.map((p) =>
        [
          `family ${f.family}, image ${p.id}${p.acquired === true ? " (acquired by the scanner)" : p.acquired === false ? " (computed or made from others, not acquired)" : ""}:`,
          sentence(p.what),
          Array.isArray(p.where) && p.where.length
            ? `Found by a stack set whose where holds all of: ${clauseText(p.where)}.`
            : "",
          p.note ? `Note: ${sentence(p.note)}` : "",
        ]
          .filter(Boolean)
          .join(" "),
      ),
    ];
    if (by.length) {
      for (const r of f.raw ?? [])
        if (r && typeof r.field === "string")
          parts.push(
            `family ${f.family}, header text ${r.field} (the scanners' own words, never a sorting value): ${sentence(r.what)}`,
          );
      for (const a of f.ask ?? [])
        if (a && typeof a.sets === "string" && a.sets.trim())
          parts.push(
            `family ${f.family}, a worked example${a.words ? ` for "${a.words}"` : ""}, the sets of its document:\n${a.sets.trimEnd()}${a.note ? `\nNote: ${sentence(a.note)}` : ""}`,
          );
    }
    let left = 0;
    for (const p of parts) {
      if (used + p.length > budget) left += 1;
      else {
        out.push(p);
        used += p.length;
      }
    }
    if (left)
      out.push(
        `family ${f.family}: ${left} more ${left === 1 ? "part" : "parts"} of it did not fit here. Search one image by its id alone (${all.map((p) => p.id).join(", ")}) for that image.`,
      );
  }
  return out;
}

/** The little words of a search that are looked for in no header text. */
const STOP = new Set([
  "and",
  "or",
  "of",
  "the",
  "to",
  "in",
  "on",
  "with",
  "for",
  "at",
  "by",
  "scan",
  "scans",
]);

/**
 * The header texts of a field that hold a search's words: a value is found when one of its words begins with a
 * word of the search of at least three characters, or holds one of at least five anywhere, case and marks folded
 * (so "age" finds no "average"); those that hold more of the words come first, then in the order the registry gave
 * them. At most `HEADER_VALUES`, each cut at `HEADER_VALUE_CHARS`.
 */
export function headerMatches(values: readonly string[], words: string): string[] {
  const ws = [
    ...new Set(
      words
        .split(/\s+/u)
        .map(folded)
        .filter((w) => w.length >= 3 && !STOP.has(w)),
    ),
  ];
  if (ws.length === 0) return [];
  const holds = (value: string, w: string): boolean =>
    value
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .some((t) => t.startsWith(w)) ||
    (w.length >= 5 && folded(value).includes(w));
  return values
    .map((v, i) => ({ v, i, n: ws.filter((w) => holds(v, w)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, HEADER_VALUES)
    .map((x) => (x.v.length > HEADER_VALUE_CHARS ? `${x.v.slice(0, HEADER_VALUE_CHARS)}…` : x.v));
}

/** What a search answers of one field's header texts that hold its words. */
export function headerLine(field: string, matches: readonly string[]): string {
  return `header text ${field} (the scanners' own words, never a sorting value; counted with ["contains", {}, ["field", {}, "${field}"], "<text>"] on a stack set): ${matches.map((m) => JSON.stringify(m)).join(", ")}`;
}
