import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Requisites, type Req } from "../../lib/schema.ts";
import { isRequisiteParagraph, ruleParse, type RuleContext } from "./rule-parser.ts";

// A fixed slice of the real subject list (MAT/MADT/IE/BMME are retired or bogus and
// deliberately absent; "OR" is a real subject — Operations Research).
const SUBJECTS = new Set(
  (
    "ACC ADN AEC ANS ANT ARE BAE BCH BEC BIO BME BUS CE CH CHE COS CS CSC D E EC ECE ECG ECI " +
    "EMS ENG FS FTD FW GN HI IMM ISE MA MAE MB MEA MSE NE NTR OR PB PCC PO PSY PY SOC SSC " +
    "ST SW TE TT ZO FTM EAC"
  ).split(" "),
);
// Courses that currently exist. Codes outside this set (retired) are still emitted.
const COURSES = new Set(
  "CSC570 ECE570 CSC573 ECE573 EC301 ARE301 ANS415 NTR415 PO415 PB360 MB751 IMM751 OR531 MA531".split(" "),
);
const ctx = (courseId = "XXX999"): RuleContext => ({ courseId, subjects: SUBJECTS, courses: COURSES });

// Shorthands for expected trees.
const c = (course: string, minGrade?: string): Req =>
  (minGrade ? { kind: "course", course, minGrade } : { kind: "course", course }) as Req;
const all = (...of: Req[]): Req => ({ kind: "all", of });
const any = (...of: Req[]): Req => ({ kind: "any", of });
const st = (standing: string, orAbove?: boolean): Req =>
  (orAbove ? { kind: "standing", standing, orAbove } : { kind: "standing", standing }) as Req;

type Expect = { P?: Req; C?: Req; R?: Req };

