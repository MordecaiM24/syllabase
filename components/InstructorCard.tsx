import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { Instructor } from "@/lib/schema";

export function InstructorCard({ instructor: i }: { instructor: Instructor }) {
  const r = i.rmp;
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <Link href={`/instructors/${encodeURIComponent(i.id)}`} className="font-medium hover:text-accent">
          {i.name}
        </Link>
        {r && (
          <a
            href={`https://www.ratemyprofessors.com/professor/${r.legacyId}`}
            target="_blank"
            rel="noreferrer"
            title="RateMyProfessors"
            className="text-faint hover:text-fg"
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
      {r && r.numRatings > 0 ? <RmpStats rmp={r} /> : <p className="mt-2 text-sm text-faint">No ratings found</p>}
    </div>
  );
}

export function RmpStats({ rmp: r }: { rmp: NonNullable<Instructor["rmp"]> }) {
  return (
    <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
      <Stat label="Rating" value={r.rating?.toFixed(1)} of="5" />
      <Stat label="Difficulty" value={r.difficulty?.toFixed(1)} of="5" />
      <Stat label="Again" value={r.wouldTakeAgain != null ? `${r.wouldTakeAgain}%` : undefined} />
      <p className="col-span-3 text-xs text-faint">
        {r.numRatings} rating{r.numRatings === 1 ? "" : "s"} on RMP
      </p>
    </dl>
  );
}

function Stat({ label, value, of }: { label: string; value?: string; of?: string }) {
  return (
    <div>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="tabular-nums">
        {value ?? "—"}
        {value && of && <span className="text-faint">/{of}</span>}
      </dd>
    </div>
  );
}
