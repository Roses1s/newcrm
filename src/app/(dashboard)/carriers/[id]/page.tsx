import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getCarrier, getCarrierTrips } from "@/lib/carriers-data";
import { CarrierCard } from "@/components/carriers/carrier-card";

export const dynamic = "force-dynamic";

/**
 * Карточка перевозчика (0.17.3): реквизиты, его направления и рейсы (заявки
 * с ним и его ставкой). Справочник общий — карточку видят все.
 */
export default async function CarrierPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const { id } = await paramsPromise;
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  const carrier = await getCarrier(id);
  if (!carrier) notFound();
  const trips = await getCarrierTrips(session, carrier.id);
  return <CarrierCard carrier={carrier} trips={trips} />;
}
