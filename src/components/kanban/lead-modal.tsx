"use client";

import { useState, useTransition } from "react";
import {
  Send,
  Phone,
  Route,
  Package,
  Wallet,
  User,
  Pencil,
  Trash2,
  Loader2,
  ClipboardList,
  Plus,
  ExternalLink,
} from "lucide-react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { getStageMeta } from "@/lib/constants";
import { formatDate, formatMoney } from "@/lib/utils";
import { addComment, deleteLead } from "@/actions/leads";
import { OrderFormDialog } from "@/components/orders/order-form-dialog";
import type { CommentDTO, LeadDTO, LeadOption, OrderDTO } from "@/lib/types";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-sm font-medium">{value || "—"}</div>
      </div>
    </div>
  );
}

function LeadModalContent({
  lead,
  onClose,
  onEdit,
  onDeleted,
  onOrderCreated,
}: {
  lead: LeadDTO;
  onClose: () => void;
  onEdit: (lead: LeadDTO) => void;
  onDeleted: (id: string) => void;
  onOrderCreated: (leadId: string) => void;
}) {
  const [comments, setComments] = useState<CommentDTO[]>(lead.comments);
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<OrderDTO | null>(null);

  const stage = getStageMeta(lead.stage);
  const leadOption: LeadOption = {
    id: lead.id,
    company: lead.company,
    contactName: lead.contactName,
    phone: lead.phone,
    route: lead.route,
    cargoType: lead.cargoType,
    managerName: lead.assignedManager.name,
  };

  function handleOrderSaved(order: OrderDTO) {
    setOrderFormOpen(false);
    setCreatedOrder(order);
    onOrderCreated(lead.id);
  }

  function doDelete() {
    startTransition(async () => {
      const res = await deleteLead(lead.id);
      if (res.ok) onDeleted(lead.id);
      else setError(res.error ?? "Не удалось удалить лида");
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText("");
    setError(null);
    startTransition(async () => {
      const res = await addComment(lead.id, body);
      if (res.ok && res.comment) {
        setComments((prev) => [...prev, res.comment as CommentDTO]);
      } else {
        setError(res.error ?? "Не удалось добавить комментарий");
      }
    });
  }

  return (
    <DialogContent className="max-w-3xl">
      <DialogHeader>
        <DialogTitle>{lead.company}</DialogTitle>
        <DialogDescription>{lead.contactName ?? "Контакт не указан"}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 md:grid-cols-5">
        {/* Левая часть (60%): детальная информация */}
        <div className="space-y-3 md:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <div
              className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-xs font-medium"
            >
              <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
              {stage.label}
            </div>
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onEdit(lead)}
              >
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

          {confirmDelete && lead.ordersCount > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
              <span>
                У лида есть заявки ({lead.ordersCount}) — удалить его нельзя. Сначала удалите
                заявки.
              </span>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                Понятно
              </Button>
            </div>
          )}

          {confirmDelete && lead.ordersCount === 0 && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
              <span>Удалить лида безвозвратно?</span>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  Отмена
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={pending}
                  onClick={doDelete}
                >
                  {pending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                  Удалить
                </Button>
              </div>
            </div>
          )}

          <DetailRow icon={User} label="Название / ФИО" value={lead.company} />
          <DetailRow
            icon={Phone}
            label="Контакты"
            value={
              <span>
                {lead.contactName ? `${lead.contactName} · ` : ""}
                {lead.phone}
              </span>
            }
          />
          <DetailRow icon={Route} label="Маршрут" value={lead.route} />
          <DetailRow icon={Package} label="Тип груза" value={lead.cargoType} />
          <DetailRow icon={Wallet} label="Бюджет" value={lead.budget} />
          {lead.dealAmount != null && (
            <DetailRow
              icon={Wallet}
              label="Сумма сделки"
              value={`${formatMoney(lead.dealAmount)} ₽`}
            />
          )}

          {/* Заявки по лиду */}
          <div className="rounded-lg border bg-muted/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <ClipboardList className="h-4 w-4 text-muted-foreground" />
                Заявок: {lead.ordersCount}
              </div>
              <div className="flex flex-wrap gap-1">
                {lead.ordersCount > 0 && (
                  <Button variant="ghost" size="sm" asChild>
                    <Link href={`/clients/${lead.id}`}>
                      <ExternalLink className="mr-1 h-3 w-3" />
                      Карточка клиента
                    </Link>
                  </Button>
                )}
                <Button size="sm" onClick={() => setOrderFormOpen(true)}>
                  <Plus className="mr-1 h-3 w-3" />
                  Создать заявку
                </Button>
              </div>
            </div>
            {createdOrder && (
              <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">
                Заявка №{createdOrder.number} создана.{" "}
                <Link href={`/orders?open=${createdOrder.id}`} className="font-medium underline">
                  Открыть в «Заявках»
                </Link>
              </p>
            )}
          </div>

          <Separator />
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Avatar className="h-6 w-6">
              <AvatarFallback className="text-[10px]">
                {getInitials(lead.assignedManager.name)}
              </AvatarFallback>
            </Avatar>
            Ответственный: {lead.assignedManager.name}
          </div>
        </div>

        {/* Правая часть (40%): Chatter */}
        <div className="flex flex-col rounded-lg border md:col-span-2 md:border-l-0 md:pl-4">
          <div className="px-1 pb-2 text-sm font-semibold">История / Чаттер</div>
          <div className="flex-1 space-y-3 overflow-y-auto px-1" style={{ maxHeight: 320 }}>
            {comments.length === 0 && (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Пока нет комментариев
              </p>
            )}
            {comments.map((c) => (
              <div key={c.id} className="rounded-md bg-muted/60 p-2.5">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium">{c.author.name}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {formatDate(c.createdAt)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-sm">{c.text}</p>
              </div>
            ))}
          </div>

          <form onSubmit={submit} className="mt-2 flex items-center gap-2 border-t pt-3">
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Добавить комментарий…"
              disabled={pending}
            />
            <Button type="submit" size="icon" disabled={pending} aria-label="Отправить">
              <Send className="h-4 w-4" />
            </Button>
          </form>
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
        </div>
      </div>

      <OrderFormDialog
        open={orderFormOpen}
        mode="create"
        lead={leadOption}
        onSaved={handleOrderSaved}
        onCancel={() => setOrderFormOpen(false)}
      />
    </DialogContent>
  );
}

export function LeadModal({
  lead,
  onClose,
  onEdit,
  onDeleted,
  onOrderCreated,
}: {
  lead: LeadDTO | null;
  onClose: () => void;
  onEdit: (lead: LeadDTO) => void;
  onDeleted: (id: string) => void;
  onOrderCreated: (leadId: string) => void;
}) {
  return (
    <Dialog
      open={!!lead}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {lead && (
        <LeadModalContent
          key={lead.id}
          lead={lead}
          onClose={onClose}
          onEdit={onEdit}
          onDeleted={onDeleted}
          onOrderCreated={onOrderCreated}
        />
      )}
    </Dialog>
  );
}
