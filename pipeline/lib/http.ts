import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const CACHE_DIR = path.resolve(import.meta.dirname, "../../.cache/http");
const UA = "syllabase-pipeline/2.0 (course explorer; low-volume)";

export class InvalidResponse extends Error {}

let last = 0;
const MIN_GAP_MS = 250;

async function throttle(gap = MIN_GAP_MS) {
  const wait = last + gap - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
}

export type FetchOpts = {
  method?: "GET" | "POST";
  body?: string;
  headers?: Record<string, string>;
  /** Reuse cached response if present (default true). */
  cache?: boolean;
  /** Reject (throw, don't cache) responses that fail this check, e.g. an SSO login page. */
  validate?: (text: string) => boolean;
  /** Minimum ms between requests (default 250). */
  minGapMs?: number;
  /** Never hit the network; throw CacheMiss if not cached. */
  cacheOnly?: boolean;
};

export class CacheMiss extends Error {}

/** Polite fetch with on-disk cache keyed by method+url+body. */
export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const { method = "GET", body, headers = {}, cache = true, validate, minGapMs, cacheOnly } = opts;
  const key = createHash("sha256").update(`${method} ${url}\n${body ?? ""}`).digest("hex");
  const file = path.join(CACHE_DIR, key.slice(0, 2), key);
  if (cache) {
    try {
      return await readFile(file, "utf8");
    } catch {}
  }
  if (cacheOnly) throw new CacheMiss(url);

  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    await throttle(minGapMs);
    try {
      const res = await fetch(url, {
        method,
        body,
        headers: { "user-agent": UA, ...headers },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.status === 429) {
        // Rate limited: wait as told and try again without burning an attempt.
        const secs = Number(res.headers.get("retry-after")) || 60;
        process.stderr.write(`\n  429 from ${new URL(url).host}; waiting ${secs}s\n`);
        await new Promise((r) => setTimeout(r, secs * 1000));
        last = Date.now();
        attempt--;
        continue;
      }
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
      const text = await res.text();
      if (validate && !validate(text)) throw new InvalidResponse(`unexpected response from ${url}: ${text.slice(0, 80)}`);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
      return text;
    } catch (e) {
      if (e instanceof InvalidResponse) throw e; // e.g. session expired; retrying won't help
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastErr;
}

/** Run async fn over items with bounded concurrency. */
export async function pool<T, R>(items: T[], n: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}
