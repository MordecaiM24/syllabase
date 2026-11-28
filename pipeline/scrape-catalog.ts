/**
 * Scrape catalog.ncsu.edu course descriptions.
 *
 * Deliberately dumb: captures structure as-is (title, credits text, description,
 * and every trailing "extra" paragraph with the course codes it links to).
 * Classification/parsing happens in later steps.
 *
 * Output: data/raw/catalog.json
 */
import * as cheerio from "cheerio";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fetchText, pool } from "./lib/http.ts";
import { clean, courseId } from "./lib/text.ts";

const BASE = "https://catalog.ncsu.edu";
const OUT = path.resolve(import.meta.dirname, "../data/raw/catalog.json");

export type RawSubject = { code: string; name: string; url: string };
export type RawCourse = {
  /** First code in the block header, e.g. "AFS448". */
  id: string;
  /** All codes in the header, in order ("AFS 448/ENG 548/..." -> 4 ids). */
  codes: string[];
  /** Subject page this block was found on. */
  subject: string;
  title: string;
  creditsText: string;
  description: string;
  /** Trailing paragraphs: requisites, GEP, offering pattern, etc. */
  extras: { text: string; links: string[] }[];
  /** Course codes hyperlinked in the description. */
  descriptionLinks: string[];
  url: string;
};

async function subjects(): Promise<RawSubject[]> {
  const $ = cheerio.load(await fetchText(`${BASE}/course-descriptions/`));
  const out: RawSubject[] = [];
  $("div.az_sitemap ul li a").each((_, a) => {
    const href = $(a).attr("href") ?? "";
    const text = clean($(a).text());
    const m = /^(.*)\(([A-Z]+)\)$/.exec(text);
    if (!href.startsWith("/course-descriptions/") || !m) return;
    out.push({ code: m[2], name: clean(m[1]), url: BASE + href });
  });
  return out;
}

function links($: cheerio.CheerioAPI, el: Parameters<cheerio.CheerioAPI>[0]): string[] {
  return $(el)
    .find("a.code, a.bubblelink")
    .map((_, a) => courseId($(a).attr("title") ?? $(a).text()))
    .get()
    .filter((c) => /^[A-Z]+\d/.test(c));
}

async function scrapeSubject(s: RawSubject): Promise<RawCourse[]> {
  const $ = cheerio.load(await fetchText(s.url));
  const out: RawCourse[] = [];
  $("div.courseblock").each((_, block) => {
    const $b = $(block);
    const code = clean($b.find(".detail-coursecode").first().text());
    if (!code) return;
    const paras = $b.find("p.courseblockextra");
    const descP = paras.filter((_, p) => !$(p).hasClass("noindent")).first();
    const extras = paras
      .filter((_, p) => $(p).hasClass("noindent"))
      .map((_, p) => ({ text: clean($(p).text()), links: links($, p) }))
      .get()
      .filter((e) => e.text);
    const codes = code.split("/").map(courseId).filter(Boolean);
    const id = codes[0];
    out.push({
      id,
      codes,
      subject: s.code,
      title: clean($b.find(".detail-title").first().text()),
      creditsText: clean($b.find(".detail-hours_html").first().text()),
      description: clean(descP.text()),
      extras,
      descriptionLinks: links($, descP.get(0)!),
      url: s.url,
    });
  });
  return out;
}

async function main() {
  const subs = await subjects();
  console.log(`${subs.length} subjects`);
  const results = await pool(subs, 4, async (s) => {
    const cs = await scrapeSubject(s);
    if (!cs.length) console.warn(`  ! ${s.code}: 0 courses`);
    return cs;
  });
  const courses = results.flat();
  const dupes = courses.length - new Set(courses.map((c) => c.id)).size;
  console.log(`${courses.length} courses (${dupes} duplicate ids)`);
  await writeFile(
    OUT,
    JSON.stringify({ scrapedAt: new Date().toISOString(), source: BASE, subjects: subs, courses }, null, 1),
  );
  console.log(`wrote ${path.relative(process.cwd(), OUT)}`);
}

await main();
