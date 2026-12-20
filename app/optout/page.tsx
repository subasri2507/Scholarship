import { optOutAction } from "../actions";

export default async function OptOut({ searchParams }: { searchParams: Promise<{ r?: string; t?: string; done?: string; bad?: string }> }) {
  const { r, t, done, bad } = await searchParams;
  return (
    <main className="mx-auto mt-24 max-w-md">
      <div className="card space-y-3">
        <h1 className="text-lg font-semibold">Email preferences</h1>
        {done ? <p>You have been unsubscribed. You will not receive further scholarship emails.</p>
          : bad || !r || !t ? <p className="text-rose-700">This link is not valid.</p>
          : <form action={optOutAction} className="space-y-3"><p className="text-sm">Stop receiving scholarship emails from the college?</p>
              <input type="hidden" name="r" value={r} /><input type="hidden" name="t" value={t} /><button className="btn">Unsubscribe</button></form>}
      </div>
    </main>
  );
}
