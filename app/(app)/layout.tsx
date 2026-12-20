import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { logoutAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const links: [string, string, boolean][] = [
    ["/lookup", "Lookup", true], ["/queue", "Email queue", true], ["/scholarships", "Scholarships", true],
    ["/review", "Review (Track B)", true], ["/applications", "Applications", u.role !== "staff"],
    ["/students/import", "Import students", u.role === "admin"], ["/dashboard", "Dashboard", u.role === "admin"], ["/audit", "Audit log", u.role === "admin"],
    ["/settings", "Settings", u.role === "admin"],
  ];
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
          <span className="font-semibold text-indigo-700">Scholarship Agent</span>
          <nav className="flex flex-wrap gap-3 text-sm">
            {links.filter((l) => l[2]).map(([h, t]) => <Link key={h} href={h} className="text-slate-600 hover:text-indigo-700">{t}</Link>)}
          </nav>
          <form action={logoutAction} className="ml-auto flex items-center gap-2 text-xs text-slate-500">
            {u.name || u.email} ({u.role})<button className="btn-ghost">Sign out</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4">{children}</main>
    </div>
  );
}
