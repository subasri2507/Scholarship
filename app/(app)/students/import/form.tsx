"use client";
import { useActionState } from "react";
import { importStudentsAction, type ImportState } from "@/app/import-action";

export default function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importStudentsAction, null);
  return (
    <div className="space-y-3">
      <form action={action} className="card space-y-3">
        <div><label className="label">Student list (.csv, or a Word .docx with the list in a table)</label>
          <input className="input" type="file" name="file" accept=".csv,.docx" required /></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="allConsent" className="mt-1" />
          <span>Mark every student in this file as having consented to receive emails. Tick only if the college already holds their consent. Leave unticked to use the file's consent column; without one, new students stay as <b>no consent</b>.</span></label>
        <button className="btn" disabled={pending}>{pending ? "Importing..." : "Import students"}</button>
      </form>
      {state && (
        <div className={`card text-sm ${state.ok ? "border-emerald-300" : "border-rose-300"}`}>
          <p className={state.ok ? "font-medium text-emerald-800" : "font-medium text-rose-700"}>{state.message}</p>
          {!!state.unknownColumns?.length && <p className="mt-1 text-slate-500">Ignored columns: {state.unknownColumns.join(", ")}</p>}
          {!!state.errors?.length && (
            <ul className="mt-2 list-disc pl-5 text-rose-700">
              {state.errors.map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
