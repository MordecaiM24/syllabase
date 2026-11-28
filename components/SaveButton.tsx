"use client";

import { Bookmark, BookmarkCheck } from "lucide-react";
import type { CourseSummary } from "@/lib/data";
import { useSaved } from "@/lib/saved";

export function SaveButton({ course }: { course: CourseSummary }) {
  const { isSaved, toggle } = useSaved();
  const saved = isSaved(course.id);
  return (
    <button
      onClick={() => toggle(course)}
      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors ${
        saved ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg"
      }`}
    >
      {saved ? <BookmarkCheck className="size-4" /> : <Bookmark className="size-4" />}
      {saved ? "Saved" : "Save"}
    </button>
  );
}
