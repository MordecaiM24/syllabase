/**
 * Canonical data shapes, shared by the pipeline (writes) and the app (reads).
 * Keep this file dependency-free apart from zod so both runtimes can import it.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Requirements: a boolean expression tree.
// ---------------------------------------------------------------------------

export const Standing = z.enum([
  "freshman",
  "sophomore",
  "junior",
  "senior",
  "undergraduate",
  "graduate", // any grad student / graduate standing
  "masters",
  "doctoral",
]);
export type Standing = z.infer<typeof Standing>;

/** Letter grade floor, e.g. "C-" in "C- or better in CSC 216". */
export const Grade = z.enum(["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-"]);

export type Req =
  | { kind: "all"; of: Req[] }
  /** At least one (or `count`) of the children: "two of the following: ...". */
  | { kind: "any"; of: Req[]; count?: number }
  /** A specific course. `concurrent` = may be taken at the same time ("pre- or corequisite"). */
  | { kind: "course"; course: string; minGrade?: z.infer<typeof Grade>; concurrent?: boolean }
  | { kind: "standing"; standing: Standing; orAbove?: boolean }
  /** Major/minor/program/college/student-population membership. */
  | { kind: "program"; text: string }
  /** N courses/credits from a described pool: "3 hrs of History", "one 300-level SOC course". */
  | { kind: "coursework"; text: string; subject?: string; minLevel?: number; credits?: number; count?: number }
  /** Instructor/department consent. Usually an alternative ("or permission of instructor"). */
  | { kind: "permission"; text: string }
  /** Placement test, exam score, GPA. */
  | { kind: "test"; text: string }
  /** Anything else, verbatim. */
  | { kind: "other"; text: string };

export const Req: z.ZodType<Req> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("all"), of: z.array(Req).min(2) }),
    z.object({ kind: z.literal("any"), of: z.array(Req).min(2), count: z.number().int().min(2).optional() }),
    z.object({
      kind: z.literal("course"),
      course: z.string().regex(/^[A-Z]{1,5}\d{3}[A-Z]?$/),
      minGrade: Grade.optional(),
      concurrent: z.boolean().optional(),
    }),
    z.object({ kind: z.literal("standing"), standing: Standing, orAbove: z.boolean().optional() }),
    z.object({ kind: z.literal("program"), text: z.string().min(1) }),
    z.object({
      kind: z.literal("coursework"),
      text: z.string().min(1),
      subject: z.string().optional(),
      minLevel: z.number().int().optional(),
      credits: z.number().optional(),
      count: z.number().int().optional(),
    }),
    z.object({ kind: z.literal("permission"), text: z.string().min(1) }),
    z.object({ kind: z.literal("test"), text: z.string().min(1) }),
    z.object({ kind: z.literal("other"), text: z.string().min(1) }),
  ]),
);

export const ParsedBy = z.enum(["none", "rule", "llm", "manual"]);

export const Requisites = z.object({
  /** Original catalog text, untouched. null when the course has none. */
  text: z.string().nullable(),
  prerequisite: Req.nullable(),
  corequisite: Req.nullable(),
  /** Enrollment restrictions ("R:", "Restricted to ..."). */
  restriction: Req.nullable(),
  /** Courses that block enrollment ("Cannot have taken CSC 116"). */
  excludes: z.array(z.string()),
  /** Leftover prose that isn't a requirement. */
  notes: z.array(z.string()),
  parsedBy: ParsedBy,
  /** Model id when parsedBy === "llm". */
  model: z.string().optional(),
  /** Set when the parse is known to be shaky; UI should show the raw text prominently. */
  flagged: z.string().optional(),
});
export type Requisites = z.infer<typeof Requisites>;

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export const Term = z.enum(["fall", "spring", "summer"]);

export const Course = z.object({
  id: z.string(), // "CSC316"
  code: z.string(), // "CSC 316"
  subject: z.string(), // "CSC"
  number: z.string(), // "316"
  title: z.string(),
  description: z.string(),
  credits: z.object({ min: z.number(), max: z.number() }),
  level: z.enum(["undergraduate", "graduate"]),
  crossListed: z.array(z.string()),
  gep: z.array(z.string()),
  offered: z.object({
    terms: z.array(Term),
    /** e.g. "alternate odd years", "based upon demand" */
    pattern: z.string().nullable(),
  }),
  creditExclusions: z.array(z.string()),
  requisites: Requisites,
  catalogUrl: z.string(),
});
export type Course = z.infer<typeof Course>;

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

export const Meeting = z.object({
  days: z.string(), // "MW", "" when TBA
  start: z.string().nullable(), // "11:45" (24h)
  end: z.string().nullable(),
  location: z.string().nullable(),
});

export const Section = z.object({
  course: z.string(),
  term: z.string(), // "2268"
  section: z.string(),
  component: z.string(), // Lec, Lab, Rec, ...
  classNumber: z.string().nullable(),
  status: z.string(), // Open, Closed, Waitlist, Reserved
  seats: z.object({ open: z.number(), capacity: z.number() }).nullable(),
  meetings: z.array(Meeting),
  instructors: z.array(z.object({ name: z.string(), unityId: z.string().nullable() })),
  dates: z.string().nullable(),
  topic: z.string().nullable(),
  online: z.boolean(),
});
export type Section = z.infer<typeof Section>;

// ---------------------------------------------------------------------------
// Instructors
// ---------------------------------------------------------------------------

export const Instructor = z.object({
  id: z.string(), // unity id when known, else slug of name
  name: z.string(), // "Jason King"
  courses: z.array(z.string()),
  rmp: z
    .object({
      legacyId: z.number(),
      rating: z.number().nullable(),
      difficulty: z.number().nullable(),
      wouldTakeAgain: z.number().nullable(),
      numRatings: z.number(),
      department: z.string().nullable(),
    })
    .nullable(),
});
export type Instructor = z.infer<typeof Instructor>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** All course ids referenced anywhere in a requirement tree. */
export function reqCourses(r: Req | null | undefined, out: string[] = []): string[] {
  if (!r) return out;
  if (r.kind === "course") out.push(r.course);
  else if (r.kind === "all" || r.kind === "any") r.of.forEach((x) => reqCourses(x, out));
  return out;
}

// ---------------------------------------------------------------------------
// Grades (aggregated from Gradient; per-section rows are never shipped)
// ---------------------------------------------------------------------------

/** Final-grade counts. Gradient reports letter grades without +/-. */
export const GradeCounts = z.object({
  A: z.number(),
  B: z.number(),
  C: z.number(),
  D: z.number(),
  F: z.number(),
  S: z.number(),
  U: z.number(),
  W: z.number(),
  /** IN, LA, AU, NR */
  other: z.number(),
  total: z.number(),
});
export type GradeCounts = z.infer<typeof GradeCounts>;

export const GradeSummary = z.object({
  sections: z.number(),
  students: z.number(),
  counts: GradeCounts,
  /** Approximate: A=4 … F=0 over letter grades only (no +/- in source). */
  gpa: z.number().nullable(),
  /** Term codes covered, e.g. "2238".."2266". */
  from: z.string(),
  to: z.string(),
});
export type GradeSummary = z.infer<typeof GradeSummary>;

export const CourseGrades = z.object({
  /** Last five years. */
  recent: GradeSummary.nullable(),
  allTime: GradeSummary,
  /** Recent window, instructors with >= minStudents only. */
  instructors: z.array(GradeSummary.extend({ name: z.string(), unityId: z.string().nullable() })),
  /** Instructors left out for having too few students. */
  hiddenInstructors: z.number(),
});
export type CourseGrades = z.infer<typeof CourseGrades>;
