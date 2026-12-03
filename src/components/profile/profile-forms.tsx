"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { changePassword, updateProfile } from "@/actions/profile";
import { ROLE_LABELS } from "@/lib/constants";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation";
import type { SessionUser } from "@/lib/types";
import { safe } from "@/lib/safe-action";

export function ProfileForms({ user }: { user: SessionUser }) {
  return (
    <>
      <ProfileInfoCard user={user} />
      <PasswordCard />
    </>
  );
}

function ProfileInfoCard({ user }: { user: SessionUser }) {
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const res = await safe(updateProfile)({ name });
      if (res.ok) {
        setSaved(true);
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Личные данные</CardTitle>
        <CardDescription>
          Имя отображается в шапке, на карточках лидов и в комментариях
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="profile-email">Email (логин)</Label>
              <Input id="profile-email" value={user.email} disabled />
            </div>
            <div className="space-y-1.5">
              <Label>Роль</Label>
              <div className="flex h-9 items-center">
                <Badge variant={user.role === "ADMIN" ? "default" : "secondary"}>
                  {ROLE_LABELS[user.role]}
                </Badge>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="profile-name">Имя</Label>
            <Input
              id="profile-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSaved(false);
              }}
              required
              minLength={2}
              maxLength={80}
            />
          </div>

          <p className="text-xs text-muted-foreground">
            Email и роль меняет администратор.
          </p>

          <FormStatus error={error} success={saved ? "Изменения сохранены" : null} />

          <Button type="submit" disabled={pending || name.trim() === user.name}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Сохранить
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (next.length < MIN_PASSWORD_LENGTH) {
      setError(`Новый пароль должен быть не короче ${MIN_PASSWORD_LENGTH} символов`);
      return;
    }
    if (next !== confirm) {
      setError("Пароли не совпадают");
      return;
    }

    startTransition(async () => {
      const res = await safe(changePassword)({ currentPassword: current, newPassword: next });
      if (res.ok) {
        setSuccess(true);
        setCurrent("");
        setNext("");
        setConfirm("");
      } else {
        setError(res.error);
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Смена пароля</CardTitle>
        <CardDescription>
          После смены пароля вход на других устройствах будет завершён
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pwd-current">Текущий пароль</Label>
            <Input
              id="pwd-current"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pwd-new">Новый пароль</Label>
              <Input
                id="pwd-new"
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                required
                minLength={MIN_PASSWORD_LENGTH}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pwd-confirm">Повторите новый пароль</Label>
              <Input
                id="pwd-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Минимум {MIN_PASSWORD_LENGTH} символов.
          </p>

          <FormStatus error={error} success={success ? "Пароль изменён" : null} />

          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Изменить пароль
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function FormStatus({
  error,
  success,
}: {
  error: string | null;
  success: string | null;
}) {
  if (error) {
    return <p className="text-sm font-medium text-destructive">{error}</p>;
  }
  if (success) {
    return (
      <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="h-4 w-4" />
        {success}
      </p>
    );
  }
  return null;
}
