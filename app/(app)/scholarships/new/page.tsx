import { requireUser } from "@/lib/auth";
import { Page } from "@/app/ui";
import { ScholarshipForm } from "@/app/scholarship-form";

export default async function New({ searchParams }: { searchParams: Promise<{ track?: string; error?: string }> }) {
  const user = await requireUser();
  const { track, error } = await searchParams;
  const t = track === "B" ? "B" : "A";
  if (t === "A" && user.role === "staff") return <Page title="Not allowed"><p>Only management can create college scholarships.</p></Page>;
  return <Page title={t === "A" ? "New college scholarship" : "Add external scholarship"}>{error && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}<ScholarshipForm track={t} /></Page>;
}
