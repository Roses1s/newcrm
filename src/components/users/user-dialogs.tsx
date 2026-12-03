"use client";

import { useState, useTransition } from "react";
import { Eye, EyeOff, Loader2, RefreshCw } from "lucide-react";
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
import {
  createUser,
  deleteUser,
  resetUserPassword,
  setUserActive,
  updateUser,
} from "@/actions/users";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation";
import type { Role, UserRow } from "@/lib/types";
import { safe } from "@/lib/safe-action";

// ---------------------------------------------------------------------------
// Общие элементы
// ---------------------------------------------------------------------------

function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="text-sm font-medium text-destructive">{error}</p>;
}

/** Случайный пароль без похожих символов (0/O, 1/l/I). */
function generatePassword(length = 12): string {
  const chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, (v) => chars[v % chars.length]).join("");
}

function PasswordInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          minLength={MIN_PASSWORD_LENGTH}
          className="pr-9"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        title="Сгенерировать пароль"
        aria-label="Сгенерировать пароль"
        onClick={() => {
          onChange(generatePassword());
          setVisible(true);
        }}
      >
        <RefreshCw className="h-4 w-4" />
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Создание / редактирование
// ---------------------------------------------------------------------------

export function UserFormDialog({
  open,
  user,
  isSelf,
  onClose,
  onSaved,
}: {
  open: boolean;
  user?: UserRow;
  isSelf: boolean;
  onClose: () => void;
  onSaved: (user: UserRow, created: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <UserFormInner
          key={user?.id ?? "new"}
          user={user}
          isSelf={isSelf}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Dialog>
  );
}

function UserFormInner({
  user,
  isSelf,
  onClose,
  onSaved,
}: {
  user?: UserRow;
  isSelf: boolean;
  onClose: () => void;
  onSaved: (user: UserRow, created: boolean) => void;
}) {
  const isEdit = !!user;
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "MANAGER");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = isEdit
        ? await safe(updateUser)({ id: user!.id, name, email, role })
        : await safe(createUser)({ name, email, role, password });
      if (res.ok) onSaved(res.user, !isEdit);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{isEdit ? "Редактировать пользователя" : "Новый пользователь"}</DialogTitle>
        <DialogDescription>
          {isEdit
            ? "Имя, email для входа и роль сотрудника"
            : "Сотрудник сможет войти в CRM с этим email и паролем"}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="user-name">Имя и фамилия</Label>
          <Input
            id="user-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            minLength={2}
            maxLength={80}
            placeholder="Иван Петров"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="user-email">Email (логин)</Label>
          <Input
            id="user-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="ivan@detroid.ru"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="user-role">Роль</Label>
          <NativeSelect
            id="user-role"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            disabled={isSelf}
          >
            <option value="MANAGER">Менеджер — видит только свои лиды</option>
            <option value="ADMIN">Администратор — полный доступ</option>
          </NativeSelect>
          {isSelf && (
            <p className="text-xs text-muted-foreground">Собственную роль изменить нельзя.</p>
          )}
        </div>

        {!isEdit && (
          <div className="space-y-1.5">
            <Label htmlFor="user-password">Пароль</Label>
            <PasswordInput id="user-password" value={password} onChange={setPassword} />
            <p className="text-xs text-muted-foreground">
              Минимум {MIN_PASSWORD_LENGTH} символов. Сотрудник сможет сменить его в профиле.
            </p>
          </div>
        )}

        <ErrorText error={error} />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {isEdit ? "Сохранить" : "Добавить"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

// ---------------------------------------------------------------------------
// Новый пароль
// ---------------------------------------------------------------------------

export function ResetPasswordDialog({
  user,
  onClose,
  onDone,
}: {
  user: UserRow | null;
  onClose: () => void;
  onDone: (user: UserRow) => void;
}) {
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      {user && <ResetPasswordInner key={user.id} user={user} onClose={onClose} onDone={onDone} />}
    </Dialog>
  );
}

function ResetPasswordInner({
  user,
  onClose,
  onDone,
}: {
  user: UserRow;
  onClose: () => void;
  onDone: (user: UserRow) => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await safe(resetUserPassword)({ id: user.id, password });
      if (res.ok) onDone(user);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Новый пароль</DialogTitle>
        <DialogDescription>
          {user.name} ({user.email}). Текущие входы сотрудника будут завершены.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="reset-password">Новый пароль</Label>
          <PasswordInput id="reset-password" value={password} onChange={setPassword} />
          <p className="text-xs text-muted-foreground">
            Минимум {MIN_PASSWORD_LENGTH} символов. Скопируйте пароль и передайте сотруднику.
          </p>
        </div>
        <ErrorText error={error} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Сохранить пароль
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

// ---------------------------------------------------------------------------
// Отключение (с передачей лидов) / включение
// ---------------------------------------------------------------------------

export function DeactivateDialog({
  user,
  managers,
  onClose,
  onDone,
}: {
  user: UserRow | null;
  managers: UserRow[];
  onClose: () => void;
  onDone: (user: UserRow, transferred: number, transferredTo: string | null) => void;
}) {
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      {user && (
        <DeactivateInner
          key={user.id}
          user={user}
          managers={managers.filter((m) => m.id !== user.id)}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </Dialog>
  );
}

function DeactivateInner({
  user,
  managers,
  onClose,
  onDone,
}: {
  user: UserRow;
  managers: UserRow[];
  onClose: () => void;
  onDone: (user: UserRow, transferred: number, transferredTo: string | null) => void;
}) {
  const hasLeads = user.leadsCount > 0;
  const [transferTo, setTransferTo] = useState<string>(
    hasLeads && managers.length > 0 ? managers[0].id : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    setError(null);
    startTransition(async () => {
      const res = await safe(setUserActive)({
        id: user.id,
        active: false,
        transferToId: hasLeads && transferTo ? transferTo : null,
      });
      if (res.ok) onDone(res.user, res.transferred, hasLeads && transferTo ? transferTo : null);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Отключить доступ?</DialogTitle>
        <DialogDescription>
          {user.name} больше не сможет войти в CRM, текущие входы будут завершены. Данные
          сохранятся, доступ можно вернуть в любой момент.
        </DialogDescription>
      </DialogHeader>

      {hasLeads && (
        <div className="space-y-1.5">
          <Label htmlFor="transfer-to">
            Лиды сотрудника ({user.leadsCount}) вместе с их заявками передать:
          </Label>
          <NativeSelect
            id="transfer-to"
            value={transferTo}
            onChange={(e) => setTransferTo(e.target.value)}
          >
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
            <option value="">Не передавать (оставить за отключённым)</option>
          </NativeSelect>
          {!transferTo && (
            <p className="text-xs text-muted-foreground">
              Лиды останутся на доске администратора, их можно переназначить позже вручную.
            </p>
          )}
        </div>
      )}

      <ErrorText error={error} />

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="button" variant="destructive" onClick={confirm} disabled={pending}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          Отключить
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function ActivateDialog({
  user,
  onClose,
  onDone,
}: {
  user: UserRow | null;
  onClose: () => void;
  onDone: (user: UserRow) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    if (!user) return;
    setError(null);
    startTransition(async () => {
      const res = await safe(setUserActive)({ id: user.id, active: true });
      if (res.ok) onDone(res.user);
      else setError(res.error);
    });
  }

  return (
    <Dialog
      open={!!user}
      onOpenChange={(o) => {
        if (!o) {
          setError(null);
          onClose();
        }
      }}
    >
      {user && (
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Включить доступ?</DialogTitle>
            <DialogDescription>
              {user.name} снова сможет входить в CRM с прежним паролем.
            </DialogDescription>
          </DialogHeader>
          <ErrorText error={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Отмена
            </Button>
            <Button type="button" onClick={confirm} disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Включить
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Удаление менеджера (с обязательной передачей лидов)
// ---------------------------------------------------------------------------

export function DeleteUserDialog({
  user,
  managers,
  onClose,
  onDone,
}: {
  user: UserRow | null;
  managers: UserRow[];
  onClose: () => void;
  onDone: (user: UserRow, transferred: number, transferredTo: string | null) => void;
}) {
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      {user && (
        <DeleteInner
          key={user.id}
          user={user}
          managers={managers.filter((m) => m.id !== user.id)}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </Dialog>
  );
}

function DeleteInner({
  user,
  managers,
  onClose,
  onDone,
}: {
  user: UserRow;
  managers: UserRow[];
  onClose: () => void;
  onDone: (user: UserRow, transferred: number, transferredTo: string | null) => void;
}) {
  const hasLeads = user.leadsCount > 0;
  const [transferTo, setTransferTo] = useState<string>(managers[0]?.id ?? "");
  const [confirmName, setConfirmName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const nameOk = confirmName.trim().toLowerCase() === user.name.trim().toLowerCase();
  const transferOk = !hasLeads || !!transferTo;

  function confirm() {
    if (!nameOk || !transferOk) return;
    setError(null);
    startTransition(async () => {
      const res = await safe(deleteUser)({
        id: user.id,
        transferToId: hasLeads ? transferTo : null,
        confirmName,
      });
      if (res.ok) onDone(user, res.transferred, res.transferToId);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Удалить сотрудника?</DialogTitle>
        <DialogDescription>
          Учётная запись {user.name} будет удалена безвозвратно. Его комментарии и заявки
          останутся в CRM с пометкой «{user.name} (удалён)». Если нужно лишь закрыть доступ —
          используйте «Отключить».
        </DialogDescription>
      </DialogHeader>

      {hasLeads &&
        (managers.length > 0 ? (
          <div className="space-y-1.5">
            <Label htmlFor="delete-transfer-to">
              Лиды сотрудника ({user.leadsCount}) вместе с их заявками передать:
            </Label>
            <NativeSelect
              id="delete-transfer-to"
              value={transferTo}
              onChange={(e) => setTransferTo(e.target.value)}
            >
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <p className="text-sm text-destructive">
            У сотрудника есть лиды ({user.leadsCount}), но нет другого активного менеджера,
            которому их можно передать. Сначала добавьте менеджера.
          </p>
        ))}

      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          confirm();
        }}
      >
        <Label htmlFor="delete-confirm">
          Для подтверждения введите имя: <span className="font-semibold">{user.name}</span>
        </Label>
        <Input
          id="delete-confirm"
          value={confirmName}
          onChange={(e) => setConfirmName(e.target.value)}
          autoComplete="off"
          placeholder={user.name}
        />
      </form>

      <ErrorText error={error} />

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={confirm}
          disabled={pending || !nameOk || !transferOk}
        >
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          Удалить навсегда
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
