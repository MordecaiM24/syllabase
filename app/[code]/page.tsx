import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { CourseChip, ReqTree } from "@/components/ReqTree";
import { PrereqExplorer } from "@/components/PrereqExplorer";
import { SaveButton } from "@/components/SaveButton";
import { SectionsTable } from "@/components/SectionsTable";
import { InstructorCard } from "@/components/InstructorCard";
import { GradeDistribution } from "@/components/GradeDistribution";
import {
  getCourse,
  getGrades,
  getGradeThreshold,
  getInstructorsForCourse,
  getMeta,
  getPrereqClosure,
  getSections,
  getTerms,
  getUnlocks,
  summarize,
  titlesFor,
} from "@/lib/data";
import { formatCredits, formatDate } from "@/lib/format";
import { type Req, reqCourses } from "@/lib/schema";

export const revalidate = false;
export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const course = getCourse((await params).code);
  if (!course) return { title: "Course not found" };
  return { title: `${course.code}: ${course.title}`, description: course.description.slice(0, 200) };
}

export default async function CoursePage({ params }: Props) {
  const raw = (await params).code;
  const course = getCourse(raw);
  if (!course) notFound();
  if (raw !== course.id) permanentRedirect(`/${course.id}`);

  const r = course.requisites;
  const unlocks = getUnlocks(course.id);
  const sections = getSections(course.id);
  const terms = getTerms();
  const instructors = getInstructorsForCourse(course.id);
  const grades = getGrades(course.id);
  const closure = getPrereqClosure(course.id);
  const meta = getMeta();
  const subjectName = meta.subjects.find((s) => s.code === course.subject)?.name ?? course.subject;

  const referenced = [r.prerequisite, r.corequisite, r.restriction].flatMap((t) => reqCourses(t));
  const titles = titlesFor([...referenced, ...r.excludes, ...course.creditExclusions, ...course.crossListed, ...unlocks]);
  const hasReqs = r.prerequisite || r.corequisite || r.restriction || r.excludes.length || course.creditExclusions.length;

  return (
    <article className="space-y-10">
      <header className="space-y-4">
        <Link href={`/subjects/${course.subject}`} className="text-sm text-muted hover:text-fg">
          {subjectName}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-mono text-3xl font-medium tracking-tight">{course.code}</h1>
            <p className="mt-1 text-xl text-pretty">{course.title}</p>
          </div>
          <SaveButton course={summarize(course)} />
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Pill>{formatCredits(course.credits)}</Pill>
          <Pill>{course.level === "graduate" ? "Graduate" : "Undergraduate"}</Pill>
          {course.offered.terms.length > 0 && (
            <Pill>
              Typically {course.offered.terms.map((t) => t[0].toUpperCase() + t.slice(1)).join(", ")}
              {course.offered.pattern ? ` · ${course.offered.pattern}` : ""}
            </Pill>
          )}
          {course.gep.map((g) => (
            <Pill key={g} accent>
              GEP · {g}
            </Pill>
          ))}
        </div>
        <Listed label="Also listed as" ids={course.crossListed.filter((c) => sameNumber(c, course.id))} titles={titles} />
        <Listed label="Taught alongside" ids={course.crossListed.filter((c) => !sameNumber(c, course.id))} titles={titles} />
        {course.description && <p className="max-w-prose leading-relaxed text-pretty">{course.description}</p>}
      </header>

      <Section title="Requirements">
        {r.text ? (
          <div className="space-y-4 rounded-lg border border-border bg-surface p-5">
            {r.flagged && (
              <p className="flex gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  Trust the catalog text below over this structured version.
                  {!/validation|not parsed/.test(r.flagged) && ` ${r.flagged}`}
                </span>
              </p>
            )}
            <ReqRow label="Prerequisites" req={r.prerequisite} titles={titles} />
            <ReqRow label="Corequisites" req={r.corequisite} titles={titles} />
            <ReqRow label="Restrictions" req={r.restriction} titles={titles} />
            {r.excludes.length > 0 && (
              <Row label="Not open if taken">
                <ChipList ids={r.excludes} titles={titles} />
              </Row>
            )}
            {course.creditExclusions.length > 0 && (
              <Row label="No double credit with">
                <ChipList ids={course.creditExclusions} titles={titles} />
              </Row>
            )}
            {r.notes.map((n) => (
              <p key={n} className="text-sm text-muted">
                {n}
              </p>
            ))}
            {!hasReqs && r.notes.length === 0 && <p className="text-sm text-muted">See catalog text below.</p>}
            <details className="group border-t border-border pt-3 text-sm">
              <summary className="cursor-pointer text-muted select-none hover:text-fg">
                Catalog text
                <span className="ml-2 text-xs text-faint">
                  {{ rule: "parsed by rules", llm: "parsed by LLM", manual: "hand-checked", none: "unparsed" }[r.parsedBy]}
                </span>
              </summary>
              <p className="mt-2 font-mono text-[0.8rem] leading-relaxed text-muted">{r.text}</p>
            </details>
          </div>
        ) : course.creditExclusions.length ? (
          <Row label="No double credit with">
            <ChipList ids={course.creditExclusions} titles={titles} />
          </Row>
        ) : (
          <p className="text-muted">No listed prerequisites.</p>
        )}
      </Section>

      {Object.keys(closure).length > 1 && (
        <Section title="Prerequisite chain" hint="Expand a course to see what it needs.">
          <PrereqExplorer root={course.id} nodes={closure} />
        </Section>
      )}

      {unlocks.length > 0 && (
        <Section title={`Leads to (${unlocks.length})`} hint="Courses that list this one as a prerequisite or corequisite.">
          <ChipList ids={unlocks} titles={titles} />
        </Section>
      )}

      {grades && (
        <Section title="Grades">
          <GradeDistribution grades={grades} minStudents={getGradeThreshold()} />
        </Section>
      )}

      <Section
        title="Sections"
        hint={sections.length ? `Seat counts as of ${formatDate(meta.sources.schedule)}.` : undefined}
      >
        {sections.length ? (
          <div className="space-y-8">
            {terms
              .filter((t) => sections.some((s) => s.term === t.strm))
              .map((t) => (
                <div key={t.strm}>
                  <h3 className="mb-2 text-sm font-medium">{t.name.replace(/ Term$/, "")}</h3>
                  <SectionsTable sections={sections.filter((s) => s.term === t.strm)} />
                </div>
              ))}
          </div>
        ) : (
          <p className="text-muted">Not scheduled in {terms.map((t) => t.name.replace(/ Term$/, "")).join(" or ")}.</p>
        )}
      </Section>

      {instructors.length > 0 && (
        <Section title="Instructors" hint="Taught this course in the last four fall/spring terms.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {instructors.map((i) => (
              <InstructorCard key={i.id} instructor={i} />
            ))}
          </div>
        </Section>
      )}

      <p className="text-sm text-faint">
        <a href={course.catalogUrl} className="underline hover:text-muted" target="_blank" rel="noreferrer">
          Official catalog entry
        </a>
      </p>
    </article>
  );
}

