import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-3 py-16 text-center">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="text-muted">That course or page doesn’t exist (or isn’t in the current catalog).</p>
      <Link href="/" className="text-accent underline">
        Search courses
      </Link>
    </div>
  );
}
