import Link from "next/link";
import type { CourseGrades, GradeCounts, GradeSummary } from "@/lib/schema";

const SEGMENTS = [
  { key: "A", label: "A", cls: "bg-grade-a" },
  { key: "B", label: "B", cls: "bg-grade-b" },
  { key: "C", label: "C", cls: "bg-grade-c" },
  { key: "D", label: "D", cls: "bg-grade-d" },
  { key: "F", label: "F", cls: "bg-grade-f" },
  { key: "W", label: "W", cls: "grade-w" },
] as const;

type Key = (typeof SEGMENTS)[number]["key"];

/** Denominator for the bar: letter grades + withdrawals (S/U and admin codes reported separately). */
const barTotal = (c: GradeCounts) => c.A + c.B + c.C + c.D + c.F + c.W;
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

const termName = (strm: string) => {
  const year = 2000 + Number(strm.slice(1, 3));
  const sem = { "1": "Spring", "6": "Summer", "7": "Summer", "8": "Fall" }[strm[3]] ?? "";
  return `${sem} ${year}`;
};

export function GradeBar({ counts, height = "h-3" }: { counts: GradeCounts; height?: string }) {
  const total = barTotal(counts);
  return (
    <div className={`flex ${height} w-full gap-[2px]`} role="img" aria-label={describe(counts)}>
      {SEGMENTS.map((s) => {
        const n = counts[s.key as Key];
        if (!n) return null;
        return (
          <div
            key={s.key}
            className={`group relative ${s.cls} first:rounded-l last:rounded-r`}
            style={{ flexGrow: n, flexBasis: 0 }}
          >
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 rounded bg-fg px-1.5 py-0.5 text-xs whitespace-nowrap text-bg group-hover:block">
              {s.label}: {n.toLocaleString()} ({pct(n, total)}%)
            </span>
          </div>
        );
      })}
    </div>
  );
}

function describe(c: GradeCounts) {
  const t = barTotal(c);
  return SEGMENTS.map((s) => `${s.label} ${pct(c[s.key as Key], t)}%`).join(", ");
}

function Legend({ counts }: { counts: GradeCounts }) {
  const t = barTotal(counts);
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {SEGMENTS.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className={`size-2.5 rounded-sm ${s.cls}`} />
          <span className="text-muted">{s.label}</span>
          <span className="tabular-nums">{pct(counts[s.key as Key], t)}%</span>
        </li>
      ))}
    </ul>
  );
}

function Headline({ s, label }: { s: GradeSummary; label: string }) {
  return (
    <p className="text-sm text-muted">
      {label} · {termName(s.from)}–{termName(s.to)} · {s.students.toLocaleString()} students in {s.sections} sections
      {s.gpa != null && (
        <>
          {" "}
          · average ≈ <span className="text-fg tabular-nums">{s.gpa.toFixed(2)}</span>
        </>
      )}
    </p>
  );
}

export function GradeDistribution({ grades, minStudents }: { grades: CourseGrades; minStudents: number }) {
  const main = grades.recent ?? grades.allTime;
  const su = main.counts.S + main.counts.U;
  const mostlySU = su > barTotal(main.counts);

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-lg border border-border bg-surface p-5">
        <Headline s={main} label={grades.recent ? "Last 5 years" : "All terms"} />
        {mostlySU ? (
          <p>
            Mostly pass/fail: {pct(main.counts.S, su)}% S, {pct(main.counts.U, su)}% U.
          </p>
        ) : (
          <>
            <GradeBar counts={main.counts} height="h-4" />
            <Legend counts={main.counts} />
          </>
        )}
        {grades.recent && grades.allTime.students > grades.recent.students && (
          <p className="text-xs text-faint">
            All terms since {termName(grades.allTime.from)}: {grades.allTime.students.toLocaleString()} students
            {grades.allTime.gpa != null ? `, average ≈ ${grades.allTime.gpa.toFixed(2)}` : ""}.
          </p>
        )}
      </div>

      {grades.instructors.length > 0 && !mostlySU && (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-faint">
              <tr>
                <th className="px-3 py-2 font-medium">Instructor</th>
                <th className="px-3 py-2 text-right font-medium">Students</th>
                <th className="px-3 py-2 text-right font-medium">Avg ≈</th>
                <th className="w-1/3 min-w-32 px-3 py-2 font-medium">Distribution</th>
                <th className="px-3 py-2 text-right font-medium">A</th>
                <th className="px-3 py-2 text-right font-medium">D/F</th>
                <th className="px-3 py-2 text-right font-medium">W</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {grades.instructors.map((i) => {
                const t = barTotal(i.counts);
                return (
                  <tr key={i.name}>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {i.unityId ? (
                        <Link href={`/instructors/${i.unityId}`} className="hover:text-accent">
                          {i.name}
                        </Link>
                      ) : (
                        i.name
                      )}
                      <span className="ml-1.5 text-xs text-faint">
                        {i.sections} sec · last {termName(i.to)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{i.students}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{i.gpa?.toFixed(2) ?? "—"}</td>
                    <td className="px-3 py-2">
                      <GradeBar counts={i.counts} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(i.counts.A, t)}%</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(i.counts.D + i.counts.F, t)}%</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(i.counts.W, t)}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-faint">
        From Gradient. Letter grades only (no +/−), so averages are approximate. Summer II isn’t included. Instructors
        with under {minStudents} students aren’t listed
        {grades.hiddenInstructors ? ` (${grades.hiddenInstructors} here)` : ""}, but their students count toward the totals.
      </p>
    </div>
  );
}
