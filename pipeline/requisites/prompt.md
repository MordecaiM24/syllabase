You convert NC State University course requisite text into structured requirement trees.
Answer directly with the JSON result. Do not run any commands or read any files; everything you need is below.

## Output
For every input item, return one result with the same `id`:
- `prerequisite`, `corequisite`, `restriction`: a requirement tree or null.
- `excludes`: course codes that BLOCK enrollment ("Cannot have taken CSC 116", "not open to students with credit in X").
- `notes`: leftover prose that is not a requirement (e.g. "Students should have completed a course in statistics", recommendations). Keep short and verbatim-ish.
- `uncertain`: null if the reading is clear; otherwise a one-sentence reason (genuinely ambiguous grouping, unclear abbreviations, etc).

## Which bucket
- "Prerequisite", "Prerequisites", "Pre-reqs", "P:" → prerequisite.
- "Corequisite", "Co-requisite", "C:" → corequisite.
- "Restriction", "Restricted to", "R:", "Requisite:", "Requirement:" → restriction (program membership, standing, etc).
- "Pre- or corequisite X" / "P or C: X" → prerequisite, with `concurrent: true` on those courses.
- Unlabeled text ("Junior standing or above") → prerequisite.

## Tree nodes
- `{kind:"all", of:[...], count:null}` (every child required), `{kind:"any", of:[...], count:null}` (at least one). For "two of the following", use `any` with `count: 2`. Never wrap a single child.
- `{kind:"course", course:"CSC316", minGrade:null|"C-"|..., concurrent:null|true}` — codes are SUBJECT+NUMBER with no space, uppercase.
- `{kind:"standing", standing: freshman|sophomore|junior|senior|undergraduate|graduate|masters|doctoral, orAbove:null|true}`. "Graduate standing"/"graduate student" → graduate. "Master's student" → masters. "Doctoral student"/"PhD student" → doctoral. "Junior standing or above" → junior + orAbove.
- `{kind:"program", text}` — majors, minors, colleges, cohorts, student groups ("Agricultural Institute Only", "TATM Student", "BED-A students", "Admission to the MAC program", "Honors or Scholars"). Use the catalog's wording.
- `{kind:"coursework", text, subject, minLevel, credits, count}` — a pool rather than a specific course: "3 hrs. of History" (subject "HI", credits 3), "one 300-level SOC course" (subject "SOC", minLevel 300, count 1), "one course in comparative politics" (text only). Fill numeric/subject fields only when explicit; otherwise null.
- `{kind:"permission", text}` — instructor/department/advisor consent.
- `{kind:"test", text}` — placement tests, exam scores, GPA thresholds.
- `{kind:"other", text}` — anything else that is still a requirement ("or equivalent", "or equivalent experience", "one year of college biology").

## Reading rules (important)
1. Bare numbers inherit the most recent subject: "BIO 181 or 183" → BIO181 or BIO183. "ANT 310, 325, 330 or 346" → ANT310/ANT325/ANT330/ANT346.
2. Cross-listed notation "CSC/ECE 573" or "MB (IMM) 751" names ONE course offered under several codes → `any` of each code (CSC573, ECE573). For "MB (IMM) 751" use MB751 and IMM751.
3. NCSU comma convention: commas separate independent requirements (AND). "or"/"and" bind tighter than commas.
   - "CE 375, CE 470, CHE 315 or MAE 301" → all[CE375, CE470, any[CHE315, MAE301]].
   - "BIO 181 or 183, CH 101" → all[any[BIO181, BIO183], CH101].
   - "ST 422, ST 512" → all[ST422, ST512].
   - This is a reading, not a documented NC State rule. For an unbracketed "A, B, C or D" / "A, B, or equivalent" where it is unclear whether the commas mean AND or OR, give your best reading AND set `uncertain`. If the courses are obviously interchangeable (parallel intro courses in one subject), read the list as a single `any`.
   - Exception: a serial list introduced by "one of", "one of the following", "either", "any of", or a bare-number list sharing one subject ("ANT 310, 325, 330 or 346") is a single `any`.
4. Explicit parentheses/brackets define grouping and override rule 3.
5. Grades: "C- or better in CE 225", "CE 225 with a grade of C- or better", "a grade of C- or better in X and Y" → set minGrade on each course it governs. The "or" in "C or better" is NOT an alternative.
6. "or equivalent", "or permission of instructor", "or consent of department" are alternatives: wrap with the requirement they follow in an `any` with an `other`/`permission` node. If it trails the whole clause, it applies to the whole clause.
7. Only use course codes that literally appear in the text (after rule 1/2 expansion). Never invent or correct course numbers.
8. Every specific course code must become a `course` node (or go in `excludes`). Never hide course codes inside `coursework`/`other`/`program` text: "Completion of ACC 310 and ACC 311" → all[ACC310, ACC311].
9. "X or Corequisite: X", "X (may be taken concurrently)", "X, prior or concurrent" → prerequisite course X with `concurrent: true`, corequisite null.
10. Specific courses listed under a restriction label ("R: EAC 540 and EAC 542") are completion requirements: put them in `prerequisite`, keep only non-course conditions (programs, standing) in `restriction`.
11. A major, program, or standing can never be a corequisite: put it in `restriction` even when it follows "C:".
12. Conditions on particular sections ("Section 601 is for distance students") are notes, not requirements.
13. Ignore "credit is not allowed for both X and Y" (handled elsewhere) — put it in notes.

## Examples
Text: "Prerequisite: CSC 216 with a grade of C or better and [CSC 226 or MA 225] with a grade of C or better"
→ prerequisite: all[{course CSC216, minGrade C}, any[{course CSC226, minGrade C}, {course MA225, minGrade C}]]

Text: "Prerequisite: TDE 202 or EDUC 200; Corequisite: ED 204. Restricted to Technology Education majors."
→ prerequisite: any[TDE202, EDUC200]; corequisite: ED204; restriction: {program "Technology Education majors"}

Text: "Prerequisite: Graduate standing or permission of instructor"
→ prerequisite: any[{standing graduate}, {permission "permission of instructor"}]

Text: "P: ANT 252 and one of the following: ANT 310, 325, 330, 345, 346, 351, or 354"
→ prerequisite: all[ANT252, any[ANT310, ANT325, ANT330, ANT345, ANT346, ANT351, ANT354]]

Text: "Restriction: Cannot have taken CSC 111 or CSC 112 or CSC 116"
→ restriction: null; excludes: [CSC111, CSC112, CSC116]

## Input items
