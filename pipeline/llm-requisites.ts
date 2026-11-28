/**
 * LLM pass for requisite text the rule parser deferred on, via `codex exec`.
 *
 *   node pipeline/llm-requisites.ts pass --model gpt-6-luna      # cheap first pass
 *   node pipeline/llm-requisites.ts pass --model gpt-6.1-terra   # independent second pass (control)
 *   node pipeline/llm-requisites.ts adjudicate                   # terra@high re-reads disagreements/failures
 *   node pipeline/llm-requisites.ts finalize                     # → data/raw/requisites.llm.json
 *   node pipeline/llm-requisites.ts all                          # all of the above
 *
 * Each pass is resumable: results are cached per course id in data/raw/llm/.
 * Agreement = identical canonical trees (free-text wording ignored) and no validation issues.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Req, Requisites } from "../lib/schema.ts";
import { pool } from "./lib/http.ts";
import { canonical, LLM_SCHEMA, type LlmResult, toRequisites } from "./requisites/llm-schema.ts";
import { validate } from "./requisites/validate.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "data/raw");
const DIR = path.join(RAW, "llm");
const PROMPT = path.join(import.meta.dirname, "requisites/prompt.md");

const FAST = "gpt-6-luna";
const STRONG = "gpt-6.1-terra";

type Item = { id: string; text: string };
type Entry = { text: string; result?: Requisites; issues: string[]; error?: string };
type Store = Record<string, Entry>;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: "string" },
    effort: { type: "string" },
    batch: { type: "string", default: "20" },
    concurrency: { type: "string", default: "6" },
    limit: { type: "string" },
    ids: { type: "string" },
    retry: { type: "boolean" }, // re-run entries that errored
  },
});

async function loadJson<T>(file: string, fallback: T): Promise<T> {
  return existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : fallback;
}

/** Load a pass store and recompute validation with the current validator. */
async function loadStore(file: string): Promise<Store> {
  const store = await loadJson<Store>(file, {});
  for (const [id, e] of Object.entries(store)) if (e.result) e.issues = validate(e.text, e.result, id);
  return store;
}

const sameText = (store: Store) => {
  const m = new Map<string, Entry>();
  for (const e of Object.values(store)) if (e.result && !m.has(e.text)) m.set(e.text, e);
  return m;
};

/** Copy finished parses onto other courses with the same text, so each text is parsed once. */
function spread(items: Item[], store: Store) {
  const known = sameText(store);
  for (const i of items) {
    const hit = known.get(i.text);
    if (hit?.result && (store[i.id]?.text !== i.text || !store[i.id]?.result)) store[i.id] = { ...hit };
  }
}
const coursesOnly = (r: Requisites) => {
  const f = (x: Req | null): string => {
    if (!x) return "";
    if (x.kind === "course") return x.course + (x.minGrade ?? "") + (x.concurrent ? "~" : "");
    if (x.kind !== "all" && x.kind !== "any") return "";
    const kids = x.of.map(f).filter(Boolean).sort();
    return kids.length < 2 ? (kids[0] ?? "") : `${x.kind}(${kids})`;
  };
  return [r.prerequisite, r.corequisite, r.restriction].map(f).join("|");
};
const distinct = (items: Item[]) => [...new Map(items.map((i) => [i.text, i])).values()];

async function inputs(): Promise<{ items: Item[]; subjects: Set<string> }> {
  const rule = await loadJson<{ deferred: Item[] }>(path.join(RAW, "requisites.rule.json"), { deferred: [] });
  const catalog = await loadJson<{ subjects: { code: string }[] }>(path.join(RAW, "catalog.json"), { subjects: [] });
  const subjects = new Set(catalog.subjects.map((s) => s.code));
  // Schedule subjects too (a few subjects only exist there).
  const sched = await loadJson<{ sections: { course: string }[] }>(path.join(RAW, "schedule.json"), { sections: [] });
  for (const s of sched.sections) subjects.add(s.course.replace(/\d.*$/, ""));
  let items = rule.deferred;
  if (values.ids) {
    const want = new Set(values.ids.split(","));
    items = items.filter((i) => want.has(i.id));
  }
  if (values.limit) items = items.slice(0, Number(values.limit));
  return { items, subjects };
}

