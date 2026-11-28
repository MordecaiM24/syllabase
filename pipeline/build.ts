/**
 * Merge raw inputs into the app's canonical data files.
 *
 * In:  data/raw/{catalog,schedule,rmp,requisites.rule,requisites.llm}.json
 * Out: data/courses.json      Course[]
 *      data/sections.json     { terms, byCourse: { [id]: Section[] } }   (two newest terms)
 *      data/instructors.json  Instructor[]
 *      data/meta.json         { builtAt, sources, subjects, counts }
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Course, type CourseGrades, Instructor, Requisites, type Section } from "../lib/schema.ts";
import { buildGrades, MIN_STUDENTS } from "./grades.ts";
import type { GradientCourse } from "./scrape-gradient.ts";
import type { RawCourse, RawSubject } from "./scrape-catalog.ts";
import type { CourseText } from "./scrape-schedule.ts";
import type { RmpTeacher } from "./scrape-rmp.ts";
import { matchRmp } from "./rmp-match.ts";
import { review } from "./requisites/review.ts";
import { ownBlocks, requisiteSources } from "./requisites/source.ts";
import { splitId } from "./lib/text.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "data/raw");
const OUT = path.join(ROOT, "data");

const load = async <T>(f: string, fallback?: T): Promise<T> => {
  const p = path.join(RAW, f);
  if (!existsSync(p)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing ${p}`);
  }
  return JSON.parse(await readFile(p, "utf8"));
};

const catalog = await load<{ scrapedAt: string; subjects: RawSubject[]; courses: RawCourse[] }>("catalog.json");
const schedule = await load<{
  scrapedAt: string;
  terms: { strm: string; name: string }[];
  sections: Section[];
  courseText: Record<string, CourseText>;
}>("schedule.json");
const rmp = await load<{ scrapedAt: string; teachers: RmpTeacher[] }>("rmp.json", { scrapedAt: "", teachers: [] });
const ruleReqs = await load<{ parsed: Record<string, Requisites> }>("requisites.rule.json", { parsed: {} });
const llmReqs = await load<Record<string, Requisites>>("requisites.llm.json", {});
/** Hand corrections; take precedence over everything. Keyed by course id, must match current text. */
const manualReqs = await load<Record<string, Omit<Requisites, "parsedBy">>>("requisites.manual.json", {});

// ---------------------------------------------------------------------------
// Field parsers
// ---------------------------------------------------------------------------

