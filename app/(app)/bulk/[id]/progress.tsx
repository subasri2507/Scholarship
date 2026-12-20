"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

type Item = { id: number; rollNo: string; status: string; message: string | null; draftId: number | null };

export default function BulkProgress({ id }: { id: number }) {
  const [items, setItems] = useState<Item[]>([]);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stop = false;
    (async () => {
      while (!stop) {
        try {
          const r = await fetch(`/api/bulk/${id}`, { method: "POST" });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = await r.json();
          setItems(j.items); setDone(j.done);
          if (j.done) break;
        } catch (e) { setErr(String(e)); await new Promise((r) => setTimeout(r, 3000)); }
      }
    })();
    return () => { stop = true; };
  }, [id]);
  const n = items.filter((i) => i.status !== "pending" && i.status !== "processing").length;
  return (
    <div className="card space-y-3">
      <p className="text-sm">{n} of {items.length} processed {done ? "- finished." : "..."} {err && <span className="text-rose-600">{err}</span>}</p>
      <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-indigo-600" style={{ width: `${items.length ? (n / items.length) * 100 : 0}%` }} /></div>
      <table className="tbl"><thead><tr><th>Roll no</th><th>Status</th><th>Note</th></tr></thead><tbody>
        {items.map((i) => <tr key={i.id}><td><Link className="text-indigo-700" href={`/student/${encodeURIComponent(i.rollNo)}`}>{i.rollNo}</Link></td><td className={i.status === "processing" ? "text-amber-700" : ""}>{i.status.replace("_", " ")}</td><td>{i.message}</td></tr>)}
      </tbody></table>
      {done && <Link href="/queue" className="btn">Review drafts in the queue</Link>}
    </div>
  );
}
