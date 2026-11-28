import Link from "next/link";
import type { Section } from "@/lib/schema";
import { formatTime } from "@/lib/format";

export function SectionsTable({ sections }: { sections: Section[] }) {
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
