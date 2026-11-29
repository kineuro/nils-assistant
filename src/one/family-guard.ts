// SPDX-License-Identifier: AGPL-3.0-only
// An image of a family is asked under that family (2026-11-28, a ruling).
// A person who names an acquisition family and asks for one of its images
// means the image of that family's own acquisition. Asked by a weighting or
// a construct alone, the count also holds what other sequences share: a
// phase image is left by more than one kind of acquisition, and so is a
// magnitude of one weighting. The registry recognises the family of a stack
// in a field of its own, and the pack's family files carry a clause on it in
// each image's clauses. Held here, before a draft reaches the registry:
// where the person's words name a family whose images carry that clause, a
// stack set that asks for one of them without it goes back, once a turn,
// with the clause to add and the set it goes on.
//
// Nothing of any family is written here. The families, their words, their
// images and the clause are the catalog's; a registry that serves no such
// field, or families without the clause, is not held to anything.

import type { Catalog, Family } from "../stations/prelude.ts";
import { clauseText, familiesFound } from "./families.ts";

/** The field of a stack that holds the acquisition family the registry recognised. */
export const FAMILY_FIELD = "acquisition_family";

type Clause = [string, Record<string, unknown>, ...unknown[]];
const isMap = (x: unknown): x is Record<string, unknown> =>
  Boolean(x) && typeof x === "object" && !Array.isArray(x);
const isClause = (x: unknown): x is Clause =>
  Array.isArray(x) && x.length >= 2 && typeof x[0] === "string" && isMap(x[1]);

