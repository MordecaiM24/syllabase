# syllabase

course explorer for ncsu. prerequisite trees, what a course leads to, upcoming sections, instructor ratings.

one next.js app, deployed on vercel. there's no backend or database to keep alive: the pipeline builds static json in `data/`, and the app's server components and api routes read it directly.

## layout

```
app/            next.js routes (pages + /api/*)
components/     ui
lib/schema.ts   zod schemas shared by the app and the pipeline — the source of truth for data shape
lib/data.ts     server-side loader + derived graph (unlocks, prerequisite closure, search)
pipeline/       scrapers, requisite parsing, build
data/           built data the app reads (committed)
data/raw/       pipeline inputs/intermediates
```

## data shape

each course (`lib/schema.ts → Course`) has its requisites as a boolean tree rather than a flat list:

```ts
{ kind: "all", of: [
  { kind: "course", course: "CSC216", minGrade: "C" },
  { kind: "any", of: [{ kind: "course", course: "CSC226", minGrade: "C" }, { kind: "course", course: "MA225", minGrade: "C" }] },
]}
```

node kinds: `all`, `any` (optional `count` for "two of the following"), `course` (with optional `minGrade`, `concurrent`), `standing`, `program`, `coursework`, `permission`, `test`, `other`. prerequisites, corequisites, and restrictions are separate trees. `excludes` holds courses that block enrollment, and the original catalog text is always kept in `requisites.text`. `parsedBy` records `rule` or `llm`, and `flagged` is set when the parse is shaky.

reverse edges ("leads to") and the prerequisite closure are computed at runtime in `lib/data.ts`, not stored.

## pipeline

```sh
npm run scrape:catalog    # catalog.ncsu.edu → data/raw/catalog.json
npm run scrape:schedule   # class search, 4 most recent fall/spring terms → data/raw/schedule.json  (--fresh for current seats)
npm run scrape:rmp        # ratemyprofessors summary stats → data/raw/rmp.json
npm run scrape:gradient   # gradient.ncsu.edu grade distributions → data/raw/gradient.json (needs a session; see below)
npm run parse             # strict rule parser → data/raw/requisites.rule.json (parsed + deferred)
npm run parse:llm -- all  # codex: luna + terra pass, terra@high adjudicates disagreements → data/raw/requisites.llm.json
npm run build:data        # merge → data/{courses,sections,instructors,meta}.json
```

http responses are cached in `.cache/http`, so reruns are free. llm results are cached per course in `data/raw/llm/` and only rerun when a course's text changes.

### requisite parsing

1. **rules** (`pipeline/requisites/rule-parser.ts`): a strict tokenizer + grammar for the easy cases (course lists, explicit grouping, standing, simple grade clauses). anything it can't tokenize, or anything ambiguous, gets deferred. it's tuned for precision: a deferral is fine, a wrong parse isn't. tests: `node --test pipeline/requisites/rule-parser.test.ts`.
2. **llm** (`pipeline/llm-requisites.ts`): deferred items go to `codex exec` with a strict json schema (`pipeline/requisites/llm-schema.ts`) and the rules in `prompt.md`. gpt-6-luna and gpt-6.1-terra each parse every item independently. if they agree and pass validation, the result is kept. otherwise terra re-reads it at high effort with both candidates in front of it.
3. **manual overrides** (`data/raw/requisites.manual.json`): hand corrections win over both of the above. each one is keyed by course id and only applies while the catalog text still matches, so it gets flagged as stale if the text changes. right now this covers the "two of the following" cases.
4. **validation** (`pipeline/requisites/validate.ts`): every course code in the output has to appear in the source text, and every course number in the text has to show up in the output (or in notes). failures get `flagged`.

### gradient (grade distributions)

gradient.ncsu.edu sits behind ncsu sso. the scraper reuses a logged-in browser session:

1. open gradient.ncsu.edu in chrome and click around once
2. `chrome://net-export` → capture with "include raw bytes" → save as `chrome-net-export-log.json` in the repo root (it's gitignored, since it contains session cookies)
3. `npm run scrape:gradient && npm run build:data`

gradient rate-limits to ~60 req/min, so a full run is ~2h and sessions last about an hour. if one expires partway, the scraper saves what it has and exits 2. re-capture and rerun; cached courses are instant. delete the capture and log out of gradient when you're done.

`pipeline/grades.ts` aggregates per course (last 5 years + all time) and per instructor. groups under 10 students are dropped, and per-section rows never reach `data/`.

## dev

```sh
npm install
npm run dev
```

refreshing the data is the pipeline above followed by a commit. vercel rebuilds on push.

## known limitations

- descriptions sometimes contain requirement-ish text ("must not have received credit for CSC 116"). only the dedicated requisite paragraph gets parsed.
- instructor → rmp matching goes by name (first + last, with fallbacks), so a few people won't match or will match the wrong person.
- seat counts are only as fresh as the last schedule scrape.
- gradient only reports letter grades without +/-, so averages are approximate.
