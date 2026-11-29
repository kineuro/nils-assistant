// SPDX-License-Identifier: AGPL-3.0-only
// A weighting written with a star (2026-11-29, from a trial): asked for "a
// T2*w image", two chats of three wrote the plain weighting that the name
// holds without its star. The star is the whole difference between the two
// values, and a tokenizer that drops it reads the one as the other. Held
// here, before a draft reaches the registry: where the person's words name a
// value by a label or a word that carries a star, and a stack set asks the
// value named the same without the star while no set asks the starred one,
// the draft goes back once a turn with the clause to write.
//
// Nothing of any value is written here: the labels, the words and the axes
// are the catalog's.

import type { Catalog } from "../stations/prelude.ts";

type Clause = [string, Record<string, unknown>, ...unknown[]];
const isMap = (x: unknown): x is Record<string, unknown> =>
  Boolean(x) && typeof x === "object" && !Array.isArray(x);
const isClause = (x: unknown): x is Clause =>
  Array.isArray(x) && x.length >= 2 && typeof x[0] === "string" && isMap(x[1]);

const fold = (s: string): string => s.toLowerCase().replace(/\s+/gu, " ").trim();

/** Whether the words hold a name as written: case and spaces folded, never inside a longer word. */
function says(message: string, name: string): boolean {
  const esc = fold(name)
    .replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")
    .replace(/ /gu, "\\s*");
  return new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, "iu").test(message);
}

/** The values of an axis a stack set's clauses name: `=`, `has` and `in` over that axis, read anywhere in its where. */
function namedOn(where: unknown, axis: string, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(where) && !isClause(where)) {
    for (const c of where) namedOn(c, axis, out);
    return out;
  }
  if (!isClause(where)) return out;
  const args = where.slice(2);
  if (
    ["=", "has", "in"].includes(where[0]) &&
    args.some((a) => isClause(a) && a[0] === "axis" && a[2] === axis)
  )
    for (const a of args)
      for (const v of Array.isArray(a) && !isClause(a) ? a : [a])
        if (typeof v === "string") out.add(v.toLowerCase());
  if (["and", "or"].includes(where[0])) for (const a of args) namedOn(a, axis, out);
  return out;
}

/**
 * The axes whose own value makes a set ask another image (a FLAIR, a construct, a technique): a set that names one
 * beside the plain value is no misreading of the starred one. The kinds of scan, the body and the other filters
 * are not among them.
 */
const IMAGE_AXES = ["modifier", "construct", "technique", "provenance", "contrast_mix", "base_basis"];

export interface StarredFault {
  key: string;
  why: string;
  next: string;
}

/**
 * What a draft does wrong where the person's words name a value by a starred label or word (T2*w) and a stack set
 * asks the value named the same without the star (T2w) while no stack set asks the starred value. One fault per
 * such value, with the clause to write. Empty where the catalog lists no starred name the words hold.
 */
export function starredFaults(
  doc: Record<string, unknown>,
  message: string,
  cat: Catalog | null | undefined,
): StarredFault[] {
  if (!cat?.axes?.length || !isMap(doc.sets) || !message.includes("*")) return [];
  const stacks = Object.entries(doc.sets).filter(([, s]) => isMap(s) && s.grain === "stack");
  if (stacks.length === 0) return [];
  const out: StarredFault[] = [];
  for (const a of cat.axes) {
    const names = (x: (typeof a.values)[number]): string[] =>
      [x.id, x.label, x.stored, ...(x.aliases ?? []), ...(x.terms ?? [])].filter(
        (n): n is string => typeof n === "string" && n !== "",
      );
    for (const starred of a.values) {
      const said = names(starred).filter((n) => n.includes("*") && says(message, n));
      if (said.length === 0) continue;
      // the value the starred name is without its star: the one whose label or id is the starred label, or a word
      // the person said, without the star (T2*w is T2w; a word T2* is T2)
      const plain = new Set(
        [starred.label, ...said]
          .filter((n): n is string => typeof n === "string" && n.includes("*"))
          .map((n) => fold(n.replace(/\*/gu, ""))),
      );
      const other = a.values.find(
        (x) =>
          x !== starred &&
          [x.id, x.label, ...(x.terms ?? [])].some((n) => typeof n === "string" && plain.has(fold(n))),
      );
      if (!other) continue;
      const own = new Set(names(starred).map((n) => n.toLowerCase()));
      const others = new Set(
        [other.id, other.label, other.stored].filter(Boolean).map((n) => String(n).toLowerCase()),
      );
      const sets = stacks.map(([n, s]) => {
        const where = (s as { where?: unknown }).where;
        return { n, where, held: namedOn(where, a.name) };
      });
      if (sets.some((s) => [...s.held].some((v) => own.has(v)))) continue;
      // a candidate asks the plain value and nothing of another image beside it: a 3D T2w FLAIR is a FLAIR
      const wrong = sets
        .filter((s) => [...s.held].some((v) => others.has(v)))
        .filter(({ where }) => !IMAGE_AXES.some((x) => x !== a.name && namedOn(where, x).size > 0))
        .map((s) => s.n);
      if (wrong.length === 0) continue;
      const label = starred.label ?? starred.id;
      out.push({
        key: `starred:${a.name}:${starred.id}`,
        why: `the person's words say ${said[0]}, which is ${a.name} ${starred.id} (${label}), and the set ${wrong.join(" and ")} asks ${a.name} ${other.id}: the star is the whole difference, and ${other.id} is another value`,
        next: `If ${wrong.join(" and ")} ${wrong.length > 1 ? "mean" : "means"} the ${label} image, write \`["=", {}, ["axis", {}, "${a.name}"], "${starred.id}"]\` there in place of the clause that names ${other.id}; a set that means another image stays as it is, and the ${label} image is asked by a set of its own.`,
      });
    }
  }
  return out;
}
