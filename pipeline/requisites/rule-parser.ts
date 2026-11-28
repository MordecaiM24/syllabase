/**
 * Deterministic requisite parser for the easy cases only.
 *
 * Strategy: tokenize the whole paragraph into a small closed vocabulary
 * (labels, course codes, standing phrases, and/or/comma, parens, `;`/`.`).
 * Any character sequence outside that vocabulary means "prose" and the
 * paragraph is deferred (return null) to the LLM pass. Precision over recall:
 * when the structure is ambiguous (mixed and/or at one level, grade scope
 * unclear, dangling operators, ...) we defer rather than guess.
 */
import type { Req, Requisites } from "../../lib/schema.ts";
import { clean } from "../lib/text.ts";

export type RuleContext = {
  /** The course whose requisites these are, e.g. "CSC316". */
  courseId: string;
  /** Known subject codes ("CSC", "MA", ...). */
  subjects: Set<string>;
  /** Known course ids ("CSC316", ...), including cross-listed codes. */
  courses: Set<string>;
};

type Kind = "prerequisite" | "corequisite" | "restriction";
type Grade = NonNullable<Extract<Req, { kind: "course" }>["minGrade"]>;

// ---------------------------------------------------------------------------
// Paragraph classification
// ---------------------------------------------------------------------------

const NON_REQUISITE =
  /^(?:Typically offered|Offered (?:in|every|alternate)|GEP\b|This course (?:is offered|cannot|does not)|X\s*:)/i;
/** Credit-exclusion sentences ("Credit is not allowed for both X and Y."). Handled elsewhere. */
const CREDIT_SENTENCE = /\bCredit (?:is not|will not be|not) (?:allowed|given)\b[^.]*(?:\.|$)/gi;

