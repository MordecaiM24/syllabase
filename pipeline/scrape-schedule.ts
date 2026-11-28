/**
 * Scrape NCSU's public class search (sections, times, instructors) for recent terms.
 *
 * Output: data/raw/schedule.json
 *   { scrapedAt, terms: [{ strm, name }], sections: Section[], courseText: { [id]: { title, requisites } } }
 *
 * Usage: node pipeline/scrape-schedule.ts [--terms 2268,2271] [--fresh]
 *   default terms = the 4 most recent fall/spring terms offered by the form (incl. upcoming).
 *   --fresh bypasses the HTTP cache for the newest term (seat counts change).
 */
import * as cheerio from "cheerio";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { Section } from "../lib/schema.ts";
import { fetchText, pool } from "./lib/http.ts";
import { clean, courseId } from "./lib/text.ts";
import { isRequisiteParagraph } from "./requisites/rule-parser.ts";

const BASE = "https://webappprd.acs.ncsu.edu/php/coursecat";
const OUT = path.resolve(import.meta.dirname, "../data/raw/schedule.json");
const FORM = { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", "x-requested-with": "XMLHttpRequest" };

const DAY: Record<string, string> = {
  Sunday: "Su",
  Monday: "M",
  Tuesday: "T",
  Wednesday: "W",
  Thursday: "Th",
  Friday: "F",
  Saturday: "S",
};

type Term = { strm: string; name: string };
export type CourseText = { title: string; description: string; units: string; requisites: string | null; alsoListed: string[] };

async function terms(): Promise<{ all: Term[]; current: string }> {
  const $ = cheerio.load(await fetchText(`${BASE}/index.php`, { cache: false }));
  const all = $("select#strm option")
    .map((_, o) => ({ strm: $(o).attr("value") ?? "", name: clean($(o).text()) }))
    .get()
    .filter((t) => /^\d{4}$/.test(t.strm));
  const current = $("#current_strm").attr("value") ?? all[0]?.strm;
  return { all, current };
}

async function subjects(strm: string): Promise<string[]> {
  const res = JSON.parse(await fetchText(`${BASE}/subjects.php`, { method: "POST", body: `strm=${strm}`, headers: FORM }));
  const $ = cheerio.load(res.subj_html);
  return $("a[data-value]")
    .map((_, a) => $(a).attr("data-value")!)
    .get();
}

function to24(t: string): string {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t.trim());
  if (!m) return t.trim();
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "PM") h += 12;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

