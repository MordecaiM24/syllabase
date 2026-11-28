/**
 * JSON Schema handed to `codex exec --output-schema` (OpenAI strict structured
 * output: every property required, optionals expressed as nullable), plus the
 * normalizer that turns a model result into our zod `Requisites`.
 */
import { Grade, Req, Requisites, Standing } from "../../lib/schema.ts";

const nullable = (s: object) => ({ anyOf: [s, { type: "null" }] });
const obj = (properties: Record<string, object>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const kind = (...k: string[]) => ({ type: "string", enum: k });
const ref = { $ref: "#/$defs/req" };

export const LLM_SCHEMA = {
  ...obj({
    results: {
      type: "array",
      items: obj({
        id: { type: "string" },
        prerequisite: nullable(ref),
        corequisite: nullable(ref),
        restriction: nullable(ref),
        excludes: { type: "array", items: { type: "string" } },
        notes: { type: "array", items: { type: "string" } },
        uncertain: nullable({ type: "string" }),
      }),
    },
  }),
  $defs: {
    req: {
      anyOf: [
        obj({ kind: kind("all", "any"), of: { type: "array", items: ref }, count: nullable({ type: "integer" }) }),
        obj({
          kind: kind("course"),
          course: { type: "string" },
          minGrade: nullable({ type: "string", enum: Grade.options }),
          concurrent: nullable({ type: "boolean" }),
        }),
        obj({ kind: kind("standing"), standing: { type: "string", enum: Standing.options }, orAbove: nullable({ type: "boolean" }) }),
        obj({ kind: kind("program", "permission", "test", "other"), text: { type: "string" } }),
        obj({
          kind: kind("coursework"),
          text: { type: "string" },
          subject: nullable({ type: "string" }),
          minLevel: nullable({ type: "integer" }),
          credits: nullable({ type: "number" }),
          count: nullable({ type: "integer" }),
        }),
      ],
    },
  },
};

export type LlmResult = {
  id: string;
  prerequisite: unknown;
  corequisite: unknown;
  restriction: unknown;
  excludes: string[];
  notes: string[];
  uncertain: string | null;
};

const code = (s: string) => s.replace(/\s+/g, "").toUpperCase();

/** Strip nulls, normalize codes, collapse 1-element groups, flatten same-kind nesting. */
export function normalizeReq(x: any): Req | null {
  if (!x || typeof x !== "object") return null;
  if (x.kind === "all" || x.kind === "any") {
    const of: Req[] = [];
    for (const c of x.of ?? []) {
      const n = normalizeReq(c);
      if (!n) continue;
      if (n.kind === x.kind && !(n as any).count) of.push(...(n as any).of);
      else of.push(n);
    }
    if (of.length === 0) return null;
    const count = x.kind === "any" && Number.isInteger(x.count) && x.count >= 2 && x.count < of.length ? x.count : undefined;
    if (of.length === 1) return of[0];
    return count ? { kind: "any", of, count } : { kind: x.kind, of };
  }
  const out: any = {};
  for (const [k, v] of Object.entries(x)) if (v !== null && v !== undefined) out[k] = v;
  if (out.kind === "course") {
    out.course = code(out.course);
    // Catalog typos ("B0 200", "AGI 01") can't be valid codes; keep them as text so validation flags them.
    if (!/^[A-Z]{1,5}\d{3}[A-Z]?$/.test(out.course)) return { kind: "other", text: x.course };
    if (out.concurrent === false) delete out.concurrent;
  }
  if (out.kind === "standing" && out.orAbove === false) delete out.orAbove;
  return out as Req;
}

export function toRequisites(r: LlmResult, text: string, model: string): Requisites {
  return Requisites.parse({
    text,
    prerequisite: normalizeReq(r.prerequisite),
    corequisite: normalizeReq(r.corequisite),
    restriction: normalizeReq(r.restriction),
    excludes: [...new Set(r.excludes.map(code))],
    notes: r.notes.filter(Boolean),
    parsedBy: "llm",
    model,
    ...(r.uncertain ? { flagged: r.uncertain } : {}),
  });
}

/** Canonical string for comparing two parses (order-insensitive within groups). */
export function canonical(r: Requisites): string {
  const c = (x: Req | null): unknown => {
    if (!x) return null;
    if (x.kind === "all" || x.kind === "any")
      return { k: x.kind, n: x.kind === "any" ? (x.count ?? 1) : 0, of: x.of.map((y) => JSON.stringify(c(y))).sort() };
    if (x.kind === "course") return { k: "c", c: x.course, g: x.minGrade ?? null, cc: !!x.concurrent };
    if (x.kind === "standing") return { k: "s", s: x.standing, a: !!x.orAbove };
    // Free-text kinds: compare by kind only; wording differences don't matter.
    return { k: x.kind };
  };
  return JSON.stringify([c(r.prerequisite), c(r.corequisite), c(r.restriction), [...r.excludes].sort()]);
}