export function isRequisiteParagraph(text: string): boolean {
  const t = clean(text);
  if (!t || NON_REQUISITE.test(t)) return false;
  // A pure credit-exclusion paragraph is not a requisite; one with extra text may be.
  if (/^Credit (?:is not|will not be|not) (?:allowed|given)\b/i.test(t)) {
    return t.replace(CREDIT_SENTENCE, "").replace(/[\s.;]+/g, "") !== "";
  }
  return true;
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type Op = "," | "and" | "or" | ",and" | ",or";
type Tok =
  | { t: "label"; kind: Kind }
  /**
   * `tail`: must be the last term of its group/segment (a prefix grade or "either"
   * phrase whose scope would otherwise be unclear). `head`: must be the first
   * term (a course with a trailing "with a grade of C or better").
   */
  | { t: "atom"; req: Req; tail?: boolean; head?: boolean; graded?: boolean }
  | { t: "op"; v: Op }
  | { t: "open"; c: "(" | "[" }
  /** `grade`: "(A or B) with a grade of C- or better" applies to every course in the group. */
  | { t: "close"; c: ")" | "]"; grade?: Grade }
  | { t: "sep"; c: ";" | "." };

const LABELS: [RegExp, Kind][] = [
  [/(?:Prerequisites?|Pre-requisites?|Prerequisiste|Pre-reqs?|Prereqs?)\s*:/iy, "prerequisite"],
  [/(?:Corequisites?|Co-requisites?|Corerequisites?|Co-reqs?|Coreqs?)\s*:/iy, "corequisite"],
  [/(?:Restrictions?|Restricted to|Requisites?|Requirements?)\s*:/iy, "restriction"],
];
/** Single-letter labels: only at the very start or right after `;` / `.`. */
const SHORT_LABELS: [RegExp, Kind][] = [
  [/P\s*:/y, "prerequisite"],
  [/C\s*:/y, "corequisite"],
  [/R\s*:/y, "restriction"],
];

type StandingName = Extract<Req, { kind: "standing" }>["standing"];
const APOS = "['’]";
/** Standing phrases. Matched case-insensitively, longest-first by construction. */
const STANDINGS: [RegExp, (m: RegExpExecArray) => Req][] = [
  [
    // "Junior or Senior standing", "Graduate or Senior Standing"
    /(freshman|sophomore|junior|senior|graduate) or (sophomore|junior|senior|graduate) standing\b/iy,
    (m) => ({ kind: "any", of: [st(m[1].toLowerCase() as StandingName), st(m[2].toLowerCase() as StandingName)] }),
  ],
  [
    /(freshman|sophomore|junior|senior) (?:\(or above\)|or higher) standing\b/iy,
    (m) => st(m[1].toLowerCase() as StandingName, true),
  ],
  [
    /(freshman|sophomore|junior|senior) standing(?: (?:or|and) (?:above|higher))?\b/iy,
    (m) => st(m[1].toLowerCase() as StandingName, / (?:or|and) /i.test(m[0])),
  ],
  [/grad(?:uate)? standing\b/iy, () => st("graduate")],
  [/graduate students(?: only)?\b/iy, () => st("graduate")],
  [new RegExp(`master${APOS}?s (?:students?|standing)(?: only)?\\b`, "iy"), () => st("masters")],
  [/doctoral (?:students?|standing)(?: only)?\b/iy, () => st("doctoral")],
];
function st(standing: StandingName, orAbove = false): Req {
  return orAbove ? { kind: "standing", standing, orAbove: true } : { kind: "standing", standing };
}

const GRADE = "([A-D][+-]?)";
const PREFIX_GRADE = new RegExp(`(?:(?:[Aa] )?[Gg]rade of )?${GRADE} or (?:better|higher) in `, "y");
const POSTFIX_GRADE = new RegExp(
  `(?: ?\\((?:with )?(?:a )?(?:grade of )?${GRADE} or (?:better|higher)\\)|,? with (?:a )?(?:grade of )?${GRADE} or (?:better|higher))`,
  "y",
);
const NUM = "(\\d{3}[A-Z]?)(?![\\w/-])";
/** "OR(IE,MA) 505", "ST (MA) 746", "ARE(EC) 301" */
const PAREN_XLIST = new RegExp(`([A-Z]{1,5}) ?\\(([A-Z]{1,5}(?:, ?[A-Z]{1,5})*)\\) ?${NUM}`, "y");
/** "CSC/ECE 573", "CSC 316", "PY208" */
const COURSE = new RegExp(`([A-Z]{1,5}(?:/[A-Z]{1,5})*) ?${NUM}`, "y");
const BARE = new RegExp(NUM, "y");

class Defer extends Error {}
function defer(why: string): never {
  throw new Defer(why);
}

function tokenize(s: string, ctx: RuleContext): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  let lastSubject: string | null = null; // for bare numbers ("BIO 181 or 183")

  const at = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = i;
    const m = re.exec(s);
    if (m) i = re.lastIndex;
    return m;
  };

  /** Builds a course atom from subject(s) + number. Unknown subjects defer. */
  const courseReq = (subjects: string[], number: string): Req => {
    for (const sub of subjects) if (!ctx.subjects.has(sub)) defer(`unknown subject ${sub}`);
    const ids = [...new Set(subjects.map((sub) => sub + number))];
    if (ids.length === 1) return { kind: "course", course: ids[0] };
    const known = ids.filter((id) => ctx.courses.has(id));
    const use = known.length ? known : ids;
    return use.length === 1
      ? { kind: "course", course: use[0] }
      : { kind: "any", of: use.map((course) => ({ kind: "course", course })) };
  };

  /** Tries to read one course code at i (not a bare number). */
  const readCourse = (): Req | null => {
    let m = at(PAREN_XLIST);
    if (m) {
      lastSubject = null; // don't let "456" after a cross-list guess a subject
      return courseReq([m[1], ...m[2].split(/, ?/)], m[3]);
    }
    m = at(COURSE);
    if (m) {
      const subs = m[1].split("/");
      lastSubject = subs.length === 1 ? subs[0] : null;
      return courseReq(subs, m[2]);
    }
    return null;
  };

  while (true) {
    while (i < s.length && s[i] === " ") i++;
    if (i >= s.length) break;
    const prev = toks.at(-1);

    // Labels: only at a segment boundary.
    const boundary = !prev || prev.t === "sep" || (prev.t === "op" && (prev.v === "," || prev.v === "and"));
    if (boundary) {
      let hit: Kind | null = null;
      for (const [re, kind] of LABELS) if (!hit && at(re)) hit = kind;
      if (!hit && (!prev || prev.t === "sep")) for (const [re, kind] of SHORT_LABELS) if (!hit && at(re)) hit = kind;
      if (hit) {
        // "X, Corequisite: Y" / "X and Corequisite: Y": the joiner belongs to neither side.
        if (prev?.t === "op") toks.pop();
        toks.push({ t: "label", kind: hit });
        lastSubject = null;
        continue;
      }
    }

    let m: RegExpExecArray | null = null;
    let matched = false;
    for (const [re, build] of STANDINGS) {
      if ((m = at(re))) {
        toks.push({ t: "atom", req: build(m) });
        matched = true;
        break;
      }
    }
    if (matched) continue;

    // "C- or better in X" / "Grade of C or better in (X or Y)" / "... in both X and Y".
    if ((m = at(PREFIX_GRADE))) {
      const grade = m[1] as Grade;
      const atStart = !prev || prev.t === "sep" || prev.t === "label" || prev.t === "open";
      let req: Req;
      let open: RegExpExecArray | null;
      if ((open = at(/[([]/y))) {
        req = readChain();
        if (!at(open[0] === "(" ? /\)/y : /\]/y)) defer("grade group not closed");
      } else if (at(/both /y)) {
        req = readChain();
        if (req.kind !== "all") defer("'both' without a pure and-list");
      } else if (at(/either /y)) {
        req = readChain();
        if (req.kind !== "any") defer("'either' without a pure or-list");
      } else {
        const start = i;
        req = readChain();
        // A grade distributes over a list only when it heads the segment:
        // "C- or better in A and B" yes, "X and C- or better in A and B" no.
        if (!atStart && reqCourseCount(req) > 1 && /\b(?:and|or)\b|,/.test(s.slice(start, i))) {
          defer("prefix grade scope unclear");
        }
      }
      toks.push({ t: "atom", req: withGrade(req, grade), tail: true, graded: true });
      continue;
    }

    // "either X or Y" as the last term: an explicit group.
    if (at(/either /y)) {
      const req = readChain();
      if (req.kind !== "any") defer("'either' without a pure or-list");
      toks.push({ t: "atom", req, tail: true });
      continue;
    }

    const c = readTerm();
    if (c) {
      const g = at(POSTFIX_GRADE);
      if (g) toks.push({ t: "atom", req: withGrade(c, (g[1] ?? g[2]) as Grade), head: true });
      else toks.push({ t: "atom", req: c });
      continue;
    }

    if ((m = at(/(and|or|&)\b|,|&/y))) {
      const v: Op = m[0] === "," ? "," : m[0] === "or" ? "or" : "and";
      if (prev?.t === "op") {
        if (prev.v === "," && v !== ",") prev.v = v === "and" ? ",and" : ",or";
        else defer("doubled operator");
      } else toks.push({ t: "op", v });
      continue;
    }
    if ((m = at(/[([]/y))) {
      toks.push({ t: "open", c: m[0] as "(" | "[" });
      continue;
    }
    if ((m = at(/[)\]]/y))) {
      const g = at(POSTFIX_GRADE);
      toks.push({ t: "close", c: m[0] as ")" | "]", ...(g ? { grade: (g[1] ?? g[2]) as Grade } : {}) });
      continue;
    }
    if ((m = at(/[;.]/y))) {
      if (prev?.t === "op") defer("operator before boundary");
      toks.push({ t: "sep", c: m[0] as ";" | "." });
      lastSubject = null;
      continue;
    }
    defer(`unknown text at "${s.slice(i, i + 20)}"`);
  }
  return toks;

  /** A course code, or a bare number inheriting the previous subject. */
  function readTerm(): Req | null {
    const c = readCourse();
    if (c) return c;
    const m = at(BARE);
    if (!m) return null;
    if (!lastSubject) defer(`bare number ${m[1]} with no subject`);
    return courseReq([lastSubject], m[1]);
  }

  /**
   * Reads "X", "X or Y or Z", "X, Y, and Z" (courses only) and returns the combined
   * node. Stops before an operator that isn't followed by a course.
   */
  function readChain(): Req {
    const first = readTerm();
    if (!first) defer("expected a course");
    const items = [first];
    const ops: Op[] = [];
    while (true) {
      const save = i;
      const m = at(/ ?(, ?(?:and |or )?|and |or |& ?)/y);
      if (!m) break;
      const next = readTerm();
      if (!next) {
        i = save;
        break;
      }
      const raw = m[1].replace(/\s+/g, "");
      ops.push(raw === "," ? "," : raw === ",and" ? ",and" : raw === ",or" ? ",or" : raw === "or" ? "or" : "and");
      items.push(next);
    }
    return combine(items, ops);
  }
}

