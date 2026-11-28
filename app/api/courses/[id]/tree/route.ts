import { getCourse, getPrereqClosure } from "@/lib/data";

export const revalidate = false;
const headers = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };

/** Every course reachable through the course's prerequisite/corequisite trees. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const course = getCourse((await params).id);
  if (!course) return Response.json({ error: "course not found" }, { status: 404 });
  const depth = Math.min(Number(new URL(req.url).searchParams.get("depth") ?? 8) || 8, 20);
  return Response.json({ root: course.id, nodes: getPrereqClosure(course.id, depth) }, { headers });
}
