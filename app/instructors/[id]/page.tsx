import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { RmpStats } from "@/components/InstructorCard";
import { GradeBar } from "@/components/GradeDistribution";
import { getCourse, getGrades, getInstructor } from "@/lib/data";
import { displayCode } from "@/lib/format";

export const revalidate = false;
export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const i = getInstructor(decodeURIComponent((await params).id));
  return { title: i?.name ?? "Instructor not found" };
}

export default async function InstructorPage({ params }: Props) {
  const i = getInstructor(decodeURIComponent((await params).id));
  if (!i) notFound();
  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{i.name}</h1>
        {i.rmp?.department && <p className="text-muted">{i.rmp.department}</p>}
      </header>
      {i.rmp && i.rmp.numRatings > 0 && (
        <section className="max-w-sm rounded-lg border border-border bg-surface p-4">
          <RmpStats rmp={i.rmp} />
          <a
            href={`https://www.ratemyprofessors.com/professor/${i.rmp.legacyId}`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1 text-sm text-muted hover:text-fg"
          >
            Read reviews <ExternalLink className="size-3.5" />
          </a>
        </section>
      )}
      <section>
        <h2 className="mb-2 text-lg font-medium">Courses taught recently</h2>
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
          {i.courses.map((id) => {
            const g = getGrades(id)?.instructors.find((x) => x.unityId === i.id);
            return (
              <li key={id}>
                <Link href={`/${id}`} className="flex items-center gap-4 px-4 py-2.5 hover:bg-surface-2">
                  <span className="w-24 shrink-0 font-mono text-sm">{displayCode(id)}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{getCourse(id)?.title ?? ""}</span>
                  {g && (
                    <span className="hidden w-48 shrink-0 items-center gap-2 sm:flex" title={`${g.students} students, last 5 years`}>
                      <GradeBar counts={g.counts} />
                      <span className="w-10 text-right text-xs tabular-nums text-muted">{g.gpa?.toFixed(2)}</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
