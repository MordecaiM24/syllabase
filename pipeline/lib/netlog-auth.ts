/**
 * Pull request headers (cookies, CSRF tokens) for a host out of a Chrome net-export log,
 * so a pipeline script can reuse the user's own logged-in session.
 * Values stay in memory; never log or write them.
 */
import { readFileSync } from "node:fs";

const KEEP_HEADERS = /^(cookie|x-csrf-token|x-xsrf-token|x-requested-with|accept|user-agent)$/i;

export function sessionHeaders(netlogPath: string, host: string): Record<string, string> {
  const log = JSON.parse(readFileSync(netlogPath, "utf8"));
  const types: Record<number, string> = Object.fromEntries(
    Object.entries(log.constants.logEventTypes as Record<string, number>).map(([k, v]) => [v, k]),
  );
  const urls = new Map<number, string>();
  let latest: string[] | null = null;
  for (const e of log.events) {
    const t = types[e.type];
    if (t === "REQUEST_ALIVE" && e.params?.url) urls.set(e.source.id, e.params.url);
    if (t === "HTTP_TRANSACTION_SEND_REQUEST_HEADERS" && urls.get(e.source.id)?.includes(`${host}/api/`))
      latest = e.params.headers;
  }
  if (!latest) throw new Error(`no ${host} API requests in ${netlogPath}`);
  const out: Record<string, string> = {};
  for (const line of latest) {
    const i = line.indexOf(":");
    const name = line.slice(0, i).trim().toLowerCase();
    if (KEEP_HEADERS.test(name)) out[name] = line.slice(i + 1).trim();
  }
  return out;
}
