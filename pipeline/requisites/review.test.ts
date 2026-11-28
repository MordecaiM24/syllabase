import assert from "node:assert/strict";
import { test } from "node:test";
import { matchRmp } from "../rmp-match.ts";
import { ambiguity, review } from "./review.ts";
import { requisiteSources } from "./source.ts";

const yes = ["CE 375, CE 470, CHE 315 or MAE 301, Corequisite: ST 511 or 515", "ZO 160, BIO 181 or BIO 183", "MA 341, 405, 425 or 511, Corequisite: MA 426 or 512", "P: ST 511, ST 513, ST 517, or equivalent", "MAE 314, MAE 315, or equivalent."];
const no = ["CSC 226 or LOG 201, ST 370, MA 305 or MA 405", "C- or better in D104, ADN 111, or ADN 112", "BIO 181 or 183, CH 101", "ANT 252 and one of the following: ANT 310,325,330 or 346", "FIN 320 and [ST 350, or ST 312, or ST 370]", "ST 422, ST 512", "BME 398, BME 301 or 302, 2 gateway electives"];
for (const t of yes) test(`ambiguous: ${t}`, () => assert.ok(ambiguity(t)));
for (const t of no) test(`clear: ${t}`, () => assert.equal(ambiguity(t), null));

test("a major is never a corequisite", () => {
  const r = review({ text: "C: EE Majors Only", prerequisite: null, corequisite: { kind: "program", text: "EE Majors Only" }, restriction: null, excludes: [], notes: [], parsedBy: "llm" });
  assert.equal(r.corequisite, null);
  assert.deepEqual(r.restriction, { kind: "program", text: "EE Majors Only" });
});

const block = (id: string, codes: string[], text: string) => ({ id, codes, subject: "X", title: "", creditsText: "", description: "", extras: [{ text, links: [] }], descriptionLinks: [], url: "" });
const ct = (requisites: string) => ({ title: "", description: "", units: "", requisites, alsoListed: [] });
test("dual-level courses use the class search; others keep the catalog and surface the difference", () => {
  const s = requisiteSources([block("ANT516", ["ANT516", "ANT416"], "P: ANT 252"), block("MSE763", ["MSE763"], "Prerequisite: Graduate standing")], { ANT516: ct("R: Graduate Standing"), MSE763: ct("Prerequisite: MA 301") });
  assert.deepEqual(s.get("ANT516"), { text: "R: Graduate Standing", alt: null });
  assert.deepEqual(s.get("MSE763"), { text: "Prerequisite: Graduate standing", alt: "Prerequisite: MA 301" });
});

const norm = (s: string) => s.toLowerCase();
const t = (legacyId: number, firstName: string, lastName: string, numRatings = 5) => ({ legacyId, firstName, lastName, department: "Music", avgRating: 4, avgDifficulty: 3, numRatings, wouldTakeAgainPercent: 50 });
const who = (...names: string[]) => names.map((name) => ({ id: name, name, subjects: ["MUS"] }));
test("rmp: a shared initial is not a match, a nickname is", () => {
  assert.equal(matchRmp(who("Anthony Wright"), [t(1, "Amy", "Wright")], norm).matches.size, 0);
  assert.equal(matchRmp(who("Andy Binder"), [t(1, "Andrew", "Binder")], norm).matches.size, 1);
});
test("rmp: two rated namesakes are ambiguous; one profile never serves two people", () => {
  assert.equal(matchRmp(who("Jason Osborne"), [t(1, "Jason", "Osborne"), t(2, "Jason", "Osborne")], norm).matches.size, 0);
  assert.equal(matchRmp(who("Sung Woo Kim", "Sung Min Kim"), [t(1, "Sung", "Kim")], norm).matches.size, 0);
});
