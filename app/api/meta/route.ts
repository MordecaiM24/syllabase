import { getMeta } from "@/lib/data";

export const dynamic = "force-static";

/** Build metadata: data freshness, terms covered, parse coverage. */
export function GET() {
  const { subjects: _s, ...meta } = getMeta();
  return Response.json(meta);
}