function parseSearch(html: string, strm: string) {
  const $ = cheerio.load(html);
  const sections: Section[] = [];
  const courseText: Record<string, CourseText> = {};

  $("section.course").each((_, sec) => {
    const $s = $(sec);
    const id = courseId(($s.attr("id") ?? "").replace("-", ""));
    if (!/^[A-Z]+\d{3}/.test(id)) return;
    const title = clean($s.find("h1 small").first().text());
    // "Also listed as" comes as an unclosed <p> that swallows the section table; keep just its codes.
    const all = $s.children("p").map((_, p) => clean($(p).clone().children("table").remove().end().text())).get();
    const listed = all.find((p) => /^Also listed as:/i.test(p)) ?? "";
    const alsoListed = [...listed.matchAll(/\b([A-Z]{1,5}) (\d{3}[A-Z]?)\b/g)].map((m) => m[1] + m[2]).filter((c) => c !== id);
    const paras = all.filter((p) => p && !/^Also listed as:/i.test(p));
    // Layout is [description, requisites?]. A lone paragraph is the description unless it's labeled.
    const labeled = /^(pre-?\s?req|co-?\s?req|restrict|requisite|requirement|[PRC]:)/i;
    const req = paras.slice(1).find(isRequisiteParagraph) ?? paras.find((p) => labeled.test(p)) ?? null;
    const units = clean($s.find("h1 .units").first().text()).replace(/^Units:\s*/i, "");
    const description = paras.find((p) => p !== req) ?? "";
    courseText[id] = { title, description, units, requisites: req, alsoListed };

    $s.find("table.section-table > tbody > tr, table.section-table > tr").each((_, tr) => {
      const td = $(tr).children("td");
      if (td.length < 8) return;
      const cell = (i: number) => td.eq(i);
      const avail = clean(cell(3).text());
      const seat = /(\d+)\s*\/\s*(\d+)/.exec(avail);
      const days = cell(4)
        .find("li.meet abbr")
        .map((_, a) => DAY[($(a).attr("title") ?? "").split(" - ")[0]] ?? "")
        .get()
        .join("");
      const timeText = clean(cell(4).clone().children("ul, span").remove().end().text());
      const tm = /(\d{1,2}:\d{2}\s*[AP]M)\s*-\s*(\d{1,2}:\d{2}\s*[AP]M)/i.exec(timeText);
      const location = clean(cell(5).text()) || null;
      const instructors = cell(6)
        .find("a.instructor-link")
        .map((_, a) => {
          const href = $(a).attr("href") ?? "";
          const unity = /\/users\/([a-z0-9_]+)/i.exec(href)?.[1]?.toLowerCase() ?? null;
          const [last, first] = clean($(a).text()).split(",");
          return { name: clean(`${first ?? ""} ${last ?? ""}`), unityId: unity };
        })
        .get();

      sections.push(
        Section.parse({
          course: id,
          term: strm,
          section: clean(cell(0).text()),
          component: clean(cell(1).text()),
          classNumber: clean(cell(2).text()) || null,
          status: /^[A-Za-z]+/.exec(avail)?.[0] ?? "Unknown",
          seats: seat ? { open: Number(seat[1]), capacity: Number(seat[2]) } : null,
          meetings: [
            {
              days,
              start: tm ? to24(tm[1]) : null,
              end: tm ? to24(tm[2]) : null,
              location,
            },
          ],
          instructors,
          dates: clean(cell(7).text()) || null,
          topic: clean(cell(8).text()) || null,
          online: /distance education|online/i.test(location ?? ""),
        }),
      );
    });
  });
  return { sections, courseText };
}

async function main() {
  const { values } = parseArgs({ options: { terms: { type: "string" }, fresh: { type: "boolean" } } });
  const { all, current } = await terms();
  const wanted: Term[] = values.terms
    ? values.terms.split(",").map((s) => all.find((t) => t.strm === s) ?? { strm: s, name: s })
    : all.filter((t) => /fall|spring/i.test(t.name)).slice(0, 4);
  // Oldest first so newer terms overwrite course text.
  wanted.sort((a, b) => a.strm.localeCompare(b.strm));
  const newest = wanted.map((t) => t.strm).sort().at(-1);
  console.log(`terms: ${wanted.map((t) => `${t.strm} (${t.name})`).join(", ")}`);

  const sections: Section[] = [];
  const courseText: Record<string, CourseText> = {};
  for (const t of wanted) {
    const subs = await subjects(t.strm);
    const results = await pool(subs, 3, async (subject) => {
      const body = new URLSearchParams({
        term: t.strm,
        subject,
        "course-inequality": "=",
        "course-number": "",
        session: "",
        current_strm: current,
      }).toString();
      const raw = await fetchText(`${BASE}/search.php`, {
        method: "POST",
        body,
        headers: FORM,
        cache: !(values.fresh && t.strm === newest),
      });
      const json = JSON.parse(raw);
      if (json.error || !json.html) return { sections: [], courseText: {} };
      return parseSearch(json.html, t.strm);
    });
    let n = 0;
    for (const r of results) {
      sections.push(...r.sections);
      n += r.sections.length;
      // Newer terms win for course text.
      Object.assign(courseText, r.courseText);
    }
    console.log(`  ${t.strm}: ${subs.length} subjects, ${n} sections`);
  }

  await writeFile(OUT, JSON.stringify({ scrapedAt: new Date().toISOString(), terms: wanted, sections, courseText }));
  console.log(`wrote ${sections.length} sections, ${Object.keys(courseText).length} courses → ${path.relative(process.cwd(), OUT)}`);
}

await main();
