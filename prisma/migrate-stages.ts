// Перенос данных на «свои этапы у каждого менеджера» (Этап 8).
// Запускается при каждом старте контейнера после `prisma db push`:
// создаёт стандартные этапы менеджерам, у которых их ещё нет, и проставляет
// этап лидам, у которых он не указан (по старому полю stage).
// Повторный запуск безопасен — уже перенесённые данные не меняются.

import { PrismaClient } from "@prisma/client";
import { ensureManagerStages } from "./stages-core";

const prisma = new PrismaClient();

async function main() {
  const owners = await prisma.user.findMany({
    where: { OR: [{ role: "MANAGER" }, { assignedLeads: { some: {} } }] },
    select: { id: true },
  });
  let fixed = 0;
  for (const u of owners) {
    const before = await prisma.lead.count({ where: { assignedManagerId: u.id, stageId: null } });
    await ensureManagerStages(prisma, u.id);
    fixed += before;
  }
  console.log(`Этапы: проверено пользователей — ${owners.length}, перенесено лидов — ${fixed}`);
}

main()
  .catch((e) => {
    console.error("Ошибка переноса этапов:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
