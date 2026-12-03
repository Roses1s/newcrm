import { redirect } from "next/navigation";

// Карточка клиента объединена со страницей лида (/leads/<id>).
// Старый адрес оставлен, чтобы не ломать сохранённые ссылки.
export default function ClientRedirect({ params }: { params: { id: string } }) {
  redirect(`/leads/${encodeURIComponent(params.id)}?from=clients`);
}
