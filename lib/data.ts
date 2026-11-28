import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { type Course, type CourseGrades, type Instructor, type Req, type Section, reqCourses } from "./schema";

/**
 * All data is static JSON produced by `npm run build:data` (see pipeline/).
 * Loaded lazily once per server instance; everything here is synchronous and cheap.
 */

type Meta = {
  builtAt: string;
  sources: { catalog: string; schedule: string; rmp: string; gradient?: string | null };
  terms: { strm: string; name: string }[];
  subjects: { code: string; name: string; count: number }[];
  counts: Record<string, unknown>;
};

const read = <T>(f: string): T => JSON.parse(readFileSync(path.join(process.cwd(), "data", f), "utf8"));

type Store = {
  courses: Course[];
  byId: Map<string, Course>;
  unlocks: Map<string, string[]>;
  sections: { terms: Meta["terms"]; byCourse: Record<string, Section[]> };
  instructors: Map<string, Instructor>;
  instructorsByCourse: Map<string, Instructor[]>;
  meta: Meta;
  grades: { minStudents: number; courses: Record<string, CourseGrades> } | null;
};

let store: Store | undefined;

function load(): Store {
  if (store) return store;
  const courses = read<Course[]>("courses.json");
  const byId = new Map(courses.map((c) => [c.id, c]));

  const unlocks = new Map<string, Set<string>>();
  for (const c of courses) {
    const deps = new Set([...reqCourses(c.requisites.prerequisite), ...reqCourses(c.requisites.corequisite)]);
    for (const d of deps) (unlocks.get(d) ?? unlocks.set(d, new Set()).get(d)!).add(c.id);
  }

  const instructorList = read<Instructor[]>("instructors.json");
  const instructorsByCourse = new Map<string, Instructor[]>();
  for (const i of instructorList)
    for (const c of i.courses) (instructorsByCourse.get(c) ?? instructorsByCourse.set(c, []).get(c)!).push(i);

  store = {
    courses,
    byId,
    unlocks: new Map([...unlocks].map(([k, v]) => [k, [...v].sort()])),
    sections: read("sections.json"),
    instructors: new Map(instructorList.map((i) => [i.id, i])),
    instructorsByCourse,
    meta: read<Meta>("meta.json"),
    // Optional: only present when built with Gradient data.
    grades: existsSync(path.join(process.cwd(), "data", "grades.json")) ? read("grades.json") : null,
  };
  return store;
}

/** Accepts "CSC316", "csc 316", "CSC-316". */
export function normalizeId(raw: string): string {
  return decodeURIComponent(raw).replace(/[\s\-_]+/g, "").toUpperCase();
}

export const getMeta = () => load().meta;
export const getCourses = () => load().courses;
export const getCourse = (id: string) => load().byId.get(normalizeId(id));
export const getUnlocks = (id: string) => load().unlocks.get(id) ?? [];
export const getSections = (id: string) => load().sections.byCourse[id] ?? [];
export const getTerms = () => load().sections.terms;
export const getInstructor = (id: string) => load().instructors.get(id);
export const getGrades = (id: string) => load().grades?.courses[id] ?? null;
export const getGradeThreshold = () => load().grades?.minStudents ?? 10;
export const getInstructorsForCourse = (id: string) =>
  [...(load().instructorsByCourse.get(id) ?? [])].sort(
    (a, b) => (b.rmp?.numRatings ?? -1) - (a.rmp?.numRatings ?? -1),
  );

export type CourseSummary = {
  id: string;
  code: string;
  title: string;
  subject: string;
  credits: Course["credits"];
  level: Course["level"];
  gep: string[];
  terms: Course["offered"]["terms"];
  /** strms with scheduled sections */
  scheduled: string[];
};

export function summarize(c: Course): CourseSummary {
  const scheduled = [...new Set(getSections(c.id).map((s) => s.term))].sort();
  return {
    id: c.id,
    code: c.code,
    title: c.title,
    subject: c.subject,
    credits: c.credits,
    level: c.level,
    gep: c.gep,
    terms: c.offered.terms,
    scheduled,
  };
}

let indexCache: CourseSummary[] | undefined;
export function getIndex(): CourseSummary[] {
  return (indexCache ??= getCourses().map(summarize));
}

export type TreeNode = {
  id: string;
  title: string | null; // null = not in catalog (retired/unknown)
  prerequisite: Req | null;
  corequisite: Req | null;
  flagged?: string;
};

/** Every course reachable through prerequisite/corequisite trees from `id`, up to `depth` hops. */
export function getPrereqClosure(id: string, depth = 8): Record<string, TreeNode> {
  const out: Record<string, TreeNode> = {};
  let frontier = [id];
  for (let d = 0; d <= depth && frontier.length; d++) {
    const next: string[] = [];
    for (const cid of frontier) {
      if (out[cid]) continue;
      const c = load().byId.get(cid);
      out[cid] = {
        id: cid,
        title: c?.title ?? null,
        prerequisite: c?.requisites.prerequisite ?? null,
        corequisite: c?.requisites.corequisite ?? null,
        ...(c?.requisites.flagged ? { flagged: c.requisites.flagged } : {}),
      };
      if (c) next.push(...reqCourses(c.requisites.prerequisite), ...reqCourses(c.requisites.corequisite));
    }
    frontier = next;
  }
  return out;
}

/** Small lookup of titles for every course referenced by a course's requisite trees + unlocks. */
export function titlesFor(ids: Iterable<string>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const id of ids) out[id] = load().byId.get(id)?.title ?? null;
  return out;
}

export function searchCourses(q: string, limit = 50): CourseSummary[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const compact = needle.replace(/\s+/g, "");
  const scored: [number, CourseSummary][] = [];
  for (const c of getIndex()) {
    const id = c.id.toLowerCase();
    const title = c.title.toLowerCase();
    let s = 0;
    if (id === compact) s = 100;
    else if (id.startsWith(compact)) s = 80;
    else if (title.startsWith(needle)) s = 60;
    else if (title.includes(needle)) s = 40;
    else if (needle.split(/\s+/).every((w) => title.includes(w) || id.includes(w))) s = 20;
    if (s) scored.push([s, c]);
  }
  return scored
    .sort((a, b) => b[0] - a[0] || a[1].id.localeCompare(b[1].id))
    .slice(0, limit)
    .map(([, c]) => c);
}
