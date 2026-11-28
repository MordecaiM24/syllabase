import type { Metadata } from "next";
import Link from "next/link";
import { getMeta } from "@/lib/data";

export const metadata: Metadata = { title: "Subjects" };

export default function SubjectsPage() {
  const { subjects } = getMeta();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Subjects</h1>
      <ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {subjects.map((s) => (
          <li key={s.code}>
            <Link href={`/subjects/${s.code}`} className="flex items-baseline gap-3 border-b border-border py-2 hover:text-accent">
              <span className="w-12 shrink-0 font-mono text-sm">{s.code}</span>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="text-xs text-faint tabular-nums">{s.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
