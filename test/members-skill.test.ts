// SPDX-License-Identifier: AGPL-3.0-only
// People counted once (the membership round, 2026-12-06): the find-data
// skill teaches the model of subjects, cohorts and datasets in a few
// sentences, with worked examples in the cookbook's made-up names: per site
// of a cohort (joined_through), per tier (data_tier), per ID type (id_types,
// with the distinct total), the people in two cohorts and the people in any
// cohort, each once. Each is the closest example to the words it answers,
// and no check sends it back. The examples use the engine's fields of the
// same round; they were not run against an engine here.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { draftFaults } from "../src/one/readings.ts";
import { findExamples, loadSkills } from "../src/one/skills.ts";
import { closest } from "../src/stations/select.ts";

const COOKBOOK = "stations/ask-help/cookbook";
const NEW = [
  "members-per-site.ask.yml",
  "members-per-tier.ask.yml",
  "subjects-per-id-type.ask.yml",
  "people-in-both-cohorts.ask.yml",
  "people-in-any-cohort.ask.yml",
];

describe("the find-data skill, for people counted once", () => {
  const skill = loadSkills(["./stations"], ["find-data"]).get("find-data");
  if (!skill) throw new Error("the find-data skill is missing");
  const examples = findExamples(["./stations"]);

  it("teaches the model in a few sentences", () => {
    const b = skill.body;
    const para = /\*\*Subjects are counted once\.\*\*[^\n]*/u.exec(b)?.[0] ?? "";
    expect(para).toMatch(/A subject is one person/u);
    expect(para).toMatch(
      /A cohort is who belongs: each member joined through .*`joined_through`.*`by_hand`/u,
    );
    expect(para).toMatch(/A dataset is where files came from, never who belongs/u);
    expect(para).toMatch(/`usable_images` .* `other_data` .* `ids_only`/u);
    expect(para).toMatch(
      /counted on the subject set, every tier, with no stack set unless the words narrow them/u,
    );
    expect(para).toMatch(
      /\*\*Per site\*\* of a cohort groups its members by `joined_through`, never by `dataset`/u,
    );
    expect(para).toMatch(/\*\*per ID type\*\* by `id_types`/u);
    expect(para).toMatch(/the answer always gives the result's distinct subjects as the total/u);
    expect(para).toMatch(/\*\*Tell me about\*\* a cohort.*answer from it and draft nothing/u);
    // tight: every word of it is read on each call of a turn that finds data
    expect(para.length).toBeLessThan(1700);
    expect(b).toMatch(
      /is the cohort, unless the words say dataset or the turn before showed it as a dataset/u,
    );
  });

  it("is backed by worked examples in the cookbook's made-up names, which no check sends back", () => {
    for (const f of NEW) {
      const raw = readFileSync(`${COOKBOOK}/${f}`, "utf8");
      const question = /^# question: (.{30,})$/mu.exec(raw)?.[1] ?? "";
      expect(question, f).not.toBe("");
      expect(raw, f).toMatch(/^# synthetic: /mu);
      expect(raw, f).not.toMatch(/"dataset"|grain: stack/u);
      const doc = parse(raw) as {
        ast_version: number;
        sets: Record<string, Record<string, unknown>>;
        out: { set: string };
      };
      expect(doc.ast_version, f).toBe(1);
      expect(Object.keys(doc.sets), f).toContain(doc.out.set);
      expect(draftFaults(raw, { message: question, readings: [], sentBack: new Set() }), f).toEqual([]);
    }
    const by = (f: string) =>
      (
        parse(readFileSync(`${COOKBOOK}/${f}`, "utf8")) as {
          sets: Record<string, { group?: { by: unknown } }>;
        }
      ).sets;
    expect(by(NEW[0]).per_site.group?.by).toEqual([["field", {}, "joined_through"]]);
    expect(by(NEW[1]).per_tier.group?.by).toEqual([["field", {}, "data_tier"]]);
    expect(by(NEW[2]).per_type.group?.by).toEqual([["field", {}, "id_types"]]);
    expect(by(NEW[3]).each.group?.by).toEqual([["field", {}, "code"]]);
    expect(by(NEW[4]).each.group?.by).toEqual([["field", {}, "code"]]);
  });

  it("puts the closest first for the words of the chat and their kin", () => {
    for (const [words, file] of [
      ["Tell me about study-a. How many sites and per each how many subjects", NEW[0]],
      ["How many subjects per site does study-a have?", NEW[0]],
      ["How many subjects of study-a have usable images, and how many only other data?", NEW[1]],
      ["How many subjects per ID type, and how many people in all?", NEW[2]],
      ["How many people are members of both study-a and study-b?", NEW[3]],
      ["How many unique people are there across all cohorts?", NEW[4]],
    ])
      expect(closest(words, examples, 3)[0]?.file, words).toBe(file);
  });
});
