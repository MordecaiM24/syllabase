import type { Metadata } from "next";
import { getMeta } from "@/lib/data";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  const meta = getMeta();
  const c = meta.counts as {
    courses: number;
    sections: number;
    instructors: number;
    rmpMatched: number;
    requisites: { rule: number; llm: number; manual: number; none: number; noText: number; flagged: number };
  };
  const withText = c.requisites.rule + c.requisites.llm + (c.requisites.manual ?? 0) + c.requisites.none;
  const pct = (n: number) => `${Math.round((n / Math.max(withText, 1)) * 100)}%`;
  return (
    <div className="max-w-prose space-y-6 leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">About</h1>
      <p>
        Syllabase is an unofficial explorer for NC State courses. It turns the catalog’s free-text requirements into
        structured prerequisite trees, so you can see what a course needs, what it leads to, and when it’s offered.
      </p>

      <h2 className="pt-2 text-lg font-medium">Where the data comes from</h2>
      <ul className="list-disc space-y-1 pl-5 text-muted">
        <li>
          Course descriptions: <a className="underline" href="https://catalog.ncsu.edu/course-descriptions/">catalog.ncsu.edu</a>{" "}
          (scraped {formatDate(meta.sources.catalog)})
        </li>
        <li>
          Sections and instructors: NC State’s public class search, {meta.terms.map((t) => t.name).join(" and ")} (scraped{" "}
          {formatDate(meta.sources.schedule)})
        </li>
        {meta.sources.gradient && (
          <li>
            Grade distributions: Gradient, aggregated by course and instructor; groups under 10 students hidden (
            {formatDate(meta.sources.gradient)})
          </li>
        )}
        <li>Instructor ratings: RateMyProfessors summary stats{meta.sources.rmp ? ` (${formatDate(meta.sources.rmp)})` : ""}</li>
      </ul>

      <h2 className="pt-2 text-lg font-medium">How requirements are parsed</h2>
      <p className="text-muted">
        Simple requirements (“CSC 216 and MA 225”) go through a strict rule-based parser. Everything else (grades,
        “one of the following”, comma-separated lists, majors, standing) is read by two different language models
        independently. When they agree the result is kept; when they disagree, a stronger pass decides. Results are
        checked so no course code is invented or dropped. Anything still uncertain is flagged on the course page, and
        the original catalog text is always shown.
      </p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-border bg-surface p-4 text-sm sm:grid-cols-3">
        <Stat k="Courses" v={c.courses.toLocaleString()} />
        <Stat k="Upcoming sections" v={c.sections.toLocaleString()} />
        <Stat k="Instructors" v={`${c.instructors.toLocaleString()} (${c.rmpMatched.toLocaleString()} on RMP)`} />
        <Stat k="Rule-parsed" v={`${c.requisites.rule.toLocaleString()} (${pct(c.requisites.rule)})`} />
        <Stat k="LLM-parsed" v={`${c.requisites.llm.toLocaleString()} (${pct(c.requisites.llm)})`} />
        <Stat k="Flagged" v={c.requisites.flagged.toLocaleString()} />
      </dl>
      <p className="text-sm text-faint">
        Data built {formatDate(meta.builtAt)}. A JSON API is available at <code>/api/courses</code>,{" "}
        <code>/api/courses/CSC316</code>, <code>/api/courses/CSC316/tree</code> and <code>/api/search?q=</code>.
      </p>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-faint">{k}</dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  );
}
