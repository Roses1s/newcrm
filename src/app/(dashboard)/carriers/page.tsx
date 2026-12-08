import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getCarriers } from "@/lib/carriers-data";
import { CarriersView } from "@/components/carriers/carriers-view";

export const dynamic = "force-dynamic";

/**
 * «Перевозчики» (0.17.2): общий для всех справочник. Новый перевозчик
 * попадает сюда сам при сохранении заявки; добавлять, править и удалять
 * может любой пользователь. Заявки хранят свою копию данных перевозчика.
 */
export default async function CarriersPage() {
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  const carriers = await getCarriers();
  return <CarriersView carriers={carriers} />;
}
