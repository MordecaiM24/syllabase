import Link from "next/link";
import type { Req } from "@/lib/schema";
import { displayCode } from "@/lib/format";

const STANDING: Record<string, string> = {
  freshman: "Freshman standing",
  sophomore: "Sophomore standing",
  junior: "Junior standing",
  senior: "Senior standing",
  undergraduate: "Undergraduate student",
  graduate: "Graduate standing",
  masters: "Master's student",
  doctoral: "Doctoral student",
};

const isLeaf = (r: Req) => r.kind !== "all" && r.kind !== "any";

export function CourseChip({ id, title, grade, concurrent }: { id: string; title?: string | null; grade?: string; concurrent?: boolean }) {
  const missing = title === null;
  return (
    <span className="inline-flex items-baseline gap-1">
      <Link
        href={`/${id}`}
        title={missing ? "Not in the current catalog" : (title ?? undefined)}
        className={`rounded border px-1.5 py-0.5 font-mono text-[0.8rem] whitespace-nowrap transition-colors ${
          missing
            ? "border-dashed border-border text-faint hover:text-muted"
            : "border-border bg-surface hover:border-accent hover:text-accent"
        }`}
      >
        {displayCode(id)}
      </Link>
      {grade && <span className="text-xs text-muted">({grade} or better)</span>}
      {concurrent && <span className="text-xs text-muted">(or concurrently)</span>}
    </span>
  );
}

function Leaf({ r, titles }: { r: Req; titles: Record<string, string | null> }) {
  switch (r.kind) {
    case "course":
      return <CourseChip id={r.course} title={titles[r.course]} grade={r.minGrade} concurrent={r.concurrent} />;
    case "standing":
      return (
        <span>
          {STANDING[r.standing]}
          {r.orAbove ? " or above" : ""}
        </span>
      );
    default:
      return <span className="text-muted italic">{"text" in r ? r.text : ""}</span>;
  }
}

export function ReqTree({ req, titles, depth = 0 }: { req: Req; titles: Record<string, string | null>; depth?: number }) {
  if (isLeaf(req)) return <Leaf r={req} titles={titles} />;
  const { kind, of } = req as Extract<Req, { kind: "all" | "any" }>;
  const count = req.kind === "any" ? req.count : undefined;
  const word = kind === "all" ? "and" : "or";

  // Short flat groups read better inline: "CSC 216 and MA 225".
  if (of.every(isLeaf) && of.length <= 4 && !count) {
    return (
      <span className="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-1.5">
        {depth > 0 && <span className="text-faint">(</span>}
        {of.map((r, i) => (
          <span key={i} className="inline-flex items-baseline gap-1.5">
            {i > 0 && <span className="text-xs tracking-wide text-faint uppercase">{word}</span>}
            <Leaf r={r} titles={titles} />
          </span>
        ))}
        {depth > 0 && <span className="text-faint">)</span>}
      </span>
    );
  }

  return (
    <div className={depth > 0 ? "border-l-2 border-border pl-3" : ""}>
      <div className="mb-1.5 text-xs font-medium tracking-wide text-faint uppercase">
        {kind === "all" ? "All of" : count ? `Any ${count} of` : "One of"}
      </div>
      <ul className="space-y-1.5">
        {of.map((r, i) => (
          <li key={i}>
            <ReqTree req={r} titles={titles} depth={depth + 1} />
          </li>
        ))}
      </ul>
    </div>
  );
}
