import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { UsersManager } from "@/components/users/users-manager";
import type { Role, UserRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  if (session.role !== "ADMIN") redirect("/leads");

  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
      _count: { select: { assignedLeads: true } },
    },
    orderBy: [{ isActive: "desc" }, { role: "asc" }, { name: "asc" }],
  });

  const rows: UserRow[] = users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    isActive: u.isActive,
    leadsCount: u._count.assignedLeads,
    createdAt: u.createdAt.toISOString(),
  }));

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-6 pb-6">
        <UsersManager initialUsers={rows} currentUserId={session.userId} />
      </div>
    </div>
  );
}
