import { getIndex } from "@/lib/data";

export const dynamic = "force-static";

/** Compact index of every course (powers client-side search). */
export function GET() {
  return Response.json(getIndex());
}