function credits(text: string): { min: number; max: number } {
  const m = /(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?/.exec(text);
  if (!m) return { min: 0, max: 0 };
  const min = Number(m[1]);
  return { min, max: m[2] ? Number(m[2]) : min };
}

function offered(texts: string[]): Course["offered"] {
  const terms = new Set<"fall" | "spring" | "summer">();
  let pattern: string | null = null;
  for (const t of texts) {
    const typ = /^Typically offered in (.*)$/i.exec(t);
    if (typ) {
      for (const term of ["fall", "spring", "summer"] as const) if (new RegExp(term, "i").test(typ[1])) terms.add(term);
      continue;
    }
    const pat = /^(?:This course is offered|Offered in)\s+(.*?)\.?$/i.exec(t);
    if (pat) pattern = pat[1].toLowerCase();
  }
  return { terms: (["fall", "spring", "summer"] as const).filter((t) => terms.has(t)), pattern };
}

const codesIn = (text: string): string[] => {
  const out: string[] = [];
  let subj: string | null = null;
  // "HI (AFS) 475", "REL/HI 408" → one code per subject
  const flat = text.replace(/\b([A-Z]{1,5})\s*[/(]\s*([A-Z]{1,5}(?:\s*[,/]\s*[A-Z]{1,5})*)\)?\s*(\d{3}[A-Z]?)\b/g, (_, a, rest, n) =>
    [a, ...rest.split(/[\s,/]+/)].map((x) => `${x} ${n}`).join(" "),
  );
  for (const m of flat.matchAll(/\b([A-Z]{1,5})?\s*(\d{3}[A-Z]?)\b/g)) {
    if (m[1]) subj = m[1];
    if (subj) out.push(`${subj}${m[2]}`);
  }
  return out;
};

const NO_CREDIT =
  /(?:credit (?:is|will|can|may|cannot|can't|shall)?\s*(?:not|never|cannot)?\s*(?:be )?(?:not )?(?:allowed|given|received|granted|earned|awarded)|(?:may|can|will)\s*not (?:receive|earn|get|have) credit|credit (?:for|in) (?:both )?[^.;]*?\b(?:is|will|can|may)\s*not|mutually exclusive)[^.;]*/gi;

/** Courses that can't both count for credit, in any of the catalog's many phrasings. */
function creditExclusions(texts: string[], id: string, aliases: string[]): string[] {
  // Same number = same course under another subject. A different number is the other-level sibling.
  const num = splitId(id).number;
  const own = new Set([id, ...aliases.filter((a) => a.endsWith(num) && splitId(a).number === num)]);
  const out = new Set<string>();
  for (const t of texts)
    for (const m of t.matchAll(NO_CREDIT)) {
      if (!/\bnot\b|cannot|can't|exclusive/i.test(m[0])) continue;
      const codes = codesIn(m[0]);
      // "Credit not allowed for both X and Y" only concerns this course if it's X or Y.
      if (!codes.some((c) => own.has(c)) && !/this course/i.test(m[0])) continue;
      for (const c of codes) if (!own.has(c)) out.add(c);
    }
  return [...out];
}

const emptyReqs = (text: string | null): Requisites => ({
  text,
  prerequisite: null,
  corequisite: null,
  restriction: null,
  excludes: [],
  notes: [],
  parsedBy: "none",
  ...(text ? { flagged: "not parsed" } : {}),
});

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

const ownBlock = ownBlocks(catalog.courses);
const sources = requisiteSources(catalog.courses, schedule.courseText);

const subjectNames = new Map(catalog.subjects.map((s) => [s.code, s.name]));

function requisitesFor(id: string, blockId: string): Requisites {
  const { text, alt } = sources.get(id) ?? { text: null, alt: null };
  const manual = manualReqs[id];
  let r: Requisites | undefined;
  if (manual && manual.text === text) r = Requisites.parse({ ...manual, parsedBy: "manual" });
  else {
    if (manual) console.warn(`  ! manual override for ${id} is stale (source text changed)`);
    r = [ruleReqs.parsed[id], llmReqs[id], ruleReqs.parsed[blockId], llmReqs[blockId]].find((x) => x && x.text === text);
    r = r ? review(r) : emptyReqs(text);
  }
  return alt ? { ...r, notes: [...r.notes, `The class search lists this differently: \u201c${alt}\u201d`] } : r;
}

const courses: Course[] = [];
for (const [id, b] of ownBlock) {
  const { subject, number } = splitId(id);
  const texts = b.extras.map((e) => e.text);
  const excl = creditExclusions([...texts, sources.get(id)?.text ?? "", b.description], id, b.codes);
  const gep = texts
    .filter((t) => t.startsWith("GEP "))
    .flatMap((t) => t.split(/,\s*(?=GEP )/))
    .map((t) => t.replace(/^GEP\s+/, ""));
  courses.push(
    Course.parse({
      id,
      code: `${subject} ${number}`,
      subject,
      number,
      title: b.title,
      description: b.description,
      credits: credits(b.creditsText),
      level: Number(number.slice(0, 3)) >= 500 ? "graduate" : "undergraduate",
      crossListed: b.codes.filter((c) => c !== id),
      gep: [...new Set(gep)],
      offered: offered(texts),
      creditExclusions: excl,
      requisites: requisitesFor(id, b.id),
      catalogUrl: b.url,
    }),
  );
}

// Courses that only exist in the class schedule (newer than the published catalog).
const known = new Set(courses.map((c) => c.id));
let scheduleOnly = 0;
for (const [id, t] of Object.entries(schedule.courseText)) {
  if (known.has(id) || !/^[A-Z]+\d{3}[A-Z]?$/.test(id)) continue;
  const { subject, number } = splitId(id);
  scheduleOnly++;
  courses.push(
    Course.parse({
      id,
      code: `${subject} ${number}`,
      subject,
      number,
      title: t.title,
      description: t.description,
      credits: credits(t.units),
      level: Number(number.slice(0, 3)) >= 500 ? "graduate" : "undergraduate",
      crossListed: t.alsoListed,
      gep: [],
      offered: { terms: [], pattern: null },
      creditExclusions: creditExclusions([t.description, t.requisites ?? ""], id, t.alsoListed),
      requisites: requisitesFor(id, id),
      catalogUrl: `https://webappprd.acs.ncsu.edu/php/coursecat/`,
    }),
  );
}
courses.sort((a, b) => a.subject.localeCompare(b.subject) || a.number.localeCompare(b.number));

// ---------------------------------------------------------------------------
// Sections + instructors
// ---------------------------------------------------------------------------

const termsDesc = [...schedule.terms].sort((a, b) => b.strm.localeCompare(a.strm));
const liveTerms = termsDesc.slice(0, 2).map((t) => t.strm);
const byCourse: Record<string, Section[]> = {};
for (const s of schedule.sections) {
  if (!liveTerms.includes(s.term)) continue;
  (byCourse[s.course] ??= []).push(s);
}

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const slug = (s: string) => norm(s).replace(/ /g, "-");
const people = new Map<string, { name: string; courses: Set<string> }>();
for (const s of schedule.sections) {
  // Research/independent-study sections list whole faculties; they say nothing about who teaches.
  if (s.instructors.length > 4 || /^(Ind|Res|Dis)$/.test(s.component)) continue;
  for (const i of s.instructors) {
    const id = i.unityId ?? slug(i.name);
    const p = people.get(id) ?? people.set(id, { name: i.name, courses: new Set() }).get(id)!;
    p.courses.add(s.course);
  }
}

const { matches, stats: rmpStats } = matchRmp(
  [...people].map(([id, p]) => ({ id, name: p.name, subjects: [...new Set([...p.courses].map((c) => splitId(c).subject))] })),
  rmp.teachers,
  norm,
);
console.log("rmp:", JSON.stringify(rmpStats));
const instructors: Instructor[] = [...people].map(([id, p]) => {
  const t = matches.get(id) ?? null;
  return Instructor.parse({
    id,
    name: p.name,
    courses: [...p.courses].sort(),
    rmp: t
      ? {
          legacyId: t.legacyId,
          rating: t.numRatings ? t.avgRating : null,
          difficulty: t.numRatings ? t.avgDifficulty : null,
          wouldTakeAgain: t.wouldTakeAgainPercent >= 0 ? Math.round(t.wouldTakeAgainPercent) : null,
          numRatings: t.numRatings,
          department: t.department || null,
        }
      : null,
  });
});
instructors.sort((a, b) => a.id.localeCompare(b.id));

// ---------------------------------------------------------------------------
// Grades (optional: only when data/raw/gradient.json exists)
// ---------------------------------------------------------------------------

const gradient = await load<{ scrapedAt: string; courses: Record<string, GradientCourse> } | null>("gradient.json", null);
let grades: Record<string, CourseGrades> | null = null;
if (gradient) {
  const nameToUnity = new Map<string, string>();
  for (const s of schedule.sections) for (const i of s.instructors) if (i.unityId) nameToUnity.set(norm(i.name), i.unityId);
  grades = buildGrades(gradient.courses, nameToUnity, norm);
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

const subjects = [...new Set(courses.map((c) => c.subject))].sort().map((code) => ({
  code,
  name: subjectNames.get(code) ?? code,
  count: courses.filter((c) => c.subject === code).length,
}));

const parsedBy = { rule: 0, llm: 0, manual: 0, none: 0, noText: 0, flagged: 0 };
for (const c of courses) {
  if (!c.requisites.text) parsedBy.noText++;
  else parsedBy[c.requisites.parsedBy]++;
  if (c.requisites.flagged) parsedBy.flagged++;
}

const meta = {
  builtAt: new Date().toISOString(),
  sources: { catalog: catalog.scrapedAt, schedule: schedule.scrapedAt, rmp: rmp.scrapedAt, gradient: gradient?.scrapedAt ?? null },
  terms: termsDesc.filter((t) => liveTerms.includes(t.strm)),
  subjects,
  counts: {
    courses: courses.length,
    scheduleOnly,
    sections: Object.values(byCourse).reduce((n, s) => n + s.length, 0),
    instructors: instructors.length,
    rmpMatched: rmpStats.matched,
    gradedCourses: grades ? Object.keys(grades).length : 0,
    requisites: parsedBy,
  },
};

await writeFile(path.join(OUT, "courses.json"), JSON.stringify(courses));
await writeFile(path.join(OUT, "sections.json"), JSON.stringify({ terms: meta.terms, byCourse }));
await writeFile(path.join(OUT, "instructors.json"), JSON.stringify(instructors));
if (grades) await writeFile(path.join(OUT, "grades.json"), JSON.stringify({ minStudents: MIN_STUDENTS, courses: grades }));
await writeFile(path.join(OUT, "meta.json"), JSON.stringify(meta, null, 1));
console.log(JSON.stringify(meta.counts, null, 1));