const PARSES: [string, Expect][] = [
  // Standing table
  ["Prerequisite: Master's student", { P: st("masters") }],
  ["Prerequisite: Doctoral student", { P: st("doctoral") }],
  ["Prerequisite: Graduate Standing", { P: st("graduate") }],
  ["Prerequisite: Junior standing.", { P: st("junior") }],
  ["Prerequisite: Sophomore standing and above", { P: st("sophomore", true) }],
  ["Junior standing or above", { P: st("junior", true) }],
  ["R: Sophomore (or above) standing", { R: st("sophomore", true) }],
  ["Requisite: Sophomore Standing or Above", { R: st("sophomore", true) }],
  ["Requirement: Junior Standing", { R: st("junior") }],
  ["R: Graduate Students Only", { R: st("graduate") }],
  ["Restriction: Graduate or Senior Standing", { R: any(st("graduate"), st("senior")) }],
  ["Prerequisite: Senior standing or Graduate standing", { P: any(st("senior"), st("graduate")) }],
  [
    "Prerequisite: Sophomore standing, Junior standing, or Senior standing",
    { P: any(st("sophomore"), st("junior"), st("senior")) },
  ],

  // Single courses, chains, bare numbers
  ["Prerequisite: ENG 101", { P: c("ENG101") }],
  ["Prerequisite: MA 341.", { P: c("MA341") }],
  ["Prerequisite:CH 222", { P: c("CH222") }],
  ["Prerequisite: CSC 316 or ECE 309", { P: any(c("CSC316"), c("ECE309")) }],
  ["Prerequisite: CH 220 or 221 or 225", { P: any(c("CH220"), c("CH221"), c("CH225")) }],
  ["Prerequisite: MA 405, 511", { P: all(c("MA405"), c("MA511")) }],
  ["Prerequisite: MAE 302, MAE 308, MAE 310", { P: all(c("MAE302"), c("MAE308"), c("MAE310")) }],
  ["CE 250, CE 282 and CE 373.", { P: all(c("CE250"), c("CE282"), c("CE373")) }],
  ["P: SW 505 & SW 510", { P: all(c("SW505"), c("SW510")) }],
  [
    "Prerequisite: CSC 512, or CSC 548, or CSC 501",
    { P: any(c("CSC512"), c("CSC548"), c("CSC501")) },
  ],
  ["Prerequisite: ANS 150, Junior standing", { P: all(c("ANS150"), st("junior")) }],
  ["Prerequisite: PY 785 and Graduate Standing", { P: all(c("PY785"), st("graduate")) }],

  // Grouping
  [
    "Prerequisite: (ST 305 or ST 312 or ST 372) and ST 307",
    { P: all(any(c("ST305"), c("ST312"), c("ST372")), c("ST307")) },
  ],
  ["Prerequisite: MA 242 or (MA 132 and MA 231)", { P: any(c("MA242"), all(c("MA132"), c("MA231"))) }],
  [
    "Prerequisite: (ARE 303 or ARE 304), ARE 321, and (ARE 311 or ARE 312)",
    { P: all(any(c("ARE303"), c("ARE304")), c("ARE321"), any(c("ARE311"), c("ARE312"))) },
  ],
  ["Prerequisite: MSE 201 and [BIO 183 or BIO 181]", { P: all(c("MSE201"), any(c("BIO183"), c("BIO181"))) }],
  // Redundant outer parens collapse.
  [
    "Prerequisite: (BIO 105 or BIO 115 or BIO 181 or BIO 183)",
    { P: any(c("BIO105"), c("BIO115"), c("BIO181"), c("BIO183")) },
  ],
  [
    "Prerequisite: MA 141, and either COS 100 or E 115; Corequisite: MA 241",
    { P: all(c("MA141"), any(c("COS100"), c("E115"))), C: c("MA241") },
  ],

  // Cross-listing
  ["Prerequisite: CSC/ECE 570", { P: any(c("CSC570"), c("ECE570")) }],
  ["Prerequisite: PB/BIO 360", { P: c("PB360") }], // only PB360 exists
  ["Prerequisite: ARE(EC) 301", { P: any(c("ARE301"), c("EC301")) }],
  ["Prerequisite: MB (IMM) 751", { P: any(c("MB751"), c("IMM751")) }],
  ["Prerequisite: OR(E,MA) 531", { P: any(c("OR531"), c("MA531")) }], // E531 doesn't exist
  [
    "Prerequisite: ANS(NTR,PO) 415 or ANS 230 or ANS 225",
    { P: any(c("ANS415"), c("NTR415"), c("PO415"), c("ANS230"), c("ANS225")) },
  ],
  [
    "Prerequisites: CSC 501 and either ECE/CSC 570 or ECE/CSC 573",
    { P: all(c("CSC501"), any(c("ECE570"), c("CSC570"), c("ECE573"), c("CSC573"))) },
  ],

  // Labels and segments
  ["Prerequisite: ST 511, Corequisite: ST 512", { P: c("ST511"), C: c("ST512") }],
  ["Prerequisite: ISE 215 and Co-requisite: ISE 316", { P: c("ISE215"), C: c("ISE316") }],
  ["Prerequisite: CH 101. Corequisite: CH 222.", { P: c("CH101"), C: c("CH222") }],
  ["C: MEA 250; P: MEA 200 and MEA 210", { P: all(c("MEA200"), c("MEA210")), C: c("MEA250") }],
  [
    "Prerequisite: ANS 230 or FS/NTR 400; BCH 451 or ZO 421",
    { P: all(any(c("ANS230"), c("FS400"), c("NTR400")), any(c("BCH451"), c("ZO421"))) },
  ],
  [
    "Prerequisite: CH 220 or CH 221 or CH 225. Restriction: Junior or Senior Standing.",
    { P: any(c("CH220"), c("CH221"), c("CH225")), R: any(st("junior"), st("senior")) },
  ],
  [
    "Prerequisite: MSE 201 or BME 203; and Corequisite: TE 303, MAE 301, or MSE 301",
    { P: any(c("MSE201"), c("BME203")), C: any(c("TE303"), c("MAE301"), c("MSE301")) },
  ],
  // Credit-exclusion sentences are stripped (they aren't requisites).
  ["Prerequisite: Graduate standing. Credit is not allowed for both PHI 520 and PHI 420.", { P: st("graduate") }],

  // Grades
  ["Prerequisite: C- or better in CE 305", { P: c("CE305", "C-") }],
  ["C- or better in CE 282.", { P: c("CE282", "C-") }],
  ["Prerequisite: Grade of C or better in CH 101", { P: c("CH101", "C") }],
  ["Prerequisite: ACC 210 with a C+ or better", { P: c("ACC210", "C+") }],
  ["Prerequisite: ACC 310 with grade of C- or better", { P: c("ACC310", "C-") }],
  ["MSE 200 and C- or better in CE 225.", { P: all(c("MSE200"), c("CE225", "C-")) }],
  [
    "Prerequisite: ISE 135, ISE 362, and C- or better in ST 371",
    { P: all(c("ISE135"), c("ISE362"), c("ST371", "C-")) },
  ],
  ["Prerequisite: C- or better in MA 121 or MA 131", { P: any(c("MA121", "C-"), c("MA131", "C-")) }],
  ["C- or better in CE 225 and CE 282.", { P: all(c("CE225", "C-"), c("CE282", "C-")) }],
  [
    "Prerequisite: Grade of C- or better in both CHE 225 and MA 341",
    { P: all(c("CHE225", "C-"), c("MA341", "C-")) },
  ],
  [
    "Prerequisite: Grade of C or better in either MA 225 or CSC 226",
    { P: any(c("MA225", "C"), c("CSC226", "C")) },
  ],
  [
    "Prerequisite: (CH 201 or CH 203) with a grade of C- or better, Co-requisite: CH 316",
    { P: any(c("CH201", "C-"), c("CH203", "C-")), C: c("CH316") },
  ],
  [
    "Prerequisite: CSC 216 with a grade of C or better and (CSC 226 or MA 225) with a grade of C or better",
    { P: all(c("CSC216", "C"), any(c("CSC226", "C"), c("MA225", "C"))) },
  ],
  [
    "Prerequisite: ST 371 (C- or better), ISE 135, ISE 361, ISE 362",
    { P: all(c("ST371", "C-"), c("ISE135"), c("ISE361"), c("ISE362")) },
  ],
  [
    "Prerequisite: C- or better in ST 371; C or better in ISE 135",
    { P: all(c("ST371", "C-"), c("ISE135", "C")) },
  ],
  [
    "Prerequisite: C- or better in BIO 183 and B- or better in BIO 267",
    { P: all(c("BIO183", "C-"), c("BIO267", "B-")) },
  ],
  [
    "Prerequisite: C- or better in CE 250 or C- or better in CE 263; Corequisite: ST 370",
    { P: any(c("CE250", "C-"), c("CE263", "C-")), C: c("ST370") },
  ],
  [
    "Prerequisite: CH 101 and (Grade of C- or better in MA 131 or MA 141)",
    { P: all(c("CH101"), any(c("MA131", "C-"), c("MA141", "C-"))) },
  ],
  [
    "Prerequisite: EMS 204 with a B- or better; MA 131 or 141",
    { P: all(c("EMS204", "B-"), any(c("MA131"), c("MA141"))) },
  ],
];

