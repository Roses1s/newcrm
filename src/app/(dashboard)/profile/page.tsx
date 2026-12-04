import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ProfileForms } from "@/components/profile/profile-forms";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/logout");

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-6 pb-6">
        <div>
          <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Профиль</h1>
          <p className="text-sm text-muted-foreground">
            Личные данные и пароль для входа в CRM
          </p>
        </div>
        <ProfileForms user={user} />
      </div>
    </div>
  );
}
