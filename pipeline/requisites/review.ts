/**
 * Deterministic pass over every finished parse (rule or LLM): repairs that are certain, and flags
 * for text whose grouping can't be determined. Both models were given the same comma rule, so their
 * agreement says nothing about whether that rule is right for a given course.
 */
import type { Req, Requisites } from "../../lib/schema.ts";

const isCondition = (r: Req) => r.kind === "program" || (r.kind === "standing");

function merge(a: Req | null, b: Req): Req {
  if (!a) return b;
  const of = [...(a.kind === "all" ? a.of : [a]), ...(b.kind === "all" ? b.of : [b])];
  return { kind: "all", of };
}

/** "C: EE majors only" / "Corequisite: Social Work Majors": a major can't be taken as a corequisite. */
function moveConditions(r: Requisites): Requisites {
  const c = r.corequisite;
  if (!c) return r;
  const parts = c.kind === "all" ? c.of : [c];
  const cond = parts.filter(isCondition);
  const keep = parts.filter((x) => !isCondition(x));
  if (!cond.length) return r;
  return {
    ...r,
    corequisite: keep.length === 0 ? null : keep.length === 1 ? keep[0] : { kind: "all", of: keep },
    restriction: cond.reduce<Req | null>((acc, x) => merge(acc, x), r.restriction),
  };
}

const CODE = String.raw`(?:[A-Z]{1,5}(?:\s?[/(][A-Z,/]+\)?)?\s?)?\d{3}[A-Z]?`;
const LIST = String.raw`${CODE}(?:\s*,\s*${CODE})+`;
// "A, B or C": is that A and (B or C), or any of the three? ("A, B, or C" is plain English: any.)
const UNMARKED = new RegExp(String.raw`(?:^|[^\w/])(${LIST})\s+or\s+${CODE}(?!\s*,\s*\w)`);
// "A, B, or equivalent": all of A and B (or an equivalent), or any one?
const TRAILING = new RegExp(String.raw`(?:^|[^\w/])(${LIST})\s*,?\s+or\s+(?:equivalent|permission|consent)`);

/** Reason the grouping can't be determined from the text, or null. */
export function ambiguity(text: string): string | null {
  // Grouped or introduced lists are explicit; drop them before looking.
  const plain = text
    .replace(/\b(?:one|two|any|either|at least one)\b(?:\s+\w+){0,5}?\s*(?:of|from)\b[^;.]*/gi, " ")
    .replace(/\([^()]*\bor\b[^()]*\)|\[[^[\]]*\bor\b[^[\]]*\]/g, " ")
    .replace(/\bor\s+(?:better|higher|above)\b/gi, " ");
  for (const clause of plain.split(/;|\.\s|,?\s*co-?requisites?:|,\s*C:/i)) {
    const ors = [...clause.matchAll(/\d{3}[A-Z]?\s+or\s+(?:[A-Z]|\d)/g)].length;
    const m = TRAILING.exec(clause) ?? (ors === 1 ? UNMARKED.exec(clause) : null);
    if (m)
      return `The wording (\u201c${m[0].replace(/^[^\w]+/, "").trim().slice(0, 70)}\u201d) doesn't say whether the comma-separated courses are all required or are alternatives.`;
  }
  return null;
}

export function review(r: Requisites): Requisites {
  if (!r.text || r.parsedBy === "manual") return r;
  const fixed = moveConditions(r);
  const why = ambiguity(r.text);
  if (!why || fixed.flagged?.includes(why)) return fixed;
  return { ...fixed, flagged: why };
}
