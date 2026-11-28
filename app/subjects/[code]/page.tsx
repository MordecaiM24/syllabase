import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCourses, getMeta, getSections } from "@/lib/data";
import { formatCredits } from "@/lib/format";

export const revalidate = false;

type Props = { params: Promise<{ code: string }> };

export function generateStaticParams() {
  return getMeta().subjects.map((s) => ({ code: s.code }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const code = (await params).code.toUpperCase();
  const s = getMeta().subjects.find((x) => x.code === code);
  return { title: s ? `${s.name} (${s.code})` : "Subject not found" };
}

export default async function SubjectPage({ params }: Props) {
  const code = (await params).code.toUpperCase();
  const subject = getMeta().subjects.find((s) => s.code === code);
  if (!subject) notFound();
  const courses = getCourses().filter((c) => c.subject === code);
  const groups = new Map<string, typeof courses>();
  for (const c of courses) {
    const k = `${c.number[0]}00`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(c);
  }
  return (
    <div className="space-y-8">
      <header>
        <Link href="/subjects" className="text-sm text-muted hover:text-fg">
          Subjects
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          {subject.name} <span className="font-mono text-muted">{subject.code}</span>
        </h1>
      </header>
      {[...groups].map(([level, cs]) => (
        <section key={level}>
          <h2 className="mb-2 text-sm font-medium text-faint">{level}-level</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {cs.map((c) => {
              const scheduled = getSections(c.id).length > 0;
              return (
                <li key={c.id}>
                  <Link href={`/${c.id}`} className="flex items-baseline gap-4 px-4 py-2.5 hover:bg-surface-2">
                    <span className="w-24 shrink-0 font-mono text-sm">{c.code}</span>
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    {scheduled && <span className="size-1.5 shrink-0 self-center rounded-full bg-ok" title="Has upcoming sections" />}
                    <span className="hidden shrink-0 text-xs text-faint sm:inline">{formatCredits(c.credits)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
