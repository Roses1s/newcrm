import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getCitiesScreen } from "@/lib/cities-data";
import { CitiesView, type CitiesTab } from "@/components/cities/cities-view";

export const dynamic = "force-dynamic";

/**
 * «Города» (0.18.1), для всех: написания из заявок не из справочника
 * (объединить с городом справочника или добавить своим местом), города в
 * заявках и весь справочник. Вкладка — `?view=used|all`, по умолчанию —
 * «Не из справочника».
 */
export default async function CitiesPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  const tab: CitiesTab = searchParams.view === "used" || searchParams.view === "all" ? searchParams.view : "manual";
  const data = await getCitiesScreen(session);
  return <CitiesView tab={tab} {...data} />;
}
