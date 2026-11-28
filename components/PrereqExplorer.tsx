"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Req } from "@/lib/schema";
import type { TreeNode } from "@/lib/data";
import { displayCode, standingLabel } from "@/lib/format";

const Ctx = createContext<{ nodes: Record<string, TreeNode>; startOpen: boolean }>({ nodes: {}, startOpen: false });

const hasReqs = (n?: TreeNode) => !!(n && (n.prerequisite || n.corequisite));

export function PrereqExplorer({ root, nodes }: { root: string; nodes: Record<string, TreeNode> }) {
  const [allOpen, setAllOpen] = useState(false);
  const r = nodes[root];
  return (
    <Ctx.Provider value={{ nodes, startOpen: allOpen }}>
      <div className="rounded-lg border border-border bg-surface p-5">
        <div className="mb-4 flex justify-end">
          <button onClick={() => setAllOpen((v) => !v)} className="text-sm text-muted hover:text-fg">
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        </div>
        <div key={String(allOpen)} className="space-y-3 text-sm">
          <NodeReqs node={r} ancestors={new Set([root])} />
        </div>
      </div>
    </Ctx.Provider>
  );
}

function NodeReqs({ node, ancestors }: { node: TreeNode; ancestors: Set<string> }) {
  return (
    <>
      {node.prerequisite && (
        <div>
          <Label>Requires</Label>
          <ReqView req={node.prerequisite} ancestors={ancestors} />
        </div>
      )}
      {node.corequisite && (
        <div>
          <Label>With</Label>
          <ReqView req={node.corequisite} ancestors={ancestors} />
        </div>
      )}
    </>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-1 text-xs font-medium tracking-wide text-faint uppercase">{children}</div>;
}

function ReqView({ req, ancestors }: { req: Req; ancestors: Set<string> }) {
  if (req.kind === "all" || req.kind === "any") {
    return (
      <div className="border-l-2 border-border pl-3">
        <div className="mb-1 text-xs text-faint">{req.kind === "all" ? "all of" : req.count ? `any ${req.count} of` : "one of"}</div>
        <ul className="space-y-1">
          {req.of.map((r, i) => (
            <li key={i}>
              <ReqView req={r} ancestors={ancestors} />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (req.kind === "course") return <CourseRow id={req.course} grade={req.minGrade} concurrent={req.concurrent} ancestors={ancestors} />;
  if (req.kind === "standing")
    return <span className="text-muted">{standingLabel(req.standing, req.orAbove)}</span>;
  return <span className="text-muted italic">{req.text}</span>;
}

function CourseRow({ id, grade, concurrent, ancestors }: { id: string; grade?: string; concurrent?: boolean; ancestors: Set<string> }) {
  const { nodes, startOpen } = useContext(Ctx);
  const node = nodes[id];
  const cycle = ancestors.has(id);
  const expandable = hasReqs(node) && !cycle;
  const [open, setOpen] = useState(startOpen && expandable && ancestors.size < 6);

  return (
    <div>
      <div className="flex items-center gap-2">
        <button
          onClick={() => setOpen((o) => !o)}
          disabled={!expandable}
          aria-label={open ? `Collapse ${id}` : `Expand ${id}`}
          className="grid size-5 place-items-center rounded text-muted enabled:hover:bg-surface-2 disabled:opacity-0"
        >
          <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
        </button>
        <Link href={`/${id}`} className="font-mono text-[0.8rem] whitespace-nowrap hover:text-accent">
          {displayCode(id)}
        </Link>
        <span className={`truncate ${node?.title ? "text-muted" : "text-faint italic"}`}>
          {node?.title ?? "not listed"}
        </span>
        {grade && <span className="text-xs whitespace-nowrap text-faint">{grade} or better</span>}
        {concurrent && <span className="text-xs whitespace-nowrap text-faint">or concurrently</span>}
        {cycle && <span className="text-xs text-faint">(cycle)</span>}
      </div>
      {open && node && (
        <div className="mt-1 ml-2.5 space-y-2 border-l border-dashed border-border py-1 pl-5">
          <NodeReqs node={node} ancestors={new Set([...ancestors, id])} />
        </div>
      )}
    </div>
  );
}
