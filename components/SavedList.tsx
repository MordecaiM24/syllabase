"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useSaved } from "@/lib/saved";
import { formatCredits } from "@/lib/format";

export function SavedList() {
  const { saved, remove } = useSaved();
  if (!saved.length)
    return <p className="text-muted">Nothing saved yet. Use the Save button on any course page; it stays in this browser.</p>;
  const min = saved.reduce((n, c) => n + c.credits.min, 0);
  const max = saved.reduce((n, c) => n + c.credits.max, 0);
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
        {saved.map((c) => (
          <li key={c.id} className="flex items-center gap-4 px-4 py-2.5">
            <Link href={`/${c.id}`} className="flex min-w-0 flex-1 items-baseline gap-4 hover:text-accent">
              <span className="w-24 shrink-0 font-mono text-sm">{c.code}</span>
              <span className="truncate">{c.title}</span>
            </Link>
            <span className="text-xs text-faint">{formatCredits(c.credits)}</span>
            <button onClick={() => remove(c.id)} aria-label={`Remove ${c.code}`} className="text-faint hover:text-fg">
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <p className="text-right text-sm text-muted">
        Total: {formatCredits({ min, max })}
      </p>
    </div>
  );
}
