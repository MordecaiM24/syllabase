import { CourseSearch } from "@/components/CourseSearch";
import { getMeta } from "@/lib/data";
import { formatDate } from "@/lib/format";

export default function Home() {
  const meta = getMeta();
  const counts = meta.counts as { courses: number };
  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance">Find your way through NC State courses.</h1>
        <p className="max-w-prose text-muted">
          {counts.courses.toLocaleString()} courses with prerequisite chains, upcoming sections and instructor ratings.
          Data refreshed {formatDate(meta.builtAt)}.
        </p>
      </section>
      <CourseSearch
        subjects={meta.subjects.map(({ code, name }) => ({ code, name }))}
        terms={meta.terms.map((t) => ({ strm: t.strm, name: t.name.replace(/ Term$/, "") }))}
      />
    </div>
  );
}
