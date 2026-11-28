import { getCourse, getGrades, getInstructorsForCourse, getSections, getUnlocks } from "@/lib/data";

export const revalidate = false;
const headers = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };

/** Full course record plus derived graph edges, current sections and instructors. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const course = getCourse((await params).id);
  if (!course) return Response.json({ error: "course not found" }, { status: 404 });
  return Response.json({
    ...course,
    unlocks: getUnlocks(course.id),
    sections: getSections(course.id),
    instructors: getInstructorsForCourse(course.id),
    grades: getGrades(course.id),
  }, { headers });
}
