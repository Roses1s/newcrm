"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  Building2,
  CalendarDays,
  Loader2,
  MapPin,
  Package,
  Pencil,
  Trash2,
  Truck,
  User,
  MessageSquare,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { ORDER_STATUSES } from "@/lib/constants";
import { formatDate, formatDay, formatMoney, orderMargin } from "@/lib/utils";
import { deleteOrder, setOrderStatus } from "@/actions/orders";
import type { OrderDTO, OrderStatus } from "@/lib/types";
import { OrderStatusBadge } from "./order-status-badge";
import { safe } from "@/lib/safe-action";

export function OrderDetailsDialog({
  order,
  showClientLink,
  onClose,
  onEdit,
  onChanged,
  onDeleted,
}: {
  order: OrderDTO | null;
  showClientLink: boolean;
  onClose: () => void;
  onEdit: (order: OrderDTO) => void;
  onChanged: (order: OrderDTO) => void;
  onDeleted: (id: string) => void;
}) {
  return (
    <Dialog
      open={!!order}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      {order && (
        <DetailsInner
          key={order.id}
          order={order}
          showClientLink={showClientLink}
          onEdit={onEdit}
          onChanged={onChanged}
          onDeleted={onDeleted}
        />
      )}
    </Dialog>
  );
}

function money(value: number | null): string {
  return value == null ? "—" : `${formatMoney(value)} ₽`;
}

function DetailsInner({
  order,
  showClientLink,
  onEdit,
  onChanged,
  onDeleted,
}: {
  order: OrderDTO;
  showClientLink: boolean;
  onEdit: (order: OrderDTO) => void;
  onChanged: (order: OrderDTO) => void;
  onDeleted: (id: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const margin = orderMargin(order);

  function changeStatus(status: OrderStatus) {
    setError(null);
    startTransition(async () => {
      const res = await safe(setOrderStatus)(order.id, status);
      if (res.ok) onChanged(res.order);
      else setError(res.error);
    });
  }

  function doDelete() {
    setError(null);
    startTransition(async () => {
      const res = await safe(deleteOrder)(order.id);
      if (res.ok) onDeleted(order.id);
      else setError(res.error);
    });
  }

  const cargoParts = [
    order.cargo,
    order.weightTons != null ? `${order.weightTons} т` : null,
    order.volumeM3 != null ? `${order.volumeM3} м³` : null,
  ].filter(Boolean);

  return (
    <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          Заявка №{order.number}
          <OrderStatusBadge status={order.status} />
        </DialogTitle>
        <DialogDescription>
          Создана {formatDate(order.createdAt)} · {order.createdBy.name}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Статус:</span>
          <NativeSelect
            value={order.status}
            disabled={pending}
            onChange={(e) => changeStatus(e.target.value as OrderStatus)}
            className="w-48"
            aria-label="Статус заявки"
          >
            {ORDER_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
          {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="flex gap-1">
          <Button variant="outline" size="sm" onClick={() => onEdit(order)}>
            <Pencil className="mr-1 h-3 w-3" />
            Изменить
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="mr-1 h-3 w-3" />
            Удалить
          </Button>
        </div>
      </div>

      {confirmDelete && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <span>Удалить заявку №{order.number} безвозвратно?</span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
              Отмена
            </Button>
            <Button variant="destructive" size="sm" disabled={pending} onClick={doDelete}>
              {pending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              Удалить
            </Button>
          </div>
        </div>
      )}
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Row icon={Building2} label="Клиент">
          {showClientLink ? (
            <Link href={`/leads/${order.client.id}`} className="text-primary hover:underline">
              {order.client.company}
            </Link>
          ) : (
            order.client.company
          )}
          <div className="text-xs font-normal text-muted-foreground">
            {[order.client.contactName, order.client.phone].filter(Boolean).join(" · ")}
          </div>
        </Row>
        <Row icon={User} label="Ответственный менеджер">
          {order.manager.name}
        </Row>
        <Row icon={MapPin} label="Откуда">
          {order.loadingAddress}
        </Row>
        <Row icon={MapPin} label="Куда">
          {order.unloadingAddress}
        </Row>
        <Row icon={CalendarDays} label="Загрузка → выгрузка">
          {formatDay(order.loadingDate)} → {formatDay(order.unloadingDate)}
        </Row>
        <Row icon={Package} label="Груз">
          {cargoParts.length ? cargoParts.join(" · ") : "—"}
        </Row>
      </div>

      <Separator />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Ставка клиента" value={money(order.clientRate)} />
        <Stat label="Ставка перевозчика" value={money(order.carrierRate)} />
        <Stat
          label="Маржа"
          value={money(margin)}
          className={
            margin == null
              ? ""
              : margin < 0
                ? "text-destructive"
                : "text-emerald-600 dark:text-emerald-400"
          }
        />
      </div>

      <Separator />

      <div className="grid gap-4 sm:grid-cols-2">
        <Row icon={Truck} label="Перевозчик / ТС">
          {[order.carrierName, order.vehicleType, order.vehiclePlate].filter(Boolean).join(" · ") ||
            "—"}
        </Row>
        <Row icon={User} label="Водитель">
          {[order.driverName, order.driverPhone].filter(Boolean).join(" · ") || "—"}
        </Row>
      </div>

      {order.comment && (
        <div className="rounded-md bg-muted/60 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <MessageSquare className="h-3.5 w-3.5" />
            Комментарий
          </div>
          <p className="whitespace-pre-wrap text-sm">{order.comment}</p>
        </div>
      )}
    </DialogContent>
  );
}

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="break-words text-sm font-medium">{children}</div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-base font-semibold ${className ?? ""}`}>{value}</div>
    </div>
  );
}
