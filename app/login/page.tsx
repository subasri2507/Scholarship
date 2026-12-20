import { loginAction } from "../actions";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto mt-24 max-w-sm">
      <form action={loginAction} className="card space-y-3">
        <h1 className="text-lg font-semibold">Scholarship Agent</h1>
        <p className="text-sm text-slate-500">Sign in with your college staff account.</p>
        {error === "locked" && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Too many failed attempts. Try again in 15 minutes.</p>}
        {error && error !== "locked" && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">Invalid email or password.</p>}
        <div><label className="label">Email</label><input className="input" name="email" type="email" required autoComplete="username" /></div>
        <div><label className="label">Password</label><input className="input" name="password" type="password" required autoComplete="current-password" /></div>
        <button className="btn w-full justify-center">Sign in</button>
      </form>
    </main>
  );
}