const sameNumber = (a: string, b: string) => a.replace(/^[A-Z]+/, "") === b.replace(/^[A-Z]+/, "");

function Listed({ label, ids, titles }: { label: string; ids: string[]; titles: Record<string, string | null> }) {
  if (!ids.length) return null;
  return (
    <p className="flex flex-wrap items-baseline gap-2 text-sm text-muted">
      {label}
      {ids.map((c) => (
        <CourseChip key={c} id={c} title={titles[c]} />
      ))}
    </p>
  );
}

function Pill({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 ${accent ? "bg-accent-soft text-accent" : "bg-surface-2 text-muted"}`}
    >
      {children}
    </span>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-medium">{title}</h2>
        {hint && <p className="text-sm text-faint">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <div className="text-sm text-muted">{label}</div>
      <div>{children}</div>
    </div>
  );
}

function ReqRow({ label, req, titles }: { label: string; req: Req | null; titles: Record<string, string | null> }) {
  if (!req) return null;
  return (
    <Row label={label}>
      <ReqTree req={req} titles={titles} />
    </Row>
  );
}

function ChipList({ ids, titles }: { ids: string[]; titles: Record<string, string | null> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {ids.map((id) => (
        <CourseChip key={id} id={id} title={titles[id]} />
      ))}
    </div>
  );
}

