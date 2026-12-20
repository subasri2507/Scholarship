import { getUser } from "@/lib/auth";
import { stepBulk } from "@/lib/service";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  try { return Response.json(await stepBulk(user, Number(id))); }
  catch { return new Response("Forbidden", { status: 403 }); }
}
