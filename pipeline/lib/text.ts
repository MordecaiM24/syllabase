/** Normalize whitespace, nbsp, zero-width chars. */
export function clean(s: string | undefined | null): string {
  return (s ?? "")
    .normalize("NFKC")
    .replace(/[​‌‍﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** "CSC 316" | "CSC 316" | "csc316" -> "CSC316" */
export function courseId(code: string): string {
  return clean(code).replace(/\s+/g, "").toUpperCase();
}

/** Split "CSC316" -> ["CSC", "316"]; "E115" -> ["E", "115"] */
export function splitId(id: string): { subject: string; number: string } {
  const m = /^([A-Z]+)(\d.*)$/.exec(id);
  if (!m) throw new Error(`bad course id ${id}`);
  return { subject: m[1], number: m[2] };
}
