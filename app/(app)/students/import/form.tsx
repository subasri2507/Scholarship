"use client";
import { startTransition, useActionState } from "react";
import { importStudentsAction, type ImportState } from "@/app/import-action";

export default function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importStudentsAction, null);

  // Submit manually so the chosen file stays in the input between "Preview" and "Import".
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(fd));
  }

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="card space-y-3">
        <div><label className="label">Student list (.csv, or a Word .docx with the list in a table)</label>
          <input className="input" type="file" name="file" accept=".csv,.docx" required /></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="allConsent" className="mt-1" />
          <span>For <b>new</b> students with no consent value in the file, record consent as given. Only tick if the college already holds their consent. An explicit yes/no in the file always wins, and existing students are never changed by this box.</span></label>
        <div className="flex gap-2">
          <button name="intent" value="preview" className="btn-ghost" disabled={pending}>{pending ? "Working..." : "1. Preview"}</button>
          <button name="intent" value="import" className="btn" disabled={pending}>2. Import</button>
        </div>
      </form>
      {state && (
        <div className={`card space-y-2 text-sm ${state.ok ? "border-emerald-300" : "border-rose-300"}`}>
          <p className={state.ok ? "font-medium text-emerald-800" : "font-medium text-rose-700"}>{state.message}</p>
          {state.mode === "preview" && (
            <div className="space-y-2">
              <p>Columns read: {state.mappedColumns?.map((c) => `${c.header} → ${c.field}`).join(" · ")}</p>
              <p>Fields that will be updated for existing students: <b>{state.fieldsInFile?.length ? state.fieldsInFile.join(", ") : "only the required columns"}</b>. Empty cells keep the stored value. Consent changes: <b>{state.consentChanges}</b>.</p>
              {!!state.sample?.length && (
                <div className="overflow-x-auto"><table className="tbl"><thead><tr>{Object.keys(state.sample[0]).map((k) => <th key={k}>{k}</th>)}</tr></thead>
                  <tbody>{state.sample.map((r, i) => <tr key={i}>{Object.keys(state.sample![0]).map((k) => <td key={k}>{String(r[k] ?? "")}</td>)}</tr>)}</tbody></table></div>
              )}
              <p className="text-slate-500">Looks right? Click <b>2. Import</b>.</p>
            </div>
          )}
          {!!state.unknownColumns?.length && <p className="text-slate-500">Ignored columns: {state.unknownColumns.join(", ")}</p>}
          {!!state.warnings?.length && (
            <div><p className="font-medium text-amber-800">Warnings</p><ul className="list-disc pl-5 text-amber-800">{state.warnings.map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}</ul></div>
          )}
          {!!state.errors?.length && (
            <div><p className="font-medium text-rose-700">Skipped rows</p><ul className="list-disc pl-5 text-rose-700">{state.errors.map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}</ul></div>
          )}
        </div>
      )}
    </div>
  );
}
