import Link from "next/link";
import type { Section } from "@/lib/schema";
import { formatTime } from "@/lib/format";

const FOLD_AFTER = 12;

/** Long terms (big intro courses have ~100 rec/lab rows): show lectures, fold the rest. */
export function SectionsTable({ sections }: { sections: Section[] }) {
  if (sections.length <= FOLD_AFTER) return <Table sections={sections} />;
  const lectures = sections.filter((s) => s.component === "Lec");
  const primary = lectures.length ? lectures : sections.slice(0, FOLD_AFTER);
  const rest = sections.filter((s) => !primary.includes(s));
  const kinds = [...new Set(rest.map((s) => s.component))].join(", ");
  return (
    <div className="space-y-2">
      <Table sections={primary} />
      {rest.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-sm text-muted select-none hover:text-fg">
            <span className="group-open:hidden">Show</span>
            <span className="hidden group-open:inline">Hide</span> {rest.length} more sections ({kinds})
          </summary>
          <div className="mt-2">
            <Table sections={rest} />
          </div>
        </details>
      )}
    </div>
  );
}

function Table({ sections }: { sections: Section[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border text-xs text-faint">
          <tr>
            <th className="px-3 py-2 font-medium">Sec</th>
            <th className="px-3 py-2 font-medium">Type</th>
            <th className="px-3 py-2 font-medium">When</th>
            <th className="px-3 py-2 font-medium">Where</th>
            <th className="px-3 py-2 font-medium">Instructor</th>
            <th className="px-3 py-2 text-right font-medium">Seats</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {sections.map((s) => {
            const m = s.meetings[0];
            return (
              <tr key={`${s.term}-${s.section}-${s.component}`} className="align-top">
                <td className="px-3 py-2 font-mono text-[0.8rem]">{s.section}</td>
                <td className="px-3 py-2 text-muted">{s.component}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {m?.days ? (
                    <>
                      <span className="font-medium">{m.days}</span>{" "}
                      <span className="text-muted">
                        {formatTime(m.start)}–{formatTime(m.end)}
                      </span>
                    </>
                  ) : (
                    <span className="text-faint">{s.online ? "Online" : "TBA"}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-muted">{s.online ? "Online" : (m?.location ?? "")}</td>
                <td className="px-3 py-2">
                  {s.instructors.length ? (
                    s.instructors.map((i, k) => (
                      <span key={k}>
                        {k > 0 && ", "}
                        {i.unityId ? (
                          <Link href={`/instructors/${i.unityId}`} className="hover:text-accent">
                            {i.name}
                          </Link>
                        ) : (
                          i.name
                        )}
                      </span>
                    ))
                  ) : (
                    <span className="text-faint">Staff</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                  {s.seats ? (
                    <span className={s.seats.open > 0 ? "text-ok" : "text-faint"}>
                      {s.seats.open}/{s.seats.capacity}
                    </span>
                  ) : null}
                  {s.status !== "Open" && <span className="ml-1.5 text-xs text-faint">{s.status}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
