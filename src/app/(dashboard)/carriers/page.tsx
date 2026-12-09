import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getCarriers, getCarrierTrips } from "@/lib/carriers-data";
import { CarriersView } from "@/components/carriers/carriers-view";
import { CarriersHeader } from "@/components/carriers/carriers-header";
import { DirectionsView } from "@/components/carriers/directions-view";

export const dynamic = "force-dynamic";

/**
 * «Перевозчики» (0.17.2): общий для всех справочник. Новый перевозчик
 * попадает сюда сам при сохранении заявки; добавлять, править и удалять
 * может любой пользователь. Заявки хранят свою копию данных перевозчика.
 * Вкладка «Направления» (0.17.3) — кто откуда и куда ездил и за какую
 * ставку, по заявкам. С 0.19.4 она первая и открывается по умолчанию
 * (`/carriers`, старый `?view=directions` — тоже она), список — `?view=list`.
 */
export default async function CarriersPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  if (searchParams.view === "list") {
    const carriers = await getCarriers();
    return <CarriersView carriers={carriers} />;
  }
  const trips = await getCarrierTrips(session);
  return <DirectionsView trips={trips} header={<CarriersHeader active="directions" />} />;
}
