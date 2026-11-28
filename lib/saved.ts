"use client";

import { useSyncExternalStore } from "react";
import type { CourseSummary } from "./data";

const KEY = "syllabase:saved";
const listeners = new Set<() => void>();
let cache: CourseSummary[] | null = null;
const EMPTY: CourseSummary[] = [];

function read(): CourseSummary[] {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    cache = [];
  }
  return cache!;
}

function write(next: CourseSummary[]) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      l();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSaved() {
  const saved = useSyncExternalStore(subscribe, read, () => EMPTY);
  return {
    saved,
    isSaved: (id: string) => saved.some((c) => c.id === id),
    toggle: (c: CourseSummary) =>
      write(saved.some((s) => s.id === c.id) ? saved.filter((s) => s.id !== c.id) : [...saved, c]),
    remove: (id: string) => write(saved.filter((s) => s.id !== id)),
  };
}
