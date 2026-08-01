import { cacheHeaders, getDriver, jsonValue } from "@/lib/neo4j";

export async function GET(
  _request: Request,
  { params }: { params: { code: string } },
) {
  const session = getDriver().session();
  try {
    const result = await session.run(
      "MATCH (p:Professor)-[:TEACHES]->(c:Course {code: $courseCode}) RETURN p",
      { courseCode: params.code.toUpperCase() },
    );
    return Response.json(
      result.records.map((record) => jsonValue(record.get("p").properties)),
      { headers: cacheHeaders },
    );
  } catch (error) {
    console.error("Error fetching professors", error);
    return Response.json({ error: "Error fetching professors" }, { status: 500 });
  } finally {
    await session.close();
  }
}

