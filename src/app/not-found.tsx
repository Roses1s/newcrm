import Link from "next/link";
import { SearchX } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-[1.125rem] bg-primary-soft text-primary">
        <SearchX className="h-8 w-8" />
      </div>
      <div>
        <h1 className="text-xl font-bold tracking-[-0.02em]">Страница не найдена</h1>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Возможно, запись удалили или ссылка устарела.
        </p>
      </div>
      <Link href="/leads" className="text-sm font-medium text-primary hover:underline">
        Перейти к лидам
      </Link>
    </div>
  );
}
