import { getBasicCourses } from "@/lib/course-data";
import { cacheHeaders } from "@/lib/neo4j";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await getBasicCourses(), { headers: cacheHeaders });
  } catch (error) {
    console.error("Error fetching basic courses", error);
    return Response.json({ error: "Error fetching courses" }, { status: 500 });
  }
}
