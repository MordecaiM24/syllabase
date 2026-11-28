/**
 * Rule-based requisite pass.
 *
 * Reads data/raw/catalog.json, finds each course's requisite paragraph, and
 * parses the easy ones deterministically. Everything else is deferred to the
 * LLM pass.
 *
 * Output: data/raw/requisites.rule.json
 *   { parsed: { [id]: Requisites }, deferred: [{ id, text }], none: [id] }
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Requisites } from "../lib/schema.ts";
import type { RawCourse, RawSubject } from "./scrape-catalog.ts";
import { isRequisiteParagraph, ruleParse } from "./requisites/rule-parser.ts";

const IN = path.resolve(import.meta.dirname, "../data/raw/catalog.json");
const SCHEDULE = path.resolve(import.meta.dirname, "../data/raw/schedule.json");
const OUT = path.resolve(import.meta.dirname, "../data/raw/requisites.rule.json");

/** Coarse "shape" of a paragraph for grouping deferrals: course codes and numbers abstracted. */
function shape(text: string): string {
  return text
    .replace(/\b[A-Z]{1,5}(?:\/[A-Z]{1,5})* ?\d{3}[A-Z]?\b/g, "#C")
    .replace(/\b\d+\b/g, "#N")
    .slice(0, 110);
}

async function main() {
  const catalog: { subjects: RawSubject[]; courses: RawCourse[] } = JSON.parse(await readFile(IN, "utf8"));
  const subjects = new Set(catalog.subjects.map((s) => s.code));
  const courses = new Set(catalog.courses.flatMap((c) => c.codes));

  const parsed: Record<string, Requisites> = {};
  const deferred: { id: string; text: string }[] = [];
  const none: string[] = [];

  for (const course of catalog.courses) {
    const paras = course.extras.map((e) => e.text).filter(isRequisiteParagraph);
    if (!paras.length) {
      none.push(course.id);
      continue;
    }
    const text = paras.join(" ; ");
    const r = ruleParse(text, { courseId: course.id, subjects, courses });
    if (r) parsed[course.id] = Requisites.parse(r);
    else deferred.push({ id: course.id, text });
  }

  // Courses that only exist in the class schedule (newer than the published catalog).
  const known = new Set(catalog.courses.flatMap((c) => c.codes));
  const schedule: { courseText: Record<string, { requisites: string | null }> } = existsSync(SCHEDULE)
    ? JSON.parse(await readFile(SCHEDULE, "utf8"))
    : { courseText: {} };
  for (const [id, t] of Object.entries(schedule.courseText)) {
    if (known.has(id)) continue;
    subjects.add(id.replace(/\d.*$/, ""));
  }
  for (const [id, t] of Object.entries(schedule.courseText)) {
    if (known.has(id) || !/^[A-Z]+\d{3}[A-Z]?$/.test(id)) continue;
    if (!t.requisites) {
      none.push(id);
      continue;
    }
    const r = ruleParse(t.requisites, { courseId: id, subjects, courses });
    if (r) parsed[id] = Requisites.parse(r);
    else deferred.push({ id, text: t.requisites });
  }

  await writeFile(OUT, JSON.stringify({ parsed, deferred, none }, null, 2) + "\n");

  const nParsed = Object.keys(parsed).length;
  const withText = nParsed + deferred.length;
  const pct = (n: number, d: number) => `${((100 * n) / d).toFixed(1)}%`;
  console.log(`courses:  ${catalog.courses.length}`);
  console.log(`parsed:   ${nParsed} (${pct(nParsed, withText)} of courses with requisite text)`);
  console.log(`deferred: ${deferred.length}`);
  console.log(`none:     ${none.length}`);

  const shapes = new Map<string, number>();
  for (const d of deferred) shapes.set(shape(d.text), (shapes.get(shape(d.text)) ?? 0) + 1);
  console.log("\nTop deferral shapes:");
  for (const [s, n] of [...shapes].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
    console.log(`${String(n).padStart(5)}  ${s}`);
  }
  console.log(`\nwrote ${path.relative(process.cwd(), OUT)}`);
}

await main();
