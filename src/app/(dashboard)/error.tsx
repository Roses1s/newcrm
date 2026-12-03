"use client";

import { useEffect } from "react";
import { ErrorView } from "@/components/error-view";

// Ошибка внутри раздела CRM: меню и шапка остаются на месте.
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return <ErrorView reset={reset} digest={error.digest} />;
}
