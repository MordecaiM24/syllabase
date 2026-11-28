/** "CSC316" -> "CSC 316" */
export const displayCode = (id: string) => id.replace(/^([A-Z]+)(\d)/, "$1 $2");

export const formatCredits = ({ min, max }: { min: number; max: number }) =>
  `${min === max ? min : `${min}–${max}`} credit${max === 1 ? "" : "s"}`;

/** "13:30" -> "1:30" (pm implied by context); keeps it compact. */
export function formatTime(t: string | null) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}${suffix}`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const STANDING: Record<string, string> = {
  freshman: "Freshman standing",
  sophomore: "Sophomore standing",
  junior: "Junior standing",
  senior: "Senior standing",
  undergraduate: "Undergraduate student",
  graduate: "Graduate standing",
  masters: "Master's student",
  doctoral: "Doctoral student",
};

export const standingLabel = (s: string, orAbove?: boolean) => `${STANDING[s] ?? s}${orAbove ? " or above" : ""}`;
