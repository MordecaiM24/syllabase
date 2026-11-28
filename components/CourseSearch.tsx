"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import type { CourseSummary } from "@/lib/data";
import { formatCredits } from "@/lib/format";

type Props = { subjects: { code: string; name: string }[]; terms: { strm: string; name: string }[] };

const PAGE = 40;

function score(c: CourseSummary, q: string, compact: string, words: string[]): number {
  const id = c.id.toLowerCase();
  const title = c.title.toLowerCase();
  if (id === compact) return 100;
  if (id.startsWith(compact)) return 80;
  if (title.startsWith(q)) return 60;
  if (title.includes(q)) return 40;
  if (words.every((w) => title.includes(w) || id.includes(w))) return 20;
  return 0;
}

export function CourseSearch({ subjects, terms }: Props) {
  const [all, setAll] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [q, setQ] = useState("");
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState("");
  const [term, setTerm] = useState("");
  const [gepOnly, setGepOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const query = useDeferredValue(q);

  useEffect(() => {
    fetch("/api/courses")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setAll)
      .catch(() => setError(true));
  }, []);

  useEffect(() => setLimit(PAGE), [query, subject, level, term, gepOnly]);

  const results = useMemo(() => {
    if (!all) return [];
    const needle = query.trim().toLowerCase();
    const compact = needle.replace(/\s+/g, "");
    const words = needle.split(/\s+/).filter(Boolean);
    const filtered = all.filter(
      (c) =>
        (!subject || c.subject === subject) &&
        (!level || c.level === level) &&
        (!term || c.scheduled.includes(term)) &&
        (!gepOnly || c.gep.length > 0),
    );
    if (!needle) return filtered;
    return filtered
      .map((c) => [score(c, needle, compact, words), c] as const)
      .filter(([s]) => s > 0)
      .sort((a, b) => b[0] - a[0] || a[1].id.localeCompare(b[1].id))
      .map(([, c]) => c);
  }, [all, query, subject, level, term, gepOnly]);

  const select = "rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm";

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 focus-within:border-accent">
        <Search className="size-5 text-faint" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by code or title — “CSC 316”, “linear algebra”…"
          className="w-full bg-transparent text-lg outline-none placeholder:text-faint"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <select value={subject} onChange={(e) => setSubject(e.target.value)} className={select} aria-label="Subject">
          <option value="">All subjects</option>
          {subjects.map((s) => (
            <option key={s.code} value={s.code}>
              {s.code} — {s.name}
            </option>
          ))}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} className={select} aria-label="Level">
          <option value="">Any level</option>
          <option value="undergraduate">Undergraduate</option>
          <option value="graduate">Graduate</option>
        </select>
        <select value={term} onChange={(e) => setTerm(e.target.value)} className={select} aria-label="Term">
          <option value="">Any term</option>
          {terms.map((t) => (
            <option key={t.strm} value={t.strm}>
              Offered {t.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 px-1 text-sm text-muted">
          <input type="checkbox" checked={gepOnly} onChange={(e) => setGepOnly(e.target.checked)} />
          GEP only
        </label>
        {all && <span className="ml-auto text-sm text-faint tabular-nums">{results.length.toLocaleString()} courses</span>}
      </div>

      {error ? (
        <p className="text-muted">Couldn’t load courses. Try refreshing.</p>
      ) : !all ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {results.slice(0, limit).map((c) => (
              <li key={c.id}>
                <Link href={`/${c.id}`} className="flex items-baseline gap-4 px-4 py-3 hover:bg-surface-2">
                  <span className="w-24 shrink-0 font-mono text-sm">{c.code}</span>
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  <span className="hidden shrink-0 text-xs text-faint sm:inline">{formatCredits(c.credits)}</span>
                </Link>
              </li>
            ))}
            {results.length === 0 && <li className="px-4 py-6 text-center text-muted">No matching courses.</li>}
          </ul>
          {results.length > limit && (
            <button
              onClick={() => setLimit((l) => l + PAGE * 2)}
              className="w-full rounded-lg border border-border py-2 text-sm text-muted hover:text-fg"
            >
              Show more
            </button>
          )}
        </>
      )}
    </div>
  );
}
