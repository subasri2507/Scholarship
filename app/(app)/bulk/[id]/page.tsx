import { requireUser } from "@/lib/auth";
import { Page } from "@/app/ui";
import BulkProgress from "./progress";

export default async function Bulk({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  return <Page title={`Bulk run #${id}`}><BulkProgress id={Number(id)} /></Page>;
}
