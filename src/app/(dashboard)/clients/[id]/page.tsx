import { redirect } from "next/navigation";

// Карточка клиента объединена со страницей лида (/leads/<id>).
// Старый адрес оставлен, чтобы не ломать сохранённые ссылки.
export default async function ClientRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/leads/${encodeURIComponent(id)}?from=clients`);
}
