import { PrismaClient, Role, LeadStage } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const STAGES = [
  LeadStage.NEW,
  LeadStage.CALLBACK,
  LeadStage.LPR,
  LeadStage.POTENTIAL,
  LeadStage.LEFT,
  LeadStage.WAITING,
] as const;

async function main() {
  console.log("🌱 Запуск seed-скрипта CRM «Детройд»...");

  // --- Пользователи ---
  const adminPassword = await bcrypt.hash("admin123", 10);
  const manager1Password = await bcrypt.hash("manager123", 10);
  const manager2Password = await bcrypt.hash("manager123", 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@detroid.ru" },
    update: {},
    create: {
      email: "admin@detroid.ru",
      name: "Алексей Администратор",
      passwordHash: adminPassword,
      role: Role.ADMIN,
    },
  });

  const manager1 = await prisma.user.upsert({
    where: { email: "manager1@detroid.ru" },
    update: {},
    create: {
      email: "manager1@detroid.ru",
      name: "Ирина Соколова",
      passwordHash: manager1Password,
      role: Role.MANAGER,
    },
  });

  const manager2 = await prisma.user.upsert({
    where: { email: "manager2@detroid.ru" },
    update: {},
    create: {
      email: "manager2@detroid.ru",
      name: "Дмитрий Орлов",
      passwordHash: manager2Password,
      role: Role.MANAGER,
    },
  });

  console.log("✅ Пользователи созданы (admin, 2 менеджера).");

  // --- Очищаем старые лиды/комментарии перед повторным seed ---
  await prisma.comment.deleteMany();
  await prisma.lead.deleteMany();

  // --- Тестовые лиды ---
  type SeedLead = {
    company: string;
    contactName?: string;
    phone: string;
    dealAmount?: number;
    stage: LeadStage;
    route?: string;
    cargoType?: string;
    budget?: string;
    assignedManagerId: string;
    comments?: { text: string; authorId: string }[];
  };

  const leads: SeedLead[] = [
    {
      company: "ООО «ТрансЛогистик»",
      contactName: "Пётр Иванов",
      phone: "+7 (495) 111-22-33",
      dealAmount: 250000,
      stage: LeadStage.NEW,
      route: "Москва → Казань",
      cargoType: "Палетированный груз",
      budget: "до 300 000 ₽",
      assignedManagerId: manager1.id,
      comments: [
        { text: "Первичный звонок: интересуются регулярные перевозки.", authorId: manager1.id },
      ],
    },
    {
      company: "ИП Кузнецов",
      contactName: "Сергей Кузнецов",
      phone: "+7 (903) 555-12-34",
      dealAmount: 80000,
      stage: LeadStage.NEW,
      route: "СПб → Великий Новгород",
      cargoType: "Сборный груз",
      budget: "от 70 000 ₽",
      assignedManagerId: manager2.id,
    },
    {
      company: "ООО «Сибирь-Авто»",
      contactName: "Ольга Петрова",
      phone: "+7 (383) 222-33-44",
      dealAmount: 420000,
      stage: LeadStage.CALLBACK,
      route: "Новосибирск → Екатеринбург",
      cargoType: "Автозапчасти",
      budget: "договорной",
      assignedManagerId: manager1.id,
      comments: [
        { text: "Не дозвонились, перезвонить во вторник после 14:00.", authorId: manager1.id },
      ],
    },
    {
      company: "ЗАО «АгроТрейд»",
      contactName: "Михаил Сидоров",
      phone: "+7 (846) 777-88-99",
      stage: LeadStage.LPR,
      route: "Самара → Ростов-на-Дону",
      cargoType: "Зерно (навал)",
      budget: "уточняется",
      assignedManagerId: manager2.id,
      comments: [
        { text: "Вышли на ЛПР — коммерческий директор.", authorId: manager2.id },
        { text: "Запросили КП на 5 фур в месяц.", authorId: manager2.id },
      ],
    },
    {
      company: "ООО «ТехноИмпорт»",
      contactName: "Наталья Власова",
      phone: "+7 (495) 333-44-55",
      dealAmount: 1500000,
      stage: LeadStage.POTENTIAL,
      route: "Москва → Владивосток",
      cargoType: "Оборудование",
      budget: "1.5 млн ₽",
      assignedManagerId: manager1.id,
    },
    {
      company: "ИП Гребнев",
      contactName: "Антон Гребнев",
      phone: "+7 (912) 444-55-66",
      dealAmount: 60000,
      stage: LeadStage.LEFT,
      route: "Челябинск → Уфа",
      cargoType: "Мебель",
      assignedManagerId: manager2.id,
      comments: [
        { text: "Клиент уехал к конкуренту — цена выше рынка.", authorId: manager2.id },
      ],
    },
    {
      company: "ООО «ФудМаркет»",
      contactName: "Екатерина Зайцева",
      phone: "+7 (495) 666-77-88",
      dealAmount: 320000,
      stage: LeadStage.WAITING,
      route: "Москва → Нижний Новгород",
      cargoType: "Продукты питания (рефрижератор)",
      budget: "300 000+ ₽",
      assignedManagerId: manager1.id,
      comments: [
        { text: "Ждём заявку на следующую неделю.", authorId: manager1.id },
      ],
    },
    {
      company: "ООО «СтройГрупп»",
      contactName: "Виктор Лебедев",
      phone: "+7 (495) 999-00-11",
      dealAmount: 540000,
      stage: LeadStage.CALLBACK,
      route: "Москва → Калуга",
      cargoType: "Стройматериалы",
      budget: "500 000 ₽",
      assignedManagerId: manager2.id,
    },
  ];

  // Создаём лиды и выставляем позицию внутри каждой колонки
  for (const stage of STAGES) {
    const inStage = leads.filter((l) => l.stage === stage);
    for (let i = 0; i < inStage.length; i++) {
      const l = inStage[i];
      const { comments, ...leadData } = l;
      const created = await prisma.lead.create({
        data: {
          ...leadData,
          position: i,
          comments: comments
            ? { create: comments.map((c) => ({ text: c.text, authorId: c.authorId })) }
            : undefined,
        },
      });
      // комментарии уже созданы через relation; логируем
      void created;
    }
  }

  const totalLeads = await prisma.lead.count();
  const totalComments = await prisma.comment.count();

  console.log(`✅ Создано лидов: ${totalLeads}, комментариев: ${totalComments}`);
  console.log("");
  console.log("🔑 Данные для входа:");
  console.log("   Админ:    admin@detroid.ru / admin123");
  console.log("   Менеджер: manager1@detroid.ru / manager123");
  console.log("   Менеджер: manager2@detroid.ru / manager123");
  console.log("");
  console.log("🎉 Seed завершён.");
}

main()
  .catch((e) => {
    console.error("❌ Ошибка seed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
