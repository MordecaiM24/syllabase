/**
 * Aggregate Gradient's per-section grade rows into per-course and per-instructor summaries.
 * Instructors under MIN_STUDENTS aren't listed. That is not anonymization: totals still include them,
 * and an instructor with one section is that section.
 */
import { CourseGrades, type GradeCounts, type GradeSummary } from "../lib/schema.ts";
import type { GradientCourse } from "./scrape-gradient.ts";

export const MIN_STUDENTS = 10;
const RECENT_YEARS = 5;

type Row = GradientCourse["sections"][number];
// Column order written by scrape-gradient.ts (GRADES): A B C D F S U W IN LA AU NR TOTAL
const COL = { A: 3, B: 4, C: 5, D: 6, F: 7, S: 8, U: 9, W: 10, IN: 11, LA: 12, AU: 13, NR: 14, TOTAL: 15 };

/** "2266" → 2026 */
const termYear = (strm: string) => 2000 + Number(strm.slice(1, 3));

function summarize(rows: Row[]): GradeSummary {
  const counts: GradeCounts = { A: 0, B: 0, C: 0, D: 0, F: 0, S: 0, U: 0, W: 0, other: 0, total: 0 };
  for (const r of rows) {
    const n = (k: keyof typeof COL) => Number(r[COL[k]]) || 0;
    counts.A += n("A");
    counts.B += n("B");
    counts.C += n("C");
    counts.D += n("D");
    counts.F += n("F");
    counts.S += n("S");
    counts.U += n("U");
    counts.W += n("W");
    counts.other += n("IN") + n("LA") + n("AU") + n("NR");
    counts.total += n("TOTAL");
  }
  const letters = counts.A + counts.B + counts.C + counts.D + counts.F;
  const terms = rows.map((r) => r[0]).sort();
  return {
    sections: rows.length,
    students: counts.total,
    counts,
    gpa: letters ? Math.round(((4 * counts.A + 3 * counts.B + 2 * counts.C + counts.D) / letters) * 100) / 100 : null,
    from: terms[0],
    to: terms.at(-1)!,
  };
}

/**
 * @param nameToUnity normalized "first last" → unity id, from the class schedule.
 * @param norm the same name normalizer used to build `nameToUnity`.
 */
export function buildGrades(
  courses: Record<string, GradientCourse>,
  nameToUnity: Map<string, string>,
  norm: (s: string) => string,
  now = new Date(),
): Record<string, CourseGrades> {
  const cutoff = now.getFullYear() - RECENT_YEARS;
  const out: Record<string, CourseGrades> = {};
  for (const [id, c] of Object.entries(courses)) {
    const rows = c.sections.filter((r) => Number(r[COL.TOTAL]) > 0);
    if (!rows.length) continue;
    const allTime = summarize(rows);
    if (allTime.students < MIN_STUDENTS) continue;

    const recentRows = rows.filter((r) => termYear(r[0]) > cutoff);
    const recent = recentRows.length ? summarize(recentRows) : null;

    const byInstructor = new Map<string, Row[]>();
    for (const r of recentRows) (byInstructor.get(r[2]) ?? byInstructor.set(r[2], []).get(r[2])!).push(r);
    let hidden = 0;
    const instructors: CourseGrades["instructors"] = [];
    for (const [raw, rs] of byInstructor) {
      const s = summarize(rs);
      if (s.students < MIN_STUDENTS) {
        hidden++;
        continue;
      }
      const [last, first = ""] = raw.split(",");
      const name = `${first.trim()} ${last.trim()}`.trim();
      instructors.push({ ...s, name, unityId: nameToUnity.get(norm(name)) ?? null });
    }
    instructors.sort((a, b) => b.students - a.students);

    out[id] = CourseGrades.parse({
      recent: recent && recent.students >= MIN_STUDENTS ? recent : null,
      allTime,
      instructors,
      hiddenInstructors: hidden,
    });
  }
  return out;
}
