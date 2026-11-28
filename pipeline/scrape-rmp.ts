/**
 * Pull NCSU instructor summaries from RateMyProfessors' public GraphQL API.
 * Summary stats only (no review text). Matching to schedule instructors happens in build.ts.
 *
 * Output: data/raw/rmp.json
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";

const OUT = path.resolve(import.meta.dirname, "../data/raw/rmp.json");
const NCSU = "U2Nob29sLTY4NQ=="; // base64("School-685")
const PAGE = 1000;

const QUERY = `query TeacherSearchResultsPageQuery($query: TeacherSearchQuery!, $count: Int!, $cursor: String) {
  search: newSearch {
    teachers(query: $query, first: $count, after: $cursor) {
      edges { node {
        legacyId firstName lastName department
        avgRating avgDifficulty numRatings wouldTakeAgainPercent
      } }
      pageInfo { hasNextPage endCursor }
      resultCount
    }
  }
}`;

export type RmpTeacher = {
  legacyId: number;
  firstName: string;
  lastName: string;
  department: string | null;
  avgRating: number;
  avgDifficulty: number;
  numRatings: number;
  wouldTakeAgainPercent: number;
};

async function page(cursor: string | null) {
  const res = await fetch("https://www.ratemyprofessors.com/graphql", {
    method: "POST",
    headers: { authorization: "Basic dGVzdDp0ZXN0", "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { query: { text: "", schoolID: NCSU, fallback: false }, count: PAGE, cursor } }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`RMP ${res.status}`);
  const json = await res.json();
  const t = json?.data?.search?.teachers;
  if (!t) throw new Error(`RMP bad response: ${JSON.stringify(json).slice(0, 300)}`);
  return t;
}

const teachers: RmpTeacher[] = [];
let cursor: string | null = null;
for (;;) {
  const t = await page(cursor);
  teachers.push(...t.edges.map((e: { node: RmpTeacher }) => e.node));
  process.stdout.write(`\r${teachers.length}/${t.resultCount}`);
  if (!t.pageInfo.hasNextPage) break;
  cursor = t.pageInfo.endCursor;
  await new Promise((r) => setTimeout(r, 500));
}
process.stdout.write("\n");
await writeFile(OUT, JSON.stringify({ scrapedAt: new Date().toISOString(), teachers }));
console.log(`wrote ${teachers.length} teachers → ${path.relative(process.cwd(), OUT)}`);
