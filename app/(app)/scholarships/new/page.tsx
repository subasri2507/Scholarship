import { requireUser } from "@/lib/auth";
import { Page } from "@/app/ui";
import { ScholarshipForm } from "@/app/scholarship-form";

export default async function New({ searchParams }: { searchParams: Promise<{ track?: string }> }) {
  const user = await requireUser();
  const { track } = await searchParams;
  const t = track === "B" ? "B" : "A";
  if (t === "A" && user.role === "staff") return <Page title="Not allowed"><p>Only management can create college scholarships.</p></Page>;
  return <Page title={t === "A" ? "New college scholarship" : "Add external scholarship"}><ScholarshipForm track={t} /></Page>;
}
