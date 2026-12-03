"use client";

import { useMemo, useState } from "react";
import { KeyRound, Pencil, Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ROLE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/utils";
import type { UserRow } from "@/lib/types";
import {
  ActivateDialog,
  DeactivateDialog,
  DeleteUserDialog,
  ResetPasswordDialog,
  UserFormDialog,
} from "./user-dialogs";

type DialogState =
  | { type: "none" }
  | { type: "create" }
  | { type: "edit"; user: UserRow }
  | { type: "password"; user: UserRow }
  | { type: "deactivate"; user: UserRow }
  | { type: "activate"; user: UserRow }
  | { type: "delete"; user: UserRow };

export function UsersManager({
  initialUsers,
  currentUserId,
}: {
  initialUsers: UserRow[];
  currentUserId: string;
}) {
  const [users, setUsers] = useState(initialUsers);
  const [dialog, setDialog] = useState<DialogState>({ type: "none" });
  const [notice, setNotice] = useState<string | null>(null);

  const activeManagers = useMemo(
    () => users.filter((u) => u.role === "MANAGER" && u.isActive),
    [users],
  );

  function close() {
    setDialog({ type: "none" });
  }

  function upsert(user: UserRow) {
    setUsers((prev) => {
      const exists = prev.some((u) => u.id === user.id);
      return exists ? prev.map((u) => (u.id === user.id ? user : u)) : [...prev, user];
    });
  }

  function showNotice(text: string) {
    setNotice(text);
    window.setTimeout(() => setNotice(null), 5000);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Пользователи</h1>
          <p className="text-sm text-muted-foreground">
            Сотрудники с доступом к CRM: роли, пароли, доступ
          </p>
        </div>
        <Button onClick={() => setDialog({ type: "create" })}>
          <Plus className="h-4 w-4" />
          Добавить пользователя
        </Button>
      </div>

      {notice && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Сотрудник</th>
                <th className="px-4 py-3 font-medium">Роль</th>
                <th className="px-4 py-3 font-medium">Статус</th>
                <th className="px-4 py-3 text-right font-medium">Лидов</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Добавлен</th>
                <th className="px-4 py-3 text-right font-medium">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                return (
                  <tr key={u.id} className={u.isActive ? "" : "bg-muted/30 text-muted-foreground"}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">
                        {u.name}
                        {isSelf && (
                          <span className="ml-1.5 text-xs font-normal text-muted-foreground">(вы)</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">{u.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.role === "ADMIN" ? "default" : "secondary"}>
                        {ROLE_LABELS[u.role]}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                          Активен
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                          <span className="h-2 w-2 rounded-full bg-muted-foreground/50" />
                          Отключён
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{u.leadsCount}</td>
                    <td className="hidden px-4 py-3 text-xs lg:table-cell">
                      {formatDate(u.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Редактировать"
                          aria-label="Редактировать"
                          onClick={() => setDialog({ type: "edit", user: u })}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={isSelf ? "Свой пароль меняйте в профиле" : "Задать новый пароль"}
                          aria-label="Задать новый пароль"
                          disabled={isSelf}
                          onClick={() => setDialog({ type: "password", user: u })}
                        >
                          <KeyRound className="h-4 w-4" />
                        </Button>
                        {u.role === "MANAGER" && !isSelf && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Удалить сотрудника"
                            aria-label="Удалить сотрудника"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDialog({ type: "delete", user: u })}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                        {u.isActive ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            title={isSelf ? "Нельзя отключить себя" : "Отключить доступ"}
                            aria-label="Отключить доступ"
                            disabled={isSelf}
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDialog({ type: "deactivate", user: u })}
                          >
                            <PowerOff className="h-4 w-4" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Включить доступ"
                            aria-label="Включить доступ"
                            onClick={() => setDialog({ type: "activate", user: u })}
                          >
                            <Power className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="text-xs text-muted-foreground">
        «Отключить» закрывает вход, но сохраняет учётную запись — доступ можно вернуть.
        «Удалить» (только для менеджеров) убирает сотрудника навсегда: его лиды с заявками
        передаются другому менеджеру, а комментарии остаются с пометкой «(удалён)».
      </p>

      <UserFormDialog
        open={dialog.type === "create" || dialog.type === "edit"}
        user={dialog.type === "edit" ? dialog.user : undefined}
        isSelf={dialog.type === "edit" && dialog.user.id === currentUserId}
        onClose={close}
        onSaved={(user, created) => {
          upsert(user);
          close();
          showNotice(created ? `Пользователь ${user.name} добавлен` : "Изменения сохранены");
        }}
      />

      <ResetPasswordDialog
        user={dialog.type === "password" ? dialog.user : null}
        onClose={close}
        onDone={(user) => {
          close();
          showNotice(`Пароль для ${user.name} изменён. Сообщите его сотруднику.`);
        }}
      />

      <DeactivateDialog
        user={dialog.type === "deactivate" ? dialog.user : null}
        managers={activeManagers}
        onClose={close}
        onDone={(user, transferred, transferredTo) => {
          setUsers((prev) =>
            prev.map((u) => {
              if (u.id === user.id) return user;
              if (transferredTo && u.id === transferredTo) {
                return { ...u, leadsCount: u.leadsCount + transferred };
              }
              return u;
            }),
          );
          close();
          showNotice(
            transferred > 0
              ? `${user.name} отключён. Передано лидов: ${transferred}`
              : `${user.name} отключён`,
          );
        }}
      />

      <DeleteUserDialog
        user={dialog.type === "delete" ? dialog.user : null}
        managers={activeManagers}
        onClose={close}
        onDone={(user, transferred, transferredTo) => {
          setUsers((prev) =>
            prev
              .filter((u) => u.id !== user.id)
              .map((u) =>
                transferredTo && u.id === transferredTo
                  ? { ...u, leadsCount: u.leadsCount + transferred }
                  : u,
              ),
          );
          close();
          showNotice(
            transferred > 0
              ? `${user.name} удалён. Передано лидов: ${transferred}`
              : `${user.name} удалён`,
          );
        }}
      />

      <ActivateDialog
        user={dialog.type === "activate" ? dialog.user : null}
        onClose={close}
        onDone={(user) => {
          upsert(user);
          close();
          showNotice(`${user.name} снова имеет доступ к CRM`);
        }}
      />
    </>
  );
}
