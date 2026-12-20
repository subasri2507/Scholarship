import { bulkAction, lookupAction } from "@/app/actions";
import { Page } from "@/app/ui";

const errors: Record<string, string> = {
  format: "That does not look like a valid roll number.", notfound: "Student not found.", csv: "Upload a CSV with roll numbers in the first column.",
};
export default async function Lookup({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <Page title="Roll number lookup">
      {error && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{errors[error] ?? error}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <form action={lookupAction} className="card space-y-3">
          <h2 className="font-medium">Single student</h2>
          <div><label className="label">Roll number</label><input className="input" name="rollNo" required placeholder="e.g. 21CS001" /></div>
          <button className="btn">Find scholarships</button>
        </form>
        <form action={bulkAction} className="card space-y-3">
          <h2 className="font-medium">Bulk run (CSV)</h2>
          <div><label className="label">CSV file, roll numbers in the first column</label><input className="input" type="file" name="csv" accept=".csv,text/csv" required /></div>
          <button className="btn">Start bulk run</button>
        </form>
      </div>
    </Page>
  );
}
