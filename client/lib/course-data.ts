import { getDriver, jsonValue } from "@/lib/neo4j";

export async function getBasicCourses() {
  const session = getDriver().session();
  try {
    const result = await session.run(
      "MATCH (c:Course) RETURN c.code AS code, c.name AS name, c.department AS department, c.hours AS hours",
    );
    return result.records.map((record) => ({
      code: record.get("code"),
      name: record.get("name"),
      department: record.get("department"),
      hours: jsonValue(record.get("hours")),
    }));
  } finally {
    await session.close();
  }
}

export async function getCourse(code: string) {
  const session = getDriver().session();
  try {
    const result = await session.run(
      "MATCH (c:Course {code: $courseCode}) RETURN c",
      { courseCode: code.toUpperCase() },
    );
    return result.records.length
      ? jsonValue(result.records[0].get("c").properties)
      : null;
  } finally {
    await session.close();
  }
}

export async function getProfessors(code: string) {
  const session = getDriver().session();
  try {
    const result = await session.run(
      "MATCH (p:Professor)-[:TEACHES]->(c:Course {code: $courseCode}) RETURN p",
      { courseCode: code.toUpperCase() },
    );
    return result.records.map((record) => jsonValue(record.get("p").properties));
  } finally {
    await session.close();
  }
}