const DEFERS: string[] = [
  // Prose / other kinds
  "Prerequisite: ANS 150 or equivalent",
  "Prerequisite: Graduate standing or PBS status",
  "Requisite: Agricultural Institute Only",
  "P: 3 hrs. of History",
  "Prerequisite: Graduate standing in CH",
  "P: SSC 112 or instructor permission",
  "Prerequisite: PRK 301, restricted to Park Scholars",
  "Prerequisite: ANT 252 and one of the following: ANT 310,325,330 or 346",
  "Prerequisite: Admission to M.A. in liberal studies",
  "Prerequisite: Junior standing in Graphic Design and 3.0 GPA or better",
  "Prerequisite: PRT 350, PRT 358, PRT 359, PRT 375, PRT 380, 100 hours of approved work experience.",
  "Prerequisite: PY 211 and Junior or higher standing in CALS",
  "Prerequisite: ECE 514, ST 371, Signals and Linear Systems; Linear Algebra",
  "CSC 216 or above",
  // Mixed operators without grouping
  "Prerequisite: CE 375, CE 470, CHE 315 or MAE 301, Corequisite: ST 511 or 515",
  "Prerequisite: ZO 160, BIO 181 or BIO 183",
  "Prerequisite: MA 121 or MA 131 or MA 141 and EC 201 or EC 205 or ARE 201",
  "Prerequisite: CSC 312 or ECE 206 and MA 421",
  // Ambiguous notation
  "Prerequisite: BCH 451, BCH 453/553",
  "Prerequisite: MB 351/352",
  "Prerequisite: PSY 240-241",
  "Prerequisite: (MB 351 and FS 231) CHE/BEC 463",
  "Prerequisite: ECE 482 OR Corequisite of BEC(MB) 320",
  "Prerequisite: MB 352 OR Corequisite of BEC(MB) 320",
  "Pre or Co-requisite of ST512",
  "Prerequisite: Bio 183 and CH 101 and CH 221 and CH 223; Or Bio 183 and CH 101 and CH 201 and CH 221",
  // Unknown subjects
  "Prerequisite: MAT 301 and MSE 500",
  "Prerequisite: OR(IE,MA) 505",
  "Pre-reqs: BM(M)E 365 or BME 311",
  // Grade scope unclear
  "Prerequisite: C- or better in PY 203 or C- or better in PY 407, and MA 341",
  "Prerequisite: C- or better in D104, ADN 111, or ADN 112, and ADN 200",
  "Prerequisite: MA 242 and C- or better in MAE 206 or CE 214",
  "Prerequisite: ACC 210 with C- or better and ACC 200 or ACC 220 with a C- or better",
  "Prerequisite: A grade of C- or better in BIO 181 and sophomore standing.",
  "Prerequisite: CH 104 with a minimum of C-. Co-requisite: CH 203",
  // Credit exclusion only / mislabeled
  "Restriction: Credit is not allowed for both ENG 221 and ENG 220.",
  "R: EAC 540 and EAC 542 and EAC 543",
  // Dangling / bare number with no subject
  "Prerequisite: EC(ARE) 301 or 401",
  "P:",
  "Prerequisite: MAE 302,",
  // Sentence after a period without a label
  "Corequisite: MA 241. Junior standing",
  // Self reference
  "Prerequisite: XXX 999",
];