function reqCourseCount(r: Req): number {
  if (r.kind === "course") return 1;
  if (r.kind === "all" || r.kind === "any") return r.of.reduce((n, x) => n + reqCourseCount(x), 0);
  return 0;
}

/** Applies a minimum grade to every course in a courses-only tree. */
function withGrade(r: Req, grade: Grade): Req {
  if (r.kind === "course") {
    if (r.minGrade) defer("double grade");
    return { ...r, minGrade: grade };
  }
  if (r.kind === "all" || r.kind === "any") return { kind: r.kind, of: r.of.map((x) => withGrade(x, grade)) };
  defer("grade on a non-course term");
}

// ---------------------------------------------------------------------------
// Expression parser (one segment at a time)
// ---------------------------------------------------------------------------

function parseSegment(toks: Tok[]): Req {
  // Scope checks for grade / "either" phrases.
  toks.forEach((tok, k) => {
    if (tok.t !== "atom") return;
    const prev = toks[k - 1];
    const next = toks[k + 1];
    // A single graded course may be followed by another grade phrase, which bounds
    // its scope: "C- or better in BIO 183 and B- or better in BIO 267".
    const after = toks[k + 2];
    const bounded =
      tok.graded && tok.req.kind === "course" && next?.t === "op" && after?.t === "atom" && after.graded;
    if (tok.tail && next && next.t !== "close" && !bounded) defer("tail phrase not last in its group");
    if (tok.head && prev && prev.t !== "open") defer("postfix grade scope unclear");
  });

  let pos = 0;
  const seq = (closer: ")" | "]" | null): Req => {
    const items: Req[] = [];
    const ops: Op[] = [];
    while (true) {
      const tok = toks[pos++];
      if (!tok) defer("unexpected end");
      if (tok.t === "atom") items.push(tok.req);
      else if (tok.t === "open") items.push(seq(tok.c === "(" ? ")" : "]"));
      else defer(`unexpected ${tok.t}`);

      const next = toks[pos];
      if (!next) {
        if (closer) defer("unclosed group");
        break;
      }
      if (next.t === "close") {
        if (next.c !== closer) defer("mismatched bracket");
        pos++;
        const r = combine(items, ops);
        return next.grade ? withGrade(r, next.grade) : r;
      }
      if (next.t !== "op") defer("adjacent terms without operator");
      ops.push(next.v);
      pos++;
    }
    return combine(items, ops);
  };
  const r = seq(null);
  if (pos !== toks.length) defer("trailing tokens");
  return r;
}

