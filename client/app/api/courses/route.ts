import { cacheHeaders, getDriver, jsonValue } from "@/lib/neo4j";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = getDriver().session();
  try {
    const result = await session.run("MATCH (c:Course) RETURN c");
    return Response.json(
      result.records.map((record) => jsonValue(record.get("c").properties)),
      { headers: cacheHeaders },
    );
  } catch (error) {
    console.error("Error fetching courses", error);
    return Response.json({ error: "Error fetching courses" }, { status: 500 });
  } finally {
    await session.close();
  }
}