function check(text: string, exp: Expect) {
  const r = ruleParse(text, ctx());
  assert.ok(r, `expected a parse for: ${text}`);
  Requisites.parse(r); // schema-valid
  assert.equal(r.parsedBy, "rule");
  assert.equal(r.text, text);
  assert.deepEqual(r.excludes, []);
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.prerequisite, exp.P ?? null, `prerequisite of: ${text}`);
  assert.deepEqual(r.corequisite, exp.C ?? null, `corequisite of: ${text}`);
  assert.deepEqual(r.restriction, exp.R ?? null, `restriction of: ${text}`);
}

describe("ruleParse: parses", () => {
  for (const [text, exp] of PARSES) test(text, () => check(text, exp));
});

describe("ruleParse: defers", () => {
  for (const text of DEFERS) test(text, () => assert.equal(ruleParse(text, ctx()), null));
});

describe("isRequisiteParagraph", () => {
  const yes = [
    "Prerequisite: CSC 316",
    "P: MA 241",
    "Junior standing or above",
    "C- or better in CE 282.",
    "Credit is not allowed for both PHI 547 and PHI 447. Graduate Standing Required.",
    "Students should have completed a course on stochastic models.",
  ];
  const no = [
    "Typically offered in Fall and Spring",
    "This course is offered alternate even years",
    "GEP Humanities",
    "Credit is not allowed for both EC 201 and EC 205 or ARE 201.",
    "X: Credit not allowed for both HI 254 and HI 252.",
    "This course cannot be used to satisfy degree requirements for the accounting degree.",
  ];
  for (const t of yes) test(`yes: ${t}`, () => assert.equal(isRequisiteParagraph(t), true));
  for (const t of no) test(`no: ${t}`, () => assert.equal(isRequisiteParagraph(t), false));
});
