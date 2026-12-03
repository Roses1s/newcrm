"use client";

import { useRouter } from "next/navigation";
import { Label } from "@/components/ui/label";

export function ManagerFilter({
  managers,
  selectedId,
}: {
  managers: { id: string; name: string }[];
  selectedId: string | null;
}) {
  const router = useRouter();

  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="manager-filter" className="text-sm">
        Менеджер:
      </Label>
      <select
        id="manager-filter"
        value={selectedId ?? "all"}
        onChange={(e) => {
          const value = e.target.value;
          router.push(value === "all" ? "/leads" : `/leads?manager=${value}`);
        }}
        className="h-9 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <option value="all">Все менеджеры</option>
        {managers.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
    </div>
  );
}