function combine(items: Req[], ops: Op[]): Req {
  if (items.length === 1) return items[0];
  const isAnd = (o: Op) => o === "," || o === "and" || o === ",and";
  const isOr = (o: Op) => o === "or" || o === ",or";
  if (ops.every(isAnd)) return group("all", items);
  if (ops.every(isOr)) return group("any", items);
  // Oxford or-list: "A, B, or C".
  if (ops.at(-1) === ",or" && ops.slice(0, -1).every((o) => o === ",")) return group("any", items);
  defer("mixed operators without grouping");
}

/** Builds an all/any node, flattening same-kind children and collapsing singletons. */
function group(kind: "all" | "any", items: Req[]): Req {
  const of: Req[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    for (const x of it.kind === kind ? it.of : [it]) {
      const key = JSON.stringify(x);
      if (!seen.has(key)) {
        seen.add(key);
        of.push(x);
      }
    }
  }
  return of.length === 1 ? of[0] : { kind, of };
}

function normalize(r: Req): Req {
  if (r.kind !== "all" && r.kind !== "any") return r;
  return group(r.kind, r.of.map(normalize));
}

function reqHasCourse(r: Req): boolean {
  return reqCourseCount(r) > 0;
}

function mentions(r: Req, id: string): boolean {
  if (r.kind === "course") return r.course === id;
  if (r.kind === "all" || r.kind === "any") return r.of.some((x) => mentions(x, id));
  return false;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export function ruleParse(text: string, ctx: RuleContext): Requisites | null {
  try {
    return parse(text, ctx);
  } catch (e) {
    if (e instanceof Defer) return null;
    throw e;
  }
}

/** Like ruleParse, but returns the deferral reason instead of null (for debugging/stats). */
export function ruleParseExplain(text: string, ctx: RuleContext): Requisites | string {
  try {
    return parse(text, ctx);
  } catch (e) {
    if (e instanceof Defer) return e.message;
    throw e;
  }
}

function parse(text: string, ctx: RuleContext): Requisites {
  const body = clean(text).replace(CREDIT_SENTENCE, " ").trim();
  if (!body) defer("empty");
  const toks = tokenize(body, ctx);

  // Split into segments at labels and sentence/semicolon boundaries.
  const parts: Record<Kind, Req[]> = { prerequisite: [], corequisite: [], restriction: [] };
  let kind: Kind = "prerequisite"; // unlabeled leading text: "C- or better in CE 225."
  let cur: Tok[] = [];
  let labelPending = false;
  let afterPeriod = false;
  let seen = 0;
  const flush = () => {
    if (cur.length) {
      parts[kind].push(parseSegment(cur));
      seen++;
    } else if (labelPending) defer("empty label");
    cur = [];
    labelPending = false;
  };
  for (const tok of toks) {
    if (tok.t === "label") {
      flush();
      kind = tok.kind;
      labelPending = true;
      afterPeriod = false;
    } else if (tok.t === "sep") {
      flush();
      if (tok.c === ".") afterPeriod = true;
    } else {
      // "; X" continues the current label, but a new unlabeled *sentence* might not.
      if (!cur.length && !labelPending && afterPeriod && seen) defer("unlabeled sentence after a period");
      cur.push(tok);
    }
  }
  flush();

  const out = (k: Kind): Req | null => {
    const xs = parts[k];
    if (!xs.length) return null;
    const r = normalize(xs.length === 1 ? xs[0] : group("all", xs));
    if (mentions(r, ctx.courseId)) defer("self reference");
    // "R: EAC 540 and EAC 542" is probably a mislabeled prerequisite; let the LLM decide.
    if (k === "restriction" && reqHasCourse(r)) defer("courses under a restriction label");
    return r;
  };
  const result: Requisites = {
    text,
    prerequisite: out("prerequisite"),
    corequisite: out("corequisite"),
    restriction: out("restriction"),
    excludes: [],
    notes: [],
    parsedBy: "rule",
  };
  if (!result.prerequisite && !result.corequisite && !result.restriction) defer("nothing parsed");
  return result;
}