/** What a plain comparison holds: what it compares, by name (an axis, a field or a derived field), and with which values. */
interface Held {
  ref: string;
  values: string[];
  clause: Clause;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The values an argument stands for: a literal, a list of literals, or a parameter's value or list. */
function valuesOf(x: unknown, params: unknown): string[] {
  if (typeof x === "string" || typeof x === "number") return [String(x)];
  if (isClause(x) && x[0] === "param" && typeof x[2] === "string") {
    const p = isMap(params) ? params[x[2]] : null;
    return valuesOf(isMap(p) ? p.value : p, null);
  }
  if (Array.isArray(x) && !isClause(x)) return x.flatMap((y) => valuesOf(y, params));
  return [];
}

/** A clause that says a set's rows hold a value (`=`, `has`, `in` over an axis, a field or a derived field); null for any other. */
function heldOf(c: unknown, params: unknown): Held | null {
  if (!isClause(c) || !["=", "has", "in"].includes(c[0])) return null;
  const args = c.slice(2);
  const refs = args.filter(
    (a): a is Clause =>
      isClause(a) && ["axis", "field", "derived"].includes(a[0]) && typeof a[2] === "string",
  );
  if (refs.length !== 1) return null;
  const values = args.filter((a) => a !== refs[0]).flatMap((a) => valuesOf(a, params));
  return values.length ? { ref: String((refs[0] as Clause)[2]), values, clause: c } : null;
}

/** The clauses of a `where` that must all hold: its list, with an `and` inside it opened. */
function conjuncts(where: unknown): unknown[] {
  const list = Array.isArray(where) && !isClause(where) ? where : where === undefined ? [] : [where];
  return list.flatMap((c) => (isClause(c) && c[0] === "and" ? conjuncts(c.slice(2)) : [c]));
}

/** What a set's rows hold: its own `where` and that of every set it is drawn `from`. */
function heldBy(
  name: string,
  sets: Record<string, unknown>,
  params: unknown,
  seen = new Set<string>(),
): Held[] {
  const s = sets[name];
  if (!isMap(s) || seen.has(name) || seen.size > 8) return [];
  seen.add(name);
  const own = conjuncts(s.where).flatMap((c) => heldOf(c, params) ?? []);
  return typeof s.from === "string" ? [...own, ...heldBy(s.from, sets, params, seen)] : own;
}

/**
 * How the catalog names a value, so that two spellings of one value compare as one: on an axis, the identity of
 * the value that carries the written word as its identity, its label, what a row stores or a name it had before,
 * or as a word a person knows it by where one value alone lists it; case folded. Any other value, and a value of a
 * field, is its own name in lower case.
 */
function namer(cat: Catalog): (ref: string, value: string) => string {
  const byAxis = new Map<string, Map<string, string>>();
  for (const a of cat.axes ?? []) {
    const names = new Map<string, string>();
    const known = new Map<string, Set<string>>();
    for (const x of a.values ?? []) {
      for (const n of [x.id, x.label, x.stored, ...(x.aliases ?? [])])
        if (typeof n === "string" && n !== "" && !names.has(n.toLowerCase()))
          names.set(n.toLowerCase(), x.id);
      for (const t of x.terms ?? [])
        if (typeof t === "string" && t !== "")
          known.set(t.toLowerCase(), (known.get(t.toLowerCase()) ?? new Set()).add(x.id));
    }
    // a word a person knows a value by names it only where no other value of the axis lists the same word
    for (const [t, ids] of known) if (ids.size === 1 && !names.has(t)) names.set(t, [...ids][0] as string);
    byAxis.set(a.name, names);
  }
  return (ref, value) => byAxis.get(ref)?.get(value.toLowerCase()) ?? value.toLowerCase();
}

/** One family as the guard reads it: its clause on the family field, and for each image what else finds it. */
interface Guarded {
  family: Family;
  clause: Clause;
  values: string[];
  images: Image[];
}

/** One image of a family as the guard reads it. */
interface Image {
  id: string;
  /**
   * Its own clauses: the plain comparisons it holds beside the family and beside the kinds of scan a question
   * counts. A set that holds every one of them asks for this image, whatever else it holds.
   */
  own: Held[];
  /**
   * What it says its rows do not hold (`not` over a plain comparison). No set is asked to write these; they tell
   * this image from another of the family that holds the same own clauses and one thing more.
   */
  never: Held[];
}

/**
 * A family as the guard reads it, or null where its images carry no clause on the family field (an older pack).
 * An image's own clauses leave out the family's clause, any clause on an axis the catalog declares a default for
 * (the kinds of scan a question counts) and every `not` clause: the first two say nothing of which image it is,
 * and a `not` is nothing a question need write. An image with no own clause left matches no set.
 */
function guarded(f: Family, cat: Catalog): Guarded | null {
  const general = new Set((cat.axes ?? []).filter((a) => a.ask_default?.length).map((a) => a.name));
  let clause: Clause | null = null;
  const values = new Set<string>();
  const images: Image[] = [];
  for (const p of f.products ?? []) {
    if (!p || typeof p.id !== "string") continue;
    const all = conjuncts(p.where);
    const held = all.flatMap((c) => heldOf(c, null) ?? []);
    const own = held.filter((h) => h.ref !== FAMILY_FIELD && !general.has(h.ref));
    const never = all.flatMap((c) => (isClause(c) && c[0] === "not" ? (heldOf(c[2], null) ?? []) : []));
    for (const h of held)
      if (h.ref === FAMILY_FIELD) {
        clause = clause ?? h.clause;
        for (const v of h.values) values.add(v);
      }
    if (own.length) images.push({ id: p.id, own, never });
  }
  return clause ? { family: f, clause, values: [...values], images } : null;
}

/** The words that say what follows is left out, where they stand right before a family's name. */
const LEFT_OUT =
  /\b(?:not|no|non|never|without|excluding|excludes?|except|other than|apart from|aside from|rather than|instead of)\b[^.;:!?]{0,24}$/iu;

/**
 * Whether a message names a family to ask for it: one of the names found stands somewhere in it without a word of
 * leaving out right before it ("not", "without", "other than"). A name that cannot be found again as it was
 * written counts as asked for.
 */
export function asksFor(message: string, names: readonly string[]): boolean {
  let seen = false;
  for (const n of names) {
    const words = n.split(/[^A-Za-z0-9]+/u).filter(Boolean);
    if (words.length === 0) continue;
    const re = new RegExp(`(?<![A-Za-z0-9])${words.join("[^A-Za-z0-9]*")}s?(?![A-Za-z0-9])`, "giu");
    for (const m of message.matchAll(re)) {
      seen = true;
      if (!LEFT_OUT.test(message.slice(Math.max(0, m.index - 40), m.index))) return true;
    }
  }
  return !seen;
}

/** One fault of a draft against the family the person's words name. */
export interface FamilyFault {
  key: string;
  why: string;
  next: string;
}

/**
 * What a draft asks of a family the person's words name without the family's own clause. For each family the
 * message names by one of its words (its terms, its label, its id; never by a word of leaving out alone) whose
 * images carry a clause on the family field:
 *
 * - a stack set that holds every one of an image's own clauses and no clause on the family field asks for that
 *   image by what other sequences share, whatever else it holds, unless another stack set already asks for that
 *   very image with the family's clause (a set that holds what the image says it never holds is not that image:
 *   the phase of a family, asked under it, does not stand for the magnitude);
 * - where no set is found so and no stack set of the draft holds the family's clause at all, the family is asked
 *   for by something else, and the fault names the clause without a set.
 *
 * Every such set is named in one fault. A family goes back once a turn (`family:<id>`); after that, a draft of
 * the turn that still has such sets goes back once more for those sets (`family:<id>:<sets>`, in `sent`), so a
 * draft that mended one set and not another is held, and a set left as it is after it was named twice goes on.
 *
 * Empty where the catalog lists no such field, where no family named carries the clause, or where the draft has
 * no stack set; and for a family in `emptied`, whose own clause kept no stack in a draft of the turn.
 */
export function familyFaults(
  doc: Record<string, unknown>,
  message: string,
  cat: Catalog | null | undefined,
  sent: ReadonlySet<string> = new Set(),
  emptied: ReadonlySet<string> = new Set(),
): FamilyFault[] {
  if (!cat?.families?.length || !isMap(doc.sets)) return [];
  const listed =
    (cat.levels ?? []).some((l) => l.fields.some((f) => f.path === FAMILY_FIELD)) ||
    (cat.derived ?? []).some((d) => d.name === FAMILY_FIELD);
  if (!listed) return [];
  const sets = doc.sets;
  const stacks = Object.keys(sets).filter(
    (n) => isMap(sets[n]) && (sets[n] as { grain?: unknown }).grain === "stack",
  );
  if (stacks.length === 0) return [];
  const held = new Map(stacks.map((n) => [n, heldBy(n, sets, doc.params)]));
  const name = namer(cat);
  // whether a set's rows hold a clause: a comparison of the same thing with nothing but values the clause names
  const holds = (set: readonly Held[], h: Held): boolean =>
    set.some(
      (g) =>
        g.ref === h.ref && g.values.every((v) => h.values.some((w) => name(h.ref, v) === name(h.ref, w))),
    );
  const out: FamilyFault[] = [];
  for (const found of familiesFound(cat.families, message)) {
    if (found.by.length === 0 || !asksFor(message, found.by)) continue;
    const g = guarded(found.family, cat);
    if (!g) continue;
    // a family whose own clause already kept no stack this turn: a later draft may look by what else tells it (the
    // provenance of its images), and the answer says the family gave none
    if (g.values.some((v) => emptied.has(v.toLowerCase()))) continue;
    const label = g.family.label ?? g.family.family;
    const ofFamily = (n: string): boolean =>
      (held.get(n) ?? []).some(
        (h) => h.ref === FAMILY_FIELD && h.values.some((v) => g.values.some((w) => same(v, w))),
      );
    const asks = (n: string, image: Image): boolean => image.own.every((h) => holds(held.get(n) ?? [], h));
    // a set asked under the family is that very image when it holds nothing the image says it never holds
    const isThat = (n: string, image: Image): boolean =>
      asks(n, image) && !image.never.some((h) => holds(held.get(n) ?? [], h));
    const bare: { set: string; images: Image[] }[] = [];
    for (const n of stacks) {
      // a set asked under a family, this one or another, is not asked by what sequences share
      if ((held.get(n) ?? []).some((h) => h.ref === FAMILY_FIELD)) continue;
      const images = g.images.filter(
        (image) => asks(n, image) && !stacks.some((m) => m !== n && ofFamily(m) && isThat(m, image)),
      );
      // named by the image it can be: one whose `never` it holds is named only where no other image is left
      const that = images.filter((image) => isThat(n, image));
      if (images.length) bare.push({ set: n, images: that.length ? that : images });
    }
    const clause = `\`${clauseText(g.clause)}\``;
    const first = `family:${g.family.family}`;
    if (bare.length) {
      // once for the family, and once more for the sets a later draft of the turn still leaves without it
      const again = sent.has(first);
      const key = again
        ? `${first}:${bare
            .map((b) => b.set)
            .sort()
            .join(",")}`
        : first;
      const by = (image: Image): string => image.own.map((h) => clauseText(h.clause)).join(" and ");
      const each = bare.length > 1 ? "each of " : "";
      out.push({
        key,
        why: `the person's words name ${label}, and ${bare
          .map(
            (b) =>
              `the set ${b.set} ${again ? "still asks" : "asks"} for its image ${b.images.map((i) => i.id).join(" or ")} by ${by(b.images[0] as Image)} alone`,
          )
          .join("; ")}: other sequences share that, so the count would hold scans that are not of the family`,
        next: `Add the family's own clause, ${clause}, to the where of ${each}${bare.map((b) => b.set).join(" and ")}, beside what is there. Leave it off a set only if that set asks for something that is not of the family.`,
      });
    } else if (!stacks.some(ofFamily) && !sent.has(first)) {
      const ids = (g.family.products ?? []).map((p) => p?.id).filter((id) => typeof id === "string");
      out.push({
        key: first,
        why: `the person's words name ${label}, and no stack set of the draft asks for it by the family the registry recognised`,
        next: `An image of that family is asked with the family's own clause, ${clause}, in the where of the stack set that asks for it, beside the image's own clauses (registry_search with the family's word gives them${ids.length ? `; its images: ${ids.join(", ")}` : ""}). Add it there. Leave it out only if the question asks for no image of the family.`,
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ a family left out (2026-11-29)
// "Not part of an SWI acquisition" was once written as `not_null family or not (family = swi)`: a stack of a family
// holds the first, so the set kept every stack of every family, the SWI's own too, and none of no family, the
// opposite of the words. A stack of no family is, on a registry that lists the value `none` for the field, that
// value, and `<>` keeps it; on an older registry it holds no value, and a comparison leaves it out unless the
// clause says `is_null` beside it.

/** The word a registry lists for a stack of no family, where it lists one. */
export const NO_FAMILY = "none";

const isFamilyRef = (x: unknown): boolean =>
  isClause(x) && (x[0] === "field" || x[0] === "derived") && x[2] === FAMILY_FIELD;

/** The families a clause says a stack is not of (`<>`, `!=`, `not_in`, or `not` over `=`, `in`, `has`), or null for any other clause. */
function negatedFamilies(c: unknown, params: unknown): string[] | null {
  if (!isClause(c)) return null;
  if (["<>", "!=", "not_in"].includes(c[0])) {
    const args = c.slice(2);
    if (!args.some(isFamilyRef)) return null;
    return args.filter((a) => !isFamilyRef(a)).flatMap((a) => valuesOf(a, params));
  }
  if (c[0] === "not" && c.length === 3) {
    const h = heldOf(c[2], params);
    return h && h.ref === FAMILY_FIELD ? h.values : null;
  }
  return null;
}

/** Whether a clause tests the family field for a value at all (`is_null` or `not_null`). */
const nullTest = (c: unknown, op: "is_null" | "not_null"): boolean =>
  isClause(c) && c[0] === op && c.slice(2).some(isFamilyRef);

/** Whether a catalog lists the value of a stack of no family among the family field's values. */
export function listsNoFamily(cat: Catalog | null | undefined): boolean {
  for (const l of cat?.levels ?? [])
    for (const f of l.fields)
      if (f.path === FAMILY_FIELD && (f.values ?? []).some((v) => same(String(v), NO_FAMILY))) return true;
  return false;
}

/**
 * What a draft does wrong where it leaves a family out: a stack set that keeps `not_null` on the family field in an
 * `or` with a family it is not of (it keeps every stack of a family, that one's too), or, on a registry that lists
 * no value for a stack of no family, a family it is not of without `is_null` beside it in an `or` (it leaves out
 * every stack of no family). One fault for every such set, with the clause to write. Empty where the catalog
 * lists no family field.
 */
export function familyNegationFaults(
  doc: Record<string, unknown>,
  cat: Catalog | null | undefined,
): FamilyFault[] {
  if (!isMap(doc.sets)) return [];
  const listed = (cat?.levels ?? []).some((l) => l.fields.some((f) => f.path === FAMILY_FIELD));
  if (!listed) return [];
  const none = listsNoFamily(cat);
  const sets = doc.sets;
  const wrong: { set: string; values: string[]; keepsAll: boolean }[] = [];
  for (const [name, s] of Object.entries(sets)) {
    if (!isMap(s) || s.grain !== "stack") continue;
    const values: string[] = [];
    let keepsAll = false;
    let dropsNone = false;
    const visit = (c: unknown, siblings: readonly unknown[] | null): void => {
      if (!isClause(c)) {
        if (Array.isArray(c)) for (const x of c) visit(x, null);
        return;
      }
      const neg = negatedFamilies(c, doc.params);
      if (neg) {
        values.push(...neg);
        const besideNull = (siblings ?? []).some((x) => nullTest(x, "is_null"));
        const besideAny = (siblings ?? []).some((x) => nullTest(x, "not_null"));
        if (besideAny) keepsAll = true;
        else if (!none && !besideNull) dropsNone = true;
        return;
      }
      const args = c.slice(2);
      for (const a of args) visit(a, c[0] === "or" ? args : null);
    };
    visit(s.where ?? [], null);
    if (keepsAll || dropsNone) wrong.push({ set: name, values: [...new Set(values)], keepsAll });
  }
  if (wrong.length === 0) return [];
  const ref = `["field", {}, "${FAMILY_FIELD}"]`;
  const shape = (v: string): string =>
    none
      ? `\`["<>", {}, ${ref}, ${JSON.stringify(v)}]\``
      : `\`["or", {}, ["is_null", {}, ${ref}], ["<>", {}, ${ref}, ${JSON.stringify(v)}]]\``;
  return [
    {
      key: `family-not:${wrong
        .map((w) => w.set)
        .sort()
        .join(",")}`,
      why: wrong
        .map((w) =>
          w.keepsAll
            ? `the set ${w.set} keeps a stack whose ${FAMILY_FIELD} holds any value or is not ${w.values.join(", ") || "the family"}: every stack of a family holds a value, that family's own too, so the set keeps the family it means to leave out and drops every stack of no family`
            : `the set ${w.set} leaves out ${w.values.join(", ") || "a family"} with a comparison that also drops every stack of no family, which holds no value of ${FAMILY_FIELD} on this registry`,
        )
        .join("; "),
      next: `A stack of no family is part of no such acquisition, never unknown, and "not part of" a family keeps it: write ${wrong
        .map((w) => `${shape(w.values[0] ?? "<family>")} in ${w.set}`)
        .join(", ")} in place of the clauses on ${FAMILY_FIELD}.`,
    },
  ];
}

/**
 * The families whose own clause emptied a set of a stored question: the steps of its diagnosis that kept no row
 * where they compared the family field with a value, and the step `zero_rows` names. Empty for one that kept rows.
 */
export function familiesEmptied(diagnosis: unknown): string[] {
  if (!isMap(diagnosis)) return [];
  const out = new Set<string>();
  const re = new RegExp(`\\b${FAMILY_FIELD}\\s*=\\s*([A-Za-z0-9_-]+)`, "u");
  for (const d of Array.isArray(diagnosis.drops) ? diagnosis.drops : []) {
    if (!isMap(d) || d.after !== 0 || typeof d.clause !== "string") continue;
    const m = re.exec(d.clause);
    if (m?.[1]) out.add(m[1].toLowerCase());
  }
  const zero = typeof diagnosis.zero_rows === "string" ? re.exec(diagnosis.zero_rows) : null;
  if (zero?.[1]) out.add(zero[1].toLowerCase());
  return [...out];
}

// ------------------------------------------------------------------ a value the family's image does not hold (2026-11-29)
// The magnitude of an acquisition was once asked under its family with `construct has Magnitude` beside the
// family's own clauses for that image: some makers write no such construct, so the count left out their images.
// A set asked under a family is held to the image it asks for: a value of an axis that tells images apart that
// none of the images it matches holds, where the set matches an image without it, goes back once a turn.

/** The axes whose values tell one image of a family from another. */
const IMAGE_REFS = ["construct", "base", "technique", "modifier"];

/**
 * What a draft asks of a family beyond its image: a stack set that holds the family's clause and a value of an axis
 * that tells images apart (construct, base, technique, modifier) that no image of the family it matches holds,
 * where without that value the set matches an image that does not hold it. One fault for each such set, naming the
 * image and its own clauses. A value that singles out the image (no image is matched without it), or one an image
 * the set matches holds, passes.
 */
export function familyExtraFaults(
  doc: Record<string, unknown>,
  cat: Catalog | null | undefined,
): FamilyFault[] {
  if (!cat?.families?.length || !isMap(doc.sets)) return [];
  const listed = (cat.levels ?? []).some((l) => l.fields.some((f) => f.path === FAMILY_FIELD));
  if (!listed) return [];
  const sets = doc.sets;
  const name = namer(cat);
  const holds = (set: readonly Held[], h: Held): boolean =>
    set.some(
      (g) =>
        g.ref === h.ref && g.values.every((v) => h.values.some((w) => name(h.ref, v) === name(h.ref, w))),
    );
  const out: FamilyFault[] = [];
  for (const f of cat.families) {
    const g = guarded(f, cat);
    if (!g) continue;
    for (const [n, s] of Object.entries(sets)) {
      if (!isMap(s) || s.grain !== "stack") continue;
      const held = heldBy(n, sets, doc.params);
      if (!held.some((h) => h.ref === FAMILY_FIELD && h.values.some((v) => g.values.some((w) => same(v, w)))))
        continue;
      const isThat = (set: readonly Held[], image: Image): boolean =>
        image.own.every((h) => holds(set, h)) && !image.never.some((h) => holds(set, h));
      const matched = g.images.filter((image) => isThat(held, image));
      for (const h of held) {
        if (!IMAGE_REFS.includes(h.ref)) continue;
        // a value an image the set matches holds is that image's own
        if (matched.some((image) => holds(image.own, h))) continue;
        const without = held.filter((x) => x !== h);
        const images = g.images.filter((image) => isThat(without, image) && !holds(image.own, h));
        // a value no image is matched without singles out what the words ask: it stays
        if (images.length === 0) continue;
        const image = images[0] as Image;
        const label = g.family.label ?? g.family.family;
        const own = [g.clause, ...image.own.map((x) => x.clause)]
          .map((c) => `\`${clauseText(c)}\``)
          .join(", ");
        out.push({
          key: `family-extra:${g.family.family}:${n}`,
          why: `the set ${n} asks the ${label} image ${image.id} with ${clauseText(h.clause)}, which its family's own clauses for that image do not hold: some makers write no such value, so it leaves out their images`,
          next: `Write the image's own clauses in ${n}: ${own}, beside the kinds of scan and the other conditions the words ask; keep ${clauseText(h.clause)} only if the person asks for that value itself.`,
        });
        break;
      }
    }
  }
  return out;
}
