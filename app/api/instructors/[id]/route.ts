import { getInstructor } from "@/lib/data";

export const revalidate = false;
const headers = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const instructor = getInstructor(decodeURIComponent((await params).id));
  if (!instructor) return Response.json({ error: "instructor not found" }, { status: 404 });
  return Response.json(instructor, { headers });
}
