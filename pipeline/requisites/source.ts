/**
 * Decide which requisite text is authoritative for each course. Used by both the parser and the
 * build so they can't disagree.
 *
 * The catalog and the class search usually carry identical text. Where they differ:
 *  - dual-level blocks ("ANT 416/ANT 516"): the catalog repeats one course's text on its sibling,
 *    so an undergraduate course can end up requiring graduate standing. The class search keeps
 *    text per course; use it.
 *  - otherwise we can't tell which is current. Keep the catalog's and surface the other.
 */
import type { RawCourse } from "../scrape-catalog.ts";
import type { CourseText } from "../scrape-schedule.ts";
import { isRequisiteParagraph } from "./rule-parser.ts";

export type Source = { text: string | null; alt: string | null };

const bare = (s: string) => s.replace(/[\s()[\].,;:]+/g, " ").trim().toLowerCase();
const number = (id: string) => id.replace(/^[A-Z]+/, "");
const COURSE = /^[A-Z]+\d{3}[A-Z]?$/;

/** Own block (listed first) wins; otherwise any block that lists the code. */
export function ownBlocks(blocks: RawCourse[]): Map<string, RawCourse> {
  const own = new Map<string, RawCourse>();
  for (const b of blocks) if (!own.has(b.id)) own.set(b.id, b);
  for (const b of blocks) for (const c of b.codes) if (!own.has(c)) own.set(c, b);
  return own;
}

export function requisiteSources(blocks: RawCourse[], courseText: Record<string, CourseText>): Map<string, Source> {
  const out = new Map<string, Source>();
  for (const [id, b] of ownBlocks(blocks)) {
    const catalog = b.extras.map((e) => e.text).filter(isRequisiteParagraph).join(" ; ") || null;
    const search = courseText[id]?.requisites ?? null;
    const dual = b.codes.some((c) => number(c) !== number(id));
    if (search && (!catalog || bare(search) !== bare(catalog))) {
      out.set(id, dual || !catalog ? { text: search, alt: null } : { text: catalog, alt: search });
    } else out.set(id, { text: catalog, alt: null });
  }
  for (const [id, t] of Object.entries(courseText))
    if (!out.has(id) && COURSE.test(id)) out.set(id, { text: t.requisites, alt: null });
  return out;
}
