"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { BoardColumn } from "@/lib/types";

/**
 * Удаление этапа. Если в этапе есть лиды — спрашиваем, куда их перенести.
 */
export function DeleteStageDialog({
  column,
  columns,
  leadsCount,
  onConfirm,
  onCancel,
}: {
  column: BoardColumn | null;
  columns: BoardColumn[];
  leadsCount: number;
  /** Возвращает текст ошибки или null при успехе. */
  onConfirm: (column: BoardColumn, targetKey: string | null) => Promise<string | null>;
  onCancel: () => void;
}) {
  return (
    <Dialog open={column !== null} onOpenChange={(o) => !o && onCancel()}>
      {column && (
        <Inner
          key={column.key}
          column={column}
          columns={columns}
          leadsCount={leadsCount}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
    </Dialog>
  );
}

function Inner({
  column,
  columns,
  leadsCount,
  onConfirm,
  onCancel,
}: {
  column: BoardColumn;
  columns: BoardColumn[];
  leadsCount: number;
  onConfirm: (column: BoardColumn, targetKey: string | null) => Promise<string | null>;
  onCancel: () => void;
}) {
  const others = columns.filter((c) => c.key !== column.key);
  const [target, setTarget] = useState(others[0]?.key ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const last = others.length === 0;

  function submit() {
    setError(null);
    startTransition(async () => {
      const err = await onConfirm(column, leadsCount > 0 ? target : null);
      if (err) setError(err);
    });
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Удалить этап «{column.name}»?</DialogTitle>
        <DialogDescription>
          {last
            ? "Это последний этап — его нельзя удалить."
            : leadsCount > 0
              ? `В этапе ${leadsCount} ${plural(leadsCount)}. Выберите, в какой этап их перенести.`
              : "Этап пустой, лиды не затронуты."}
        </DialogDescription>
      </DialogHeader>

      {!last && leadsCount > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="stage-target">Перенести лиды в этап</Label>
          <NativeSelect id="stage-target" value={target} onChange={(e) => setTarget(e.target.value)}>
            {others.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {error && <p className="text-sm font-medium text-destructive">{error}</p>}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Отмена
        </Button>
        <Button type="button" variant="destructive" disabled={pending || last} onClick={submit}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {leadsCount > 0 ? "Перенести и удалить" : "Удалить"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function plural(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "лид";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "лида";
  return "лидов";
}
