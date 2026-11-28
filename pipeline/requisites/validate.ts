/**
 * Deterministic sanity checks for a parsed Requisites against its source text.
 * These don't judge the boolean structure; they catch invented or dropped courses.
 */
import { type Requisites, reqCourses } from "../../lib/schema.ts";

/**
 * 3-digit course-like numbers in text. Skips levels ("300-level", "300 or above", "500-600 level"),
 * scores ("a score of 688", "550 or better on the SAT"), and quantities ("100 hours").
 */
export function courseNumbers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<!\d)(\d{3}(?:[A-Z](?![a-zA-Z]))?)(?![\d])/g)) {
    const before = text.slice(Math.max(0, m.index - 20), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 25);
    if (/^\s*(?:\/\s*\d{3}\s*)?(?:-\s*\d{3}\s*)?-?\s*level/i.test(after)) continue;
    if (/^\s*(?:or|and)\s+(?:above|higher|better)/i.test(after)) continue;
    if (/^\s*(?:hours?|hrs?)\b/i.test(after)) continue;
    if (/^\s*on\s+(?:the|an?)\b/i.test(after)) continue; // "480 on the SAT"
    if (/section\s*$/i.test(before)) continue; // "Section 601"
    if (/(?:score of|scores? on|on the|of at least)\s*$/i.test(before)) continue;
    out.push(m[1]);
  }
  return out;
}

/** "BM(M)E 201" / "BM[M]E 201" → also mention "BME" and "BMME" so subject checks pass. */
function expandSubjects(upper: string): string {
  return upper.replace(/\b([A-Z]+)[([]([A-Z]+)[)\]]([A-Z]+)\b/g, "$1$3 $1$2$3 $&");
}

const has = (hay: string, needle: string, isNum: boolean) =>
  new RegExp(isNum ? `(?<!\\d)${needle}(?!\\d)` : `(?<![A-Z])${needle}(?![A-Z])`).test(hay);

export function validate(text: string, r: Requisites, courseId?: string): string[] {
  const issues: string[] = [];
  const upper = expandSubjects(text.toUpperCase());
  const trees = [r.prerequisite, r.corequisite, r.restriction];
  const courses = [...trees.flatMap((t) => reqCourses(t)), ...r.excludes];

  for (const c of courses) {
    const m = /^([A-Z]+)(\d{3}[A-Z]?)$/.exec(c);
    if (!m) {
      issues.push(`malformed code ${c}`);
      continue;
    }
    const [, subj, num] = m;
    if (!has(upper, subj, false)) issues.push(`subject of ${c} not in text`);
    if (!has(upper, num, true)) issues.push(`number of ${c} not in text`);
  }

  const own = courseId?.replace(/^[A-Z]+/, "");
  const covered = new Set(courses.map((c) => c.replace(/^[A-Z]+/, "")));
  // Only notes may mention a course without a course node (e.g. "recommended: CSC 116").
  // Course numbers buried in tree free-text lose graph edges, so they count as dropped.
  const prose = r.notes.join(" ").toUpperCase();
  for (const n of new Set(courseNumbers(text))) {
    if (n === own) continue;
    if (!covered.has(n) && !has(prose, n, true)) issues.push(`dropped ${n}`);
  }
  return issues;
}
