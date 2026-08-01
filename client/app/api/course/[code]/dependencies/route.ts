import { cacheHeaders, getDriver } from "@/lib/neo4j";

export async function GET(
  _request: Request,
  { params }: { params: { code: string } },
) {
  const session = getDriver().session();
  try {
    const result = await session.run(
      "MATCH (c:Course {code: $courseCode})-[:REQUIRES]->(n:Course) RETURN n.code AS code",
      { courseCode: params.code.toUpperCase() },
    );
    return Response.json(result.records.map((record) => record.get("code")), {
      headers: cacheHeaders,
    });
  } catch (error) {
    console.error("Error fetching course dependencies", error);
    return Response.json(
      { error: "Error fetching course dependencies" },
      { status: 500 },
    );
  } finally {
    await session.close();
  }
}

