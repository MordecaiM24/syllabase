/**
 * Grade distributions from gradient.ncsu.edu (NCSU SSO), using the user's own logged-in
 * session captured in a Chrome net-export log. Access and publication are authorized.
 * Raw per-section output stays local (gitignored); only aggregates ship (pipeline/grades.ts).
 *
 * Gradient rate-limits (~60 req/min), so requests are serialized at ~1/s and 429s honor Retry-After.
 * Only courses present in data/courses.json are fetched. One distributions request per
 * course returns every section/term/instructor Gradient has for it.
 *
 * Output: data/raw/gradient.json (gitignored)
 *   { scrapedAt, grades: GRADES, courses: { [id]: { sections: [strm, section, instructor, ...counts] } } }
 *
 * Usage: node pipeline/scrape-gradient.ts [--netlog chrome-net-export-log.json] [--concurrency 1] [--limit N]
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { CacheMiss, fetchText, InvalidResponse, pool } from "./lib/http.ts";
import { sessionHeaders } from "./lib/netlog-auth.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "data/raw/gradient.json");
const API = "https://gradient.ncsu.edu/api/";

/** Count columns stored per section, in this order. */
export const GRADES = ["A", "B", "C", "D", "F", "S", "U", "W", "IN", "LA", "AU", "NR", "TOTAL"] as const;

export type GradientCourse = {
  /** [strm, section, instructorName ("Last,First"), ...GRADES counts] */
  sections: [string, string, string, ...number[]][];
};

const { values } = parseArgs({
  options: {
    netlog: { type: "string", default: path.join(ROOT, "chrome-net-export-log.json") },
    concurrency: { type: "string", default: "1" },
    limit: { type: "string" },
  },
});

const headers = { ...sessionHeaders(values.netlog!, "gradient.ncsu.edu"), referer: "https://gradient.ncsu.edu/" };
const SEMESTERS = ["1", "6", "8"]; // Spring, Summer I, Fall. Gradient also has Summer II (7), not fetched.
const YEARS = Array.from({ length: new Date().getFullYear() - 2008 }, (_, i) => String(2009 + i));
const isJson = (t: string) => /^\s*[[{]/.test(t);
/** Set once the session dies: from then on, only cached responses are used. */
let expired = false;
const get = async <T>(p: string): Promise<T> =>
  JSON.parse(await fetchText(API + p, { headers, validate: isJson, minGapMs: 1100, cacheOnly: expired }));

type Individual = {
  courseId: string; // "CSC-316-051-2266"
  instructorName: string;
  grades: Record<string, { raw: number }>;
};

async function main() {
  const ours = new Set<string>(JSON.parse(await readFile(path.join(ROOT, "data/courses.json"), "utf8")).map((c: { id: string }) => c.id));

  const subjects = await get<{ subject: string }[]>("subjects");
  const wanted: { subject: string; course: string }[] = [];
  await pool(subjects, Number(values.concurrency), async ({ subject }) => {
    const list = await get<{ value: string }[]>(`courses?subject=${encodeURIComponent(subject)}`);
    for (const c of list) if (ours.has(`${subject}${c.value}`)) wanted.push({ subject, course: c.value });
  });
  wanted.sort((a, b) => (a.subject + a.course).localeCompare(b.subject + b.course));
  const todo = values.limit ? wanted.slice(0, Number(values.limit)) : wanted;
  console.log(`${subjects.length} subjects; ${wanted.length} of our courses have Gradient data; fetching ${todo.length}`);

  const courses: Record<string, GradientCourse> = {};
  let done = 0;
  let sections = 0;
  let missing = 0;
  await pool(todo, Number(values.concurrency), async ({ subject, course }) => {
    const id = `${subject}${course}`;
    try {
      const q = `subject=${encodeURIComponent(subject)}&course=${encodeURIComponent(course)}`;
      // The distributions endpoint returns every instructor when none are specified, so we skip
      // course-options (halves the request count under Gradient's rate limit).
      const p = new URLSearchParams(q);
      for (const sem of SEMESTERS) p.append("semesters[]", sem);
      for (const y of YEARS) p.append("years[]", y);
      const dist = await get<{ individual?: Individual[] }>(`course-distributions?${p}`);
      const rows = (dist.individual ?? []).map((sec) => {
        const [, , section, strm] = sec.courseId.split("-");
        return [strm, section, sec.instructorName, ...GRADES.map((g) => sec.grades[g]?.raw ?? 0)] as GradientCourse["sections"][number];
      });
      if (rows.length) {
        courses[id] = { sections: rows };
        sections += rows.length;
      }
    } catch (e) {
      if (e instanceof InvalidResponse) {
        if (!expired) console.error(`\nSession expired at ${id}; finishing from cache only.`);
        expired = true;
        missing++;
      } else if (e instanceof CacheMiss) missing++;
      else throw e;
    }
    if (++done % 100 === 0) process.stdout.write(`\r  ${done}/${todo.length} courses, ${sections} sections`);
  });
  process.stdout.write("\n");
  await writeFile(OUT, JSON.stringify({ scrapedAt: new Date().toISOString(), grades: GRADES, courses }));
  console.log(`wrote ${Object.keys(courses).length} courses, ${sections} sections → ${path.relative(process.cwd(), OUT)}`);
  if (missing) {
    console.error(`${missing} courses not fetched (session expired). Re-capture the net-export log and rerun; cached courses are instant.`);
    process.exit(2);
  }
}

await main();