function codex(prompt: string, model: string, effort: string): Promise<{ results: LlmResult[] }> {
  return (async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "syllabase-codex-"));
    try {
      const schemaFile = path.join(dir, "schema.json");
      const outFile = path.join(dir, "out.json");
      await writeFile(schemaFile, JSON.stringify(LLM_SCHEMA));
      const args = [
        "exec",
        "-m",
        model,
        "-c",
        `model_reasoning_effort="${effort}"`,
        "--output-schema",
        schemaFile,
        "-o",
        outFile,
        "-s",
        "read-only",
        "--skip-git-repo-check",
        "--ephemeral",
        "-C",
        dir,
        "-",
      ];
      await new Promise<void>((resolve, reject) => {
        const p = spawn("codex", args, { stdio: ["pipe", "ignore", "pipe"] });
        let err = "";
        p.stderr.on("data", (d) => (err += d));
        const timer = setTimeout(() => p.kill("SIGKILL"), 15 * 60_000);
        p.on("close", (code) => {
          clearTimeout(timer);
          code === 0 ? resolve() : reject(new Error(`codex exited ${code}: ${err.slice(-500)}`));
        });
        p.stdin.end(prompt);
      });
      return JSON.parse(await readFile(outFile, "utf8"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  })();
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Serialize store writes so concurrent batches don't clobber each other. */
function saver(file: string, store: Store) {
  let chain = Promise.resolve();
  return () => (chain = chain.then(() => writeFile(file, JSON.stringify(store, null, 1))));
}

async function runBatches(
  label: string,
  todo: Item[],
  store: Store,
  file: string,
  buildPrompt: (batch: Item[]) => string,
  model: string,
  effort: string,
  subjects: Set<string>,
) {
  const save = saver(file, store);
  const batches = chunk(todo, Number(values.batch));
  let done = 0;
  console.log(`${label}: ${todo.length} items in ${batches.length} batches (${model}@${effort})`);
  await pool(batches, Number(values.concurrency), async (batch) => {
    try {
      const { results } = await codex(buildPrompt(batch), model, effort);
      const byId = new Map(results.map((r) => [r.id, r]));
      for (const item of batch) {
        const r = byId.get(item.id);
        if (!r) {
          store[item.id] = { text: item.text, issues: [], error: "missing from response" };
          continue;
        }
        try {
          const result = toRequisites(r, item.text, model);
          store[item.id] = { text: item.text, result, issues: validate(item.text, result, item.id) };
        } catch (e) {
          store[item.id] = { text: item.text, issues: [], error: `invalid: ${String(e).slice(0, 300)}` };
        }
      }
    } catch (e) {
      for (const item of batch) store[item.id] = { text: item.text, issues: [], error: String(e).slice(0, 300) };
    }
    done += batch.length;
    process.stdout.write(`\r  ${done}/${todo.length}`);
    await save();
  });
  process.stdout.write("\n");
}

const passFile = (model: string) => path.join(DIR, `pass-${model}.json`);

async function pass(model: string, effort = values.effort ?? "low") {
  const { items, subjects } = await inputs();
  const file = passFile(model);
  const store = await loadStore(file);
  spread(items, store);
  const todo = distinct(items.filter((i) => {
    const e = store[i.id];
    return !e || e.text !== i.text || (values.retry && e.error);
  }));
  const base = await readFile(PROMPT, "utf8");
  const build = (batch: Item[]) => base + batch.map((i) => `- id: ${i.id}\n  text: ${JSON.stringify(i.text)}`).join("\n");
  await runBatches(`pass ${model}`, todo, store, file, build, model, effort, subjects);
  spread(items, store);
  await writeFile(file, JSON.stringify(store, null, 1));
  summarize(model, items, store);
}

function summarize(label: string, items: Item[], store: Store) {
  const es = items.map((i) => store[i.id]).filter(Boolean);
  const err = es.filter((e) => e.error).length;
  const iss = es.filter((e) => e.issues.length).length;
  const unc = es.filter((e) => e.result?.flagged).length;
  console.log(`${label}: ${es.length} entries, ${err} errors, ${iss} with validation issues, ${unc} self-flagged uncertain`);
}

function needsAdjudication(a?: Entry, b?: Entry): string | null {
  if (!a?.result || !b?.result) return "missing pass";
  if (a.issues.length || b.issues.length) return "validation issues";
  if (canonical(a.result) !== canonical(b.result)) return "disagree";
  return null;
}

async function adjudicate() {
  const { items, subjects } = await inputs();
  const fast = await loadStore(passFile(FAST));
  const strong = await loadStore(passFile(STRONG));
  const file = path.join(DIR, "adjudicated.json");
  const store = await loadStore(file);
  spread(items, store);
  const todo = distinct(items.filter((i) => {
    if (!needsAdjudication(fast[i.id], strong[i.id])) return false;
    const e = store[i.id];
    return !e || e.text !== i.text || (values.retry && e.error);
  }));
  const base = await readFile(PROMPT, "utf8");
  const strip = (r?: Requisites) =>
    r ? { prerequisite: r.prerequisite, corequisite: r.corequisite, restriction: r.restriction, excludes: r.excludes } : null;
  const build = (batch: Item[]) =>
    base.replace(
      "## Input items",
      "## Adjudication\nTwo independent parsers produced the candidates below and they disagree or failed validation. " +
        "They may both be wrong. Re-read the text carefully against the rules and output the correct parse.\n\n## Input items",
    ) +
    batch
      .map((i) =>
        [
          `- id: ${i.id}`,
          `  text: ${JSON.stringify(i.text)}`,
          `  candidateA: ${JSON.stringify(strip(fast[i.id]?.result))}`,
          `  candidateA_issues: ${JSON.stringify(fast[i.id]?.issues ?? [])}`,
          `  candidateB: ${JSON.stringify(strip(strong[i.id]?.result))}`,
          `  candidateB_issues: ${JSON.stringify(strong[i.id]?.issues ?? [])}`,
        ].join("\n"),
      )
      .join("\n");
  await runBatches("adjudicate", todo, store, file, build, STRONG, values.effort ?? "high", subjects);
  spread(items, store);
  await writeFile(file, JSON.stringify(store, null, 1));
  summarize("adjudicated", todo, store);
}

async function finalize() {
  const { items } = await inputs();
  const fast = await loadStore(passFile(FAST));
  const strong = await loadStore(passFile(STRONG));
  const adj = await loadStore(path.join(DIR, "adjudicated.json"));
  const out: Record<string, Requisites> = {};
  const stats = { agreed: 0, adjudicated: 0, fallback: 0, missing: 0, flagged: 0 };
  for (const i of items) {
    let entry: Entry | undefined;
    if (!needsAdjudication(fast[i.id], strong[i.id])) {
      entry = strong[i.id];
      stats.agreed++;
    } else if (adj[i.id]?.result) {
      entry = adj[i.id];
      stats.adjudicated++;
    } else if (strong[i.id]?.result ?? fast[i.id]?.result) {
      entry = strong[i.id]?.result ? strong[i.id] : fast[i.id];
      stats.fallback++;
    }
    if (!entry?.result) {
      stats.missing++;
      continue;
    }
    const r = { ...entry.result };
    const flags = [r.flagged, entry.issues.length ? `validation: ${entry.issues.join("; ")}` : undefined].filter(Boolean);
    if (flags.length) {
      r.flagged = flags.join(" | ");
      stats.flagged++;
    } else delete r.flagged;
    out[i.id] = r;
  }
  // One text, one parse. Where earlier runs read the same text differently, the reading isn't
  // certain: use the most common one everywhere and say so.
  const byText = new Map<string, string[]>();
  for (const i of items) if (out[i.id]) (byText.get(i.text) ?? byText.set(i.text, []).get(i.text)!).push(i.id);
  let split = 0;
  for (const ids of byText.values()) {
    const votes = new Map<string, string[]>();
    for (const id of ids) (votes.get(canonical(out[id])) ?? votes.set(canonical(out[id]), []).get(canonical(out[id]))!).push(id);
    const [win] = [...votes.values()].sort((a, b) => b.length - a.length);
    // Only course structure matters; how free text was labeled doesn't change the requirement.
    const conflict = new Set(ids.map((id) => coursesOnly(out[id]))).size > 1;
    const flagged = conflict ? "The same wording was read in more than one way." : out[win[0]].flagged;
    if (conflict) split++;
    for (const id of ids) out[id] = { ...out[win[0]], ...(flagged ? { flagged } : {}) };
  }
  console.log(`${split} texts had conflicting parses; unified and flagged`);
  await writeFile(path.join(RAW, "requisites.llm.json"), JSON.stringify(out, null, 1));
  console.log(`finalize: ${JSON.stringify(stats)} → data/raw/requisites.llm.json`);
}

await mkdir(DIR, { recursive: true });
const cmd = positionals[0];
if (cmd === "pass") await pass(values.model ?? FAST);
else if (cmd === "adjudicate") await adjudicate();
else if (cmd === "finalize") await finalize();
else if (cmd === "all") {
  await Promise.all([pass(FAST), pass(STRONG)]);
  await adjudicate();
  await finalize();
} else {
  console.error("usage: llm-requisites.ts pass|adjudicate|finalize|all [--model m] [--limit n] [--ids a,b]");
  process.exit(1);
}
