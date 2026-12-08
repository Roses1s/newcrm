import { redirect } from "next/navigation";
import { ComingSoon } from "@/components/coming-soon";
import { RefusalReasonsSettings } from "@/components/refusal/refusal-reasons-settings";
import { getSession } from "@/lib/auth";
import { getRefusalReasons } from "@/lib/refusal";

export const dynamic = "force-dynamic";

/** «Настройки»: у Admin — причины отказа (0.19.1); у менеджера — пока пусто. */
export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  if (session.role !== "ADMIN") return <ComingSoon title="Настройки" />;

  const reasons = await getRefusalReasons();
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Настройки</h1>
        <p className="text-sm text-muted-foreground">Списки, которые видят все сотрудники</p>
      </div>
      <RefusalReasonsSettings initial={reasons} />
    </div>
  );
}
