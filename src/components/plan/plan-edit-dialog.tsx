"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { setManagerPlan } from "@/actions/plans";
import { monthLabel } from "@/lib/monthly-stats";
import { DEFAULT_PLAN, parsePlanAmount } from "@/lib/plan-core";
import { safe } from "@/lib/safe-action";
import { formatMoney } from "@/lib/utils";

/**
 * Окно «План менеджера» (0.19.2, только Admin): сумма по марже действует с
 * выбранного месяца и дальше, пока её не поменяют.
 */
export function PlanEditDialog({
  managerId,
  managerName,
  month,
  months,
  current,
  onClose,
}: {
  managerId: string;
  managerName: string;
  /** Месяц по умолчанию — выбранный в «Периоде». */
  month: string;
  months: string[];
  current: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [fromMonth, setFromMonth] = useState(month);
  const [amount, setAmount] = useState(String(current));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(value: string | null) {
    setError(null);
    if (value !== null && parsePlanAmount(value) === null) {
      setError("Введите сумму плана — число от 0");
      return;
    }
    startTransition(async () => {
      const res = await safe(setManagerPlan)({ managerId, fromMonth, amount: value });
      if (!res.ok) {
        setError(res.error ?? "Не удалось сохранить план");
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm" data-plan-dialog>
        <DialogHeader>
          <DialogTitle>План менеджера</DialogTitle>
          <DialogDescription>
            {managerName}: план по марже. Действует с выбранного месяца и дальше, пока его не поменяют.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(amount);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="plan-month">С месяца</Label>
            <NativeSelect id="plan-month" value={fromMonth} onChange={(e) => setFromMonth(e.target.value)}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="plan-amount">Сумма, ₽</Label>
            <Input
              id="plan-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
              placeholder={String(DEFAULT_PLAN)}
            />
          </div>
          {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <Button type="button" variant="outline" disabled={pending} onClick={() => save(null)} data-plan-reset>
              Вернуть стандарт {formatMoney(DEFAULT_PLAN)}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Отмена
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                Сохранить
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
