/**
 * Match schedule instructors to RateMyProfessors profiles. A wrong match puts a stranger's rating on
 * someone's name, so anything not clearly the same person is left unmatched.
 */
import type { RmpTeacher } from "./scrape-rmp.ts";

export type Person = { id: string; name: string; subjects: string[] };

// Groups of given names that are the same name.
const NICKNAMES = `alexander alex|alexandra alexa alex|allison alison alli|andrew andy drew|anthony tony|benjamin ben|charles charlie chuck
christopher chris|christine christina chris|daniel dan danny|david dave|deborah debra deb|donald don|edward ed|elizabeth liz beth|frederick fred
gregory greg|james jim jimmy|jeffrey jeff|jennifer jen jenny|jessica jess|jonathan jon|joseph joe|katherine kathryn catherine kate kathy katie
kenneth ken|lawrence larry|matthew matt|melissa missy|michael mike|nicholas nick|pamela pam|patricia pat|patrick pat|peter pete|philip phillip phil
rebecca becky|richard rick rich|robert rob bob|ronald ron|samuel sam|samantha sam|stephen steven steve|susan sue|theodore ted|thomas tom
timothy tim|victoria vicky|walter walt|william will bill`
  .split(/[|\n]/)
  .map((g) => new Set(g.trim().split(" ")));

const sameGiven = (a: string, b: string) => a === b || NICKNAMES.some((g) => g.has(a) && g.has(b));

/** Departments with at least this many certain matches are trusted to say which subjects they teach. */
const MIN_EVIDENCE = 15;

export function matchRmp(people: Person[], teachers: RmpTeacher[], norm: (s: string) => string) {
  const byLast = new Map<string, RmpTeacher[]>();
  for (const t of teachers) {
    const k = norm(t.lastName);
    if (k) (byLast.get(k) ?? byLast.set(k, []).get(k)!).push(t);
  }

  const stats = { matched: 0, ambiguous: 0, shared: 0, wrongDepartment: 0 };
  const picks = new Map<string, { person: Person; t: RmpTeacher; exact: boolean }>();
  for (const p of people) {
    const parts = norm(p.name).split(" ");
    // Surname = any trailing run of tokens; the longest that matches wins ("villanes arellano" over "arellano").
    for (let i = 1; i < parts.length; i++) {
      const cands = (byLast.get(parts.slice(i).join(" ")) ?? []).filter((t) => sameGiven(norm(t.firstName).split(" ")[0], parts[0]));
      if (!cands.length) continue;
      // Duplicate empty profiles are common; two rated profiles might be two people.
      const rated = cands.filter((t) => t.numRatings > 0);
      const t = cands.length === 1 ? cands[0] : rated.length === 1 ? rated[0] : null;
      if (t) picks.set(p.id, { person: p, t, exact: norm(t.firstName).split(" ")[0] === parts[0] });
      else stats.ambiguous++;
      break;
    }
  }

  // One profile can't belong to several people. Keep it only if exactly one of them matches the given name exactly.
  const owners = new Map<number, string[]>();
  for (const [id, { t }] of picks) (owners.get(t.legacyId) ?? owners.set(t.legacyId, []).get(t.legacyId)!).push(id);
  for (const ids of owners.values()) {
    if (ids.length < 2) continue;
    const exact = ids.filter((id) => picks.get(id)!.exact);
    for (const id of ids) if (exact.length !== 1 || id !== exact[0]) stats.shared += Number(picks.delete(id));
  }

  // Department check: which subjects do each RMP department's other matches teach?
  const teach = new Map<string, Map<string, Set<string>>>();
  for (const [id, { person, t }] of picks) {
    const d = t.department ?? "";
    const m = teach.get(d) ?? teach.set(d, new Map()).get(d)!;
    for (const s of person.subjects) (m.get(s) ?? m.set(s, new Set()).get(s)!).add(id);
  }
  const size = new Map<string, number>();
  for (const { t } of picks.values()) size.set(t.department ?? "", (size.get(t.department ?? "") ?? 0) + 1);
  // A rare surname plus the right given name is already strong evidence, and RMP departments are
  // loose ("Science", "Agriculture"), so only second-guess names several people could share.
  const surnames = new Map<string, number>();
  for (const p of people) {
    const k = norm(p.name).split(" ").at(-1)!;
    surnames.set(k, (surnames.get(k) ?? 0) + 1);
  }
  const common = (t: RmpTeacher) => {
    const k = norm(t.lastName).split(" ").at(-1)!;
    return (surnames.get(k) ?? 0) >= 3 || (byLast.get(norm(t.lastName))?.length ?? 0) >= 4;
  };
  const rejected: string[] = [];
  for (const [id, { person, t }] of picks) {
    const d = t.department ?? "";
    if (!common(t) || size.get(d)! < MIN_EVIDENCE) continue;
    const plausible = person.subjects.some((s) => [...teach.get(d)!.get(s)!].some((other) => other !== id));
    if (!plausible) rejected.push(id);
  }
  for (const id of rejected) picks.delete(id);
  stats.wrongDepartment = rejected.length;
  stats.matched = picks.size;
  return { matches: new Map([...picks].map(([id, { t }]) => [id, t])), stats };
}
