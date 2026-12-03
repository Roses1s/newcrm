"use client";

import { useRouter } from "next/navigation";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { ManagerOption } from "@/lib/types";

export function ManagerFilter({
  managers,
  selectedId,
}: {
  managers: ManagerOption[];
  selectedId: string | null;
}) {
  const router = useRouter();

  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="manager-filter" className="text-sm">
        Менеджер:
      </Label>
      <NativeSelect
        id="manager-filter"
        value={selectedId ?? "all"}
        onChange={(e) => {
          const value = e.target.value;
          router.push(value === "all" ? "/leads" : `/leads?manager=${value}`);
        }}
        className="w-auto"
      >
        <option value="all">Все менеджеры</option>
        {managers.map((m) => (
          <option key={m.id} value={m.id}>
            {m.isActive ? m.name : `${m.name} (отключён)`}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
