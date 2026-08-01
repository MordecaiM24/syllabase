import { cacheHeaders, getDriver, jsonValue } from "@/lib/neo4j";

export async function GET(
  _request: Request,
  { params }: { params: { code: string } },
) {
  const session = getDriver().session();
  try {
    const result = await session.run(
      "MATCH (c:Course {code: $courseCode}) RETURN c",
      { courseCode: params.code.toUpperCase() },
    );
    if (!result.records.length) {
      return Response.json({ error: "Course not found" }, { status: 404 });
    }
    return Response.json(jsonValue(result.records[0].get("c").properties), {
      headers: cacheHeaders,
    });
  } catch (error) {
    console.error("Error fetching course info", error);
    return Response.json({ error: "Error fetching course info" }, { status: 500 });
  } finally {
    await session.close();
  }
}

