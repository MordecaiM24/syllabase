import { searchCourses } from "@/lib/data";

export function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const q = params.get("q") ?? "";
  const limit = Math.min(Number(params.get("limit") ?? 25) || 25, 200);
  return Response.json(searchCourses(q, limit), {
    headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
