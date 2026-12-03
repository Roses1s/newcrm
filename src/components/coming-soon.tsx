import { Construction } from "lucide-react";

export function ComingSoon({ title }: { title: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-primary-soft text-primary">
        <Construction className="h-8 w-8" />
      </div>
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.025em]">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Раздел в разработке</p>
      </div>
    </div>
  );
}
