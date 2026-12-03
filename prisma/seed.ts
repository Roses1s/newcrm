import { PrismaClient, Role, LeadStage, OrderStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ensureManagerStages } from "./stages-core";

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
  console.log("🌱 Запуск seed-скрипта CRM «Детроид»...");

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
  await prisma.order.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.lead.deleteMany();
  // Этапы — после лидов (связь Lead → Stage с ограничением удаления).
  await prisma.stage.deleteMany();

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

  // Этапы менеджеров (у каждого свои; стандартный набор).
  const stagesOf: Record<string, { id: string }[]> = {
    [manager1.id]: await ensureManagerStages(prisma, manager1.id),
    [manager2.id]: await ensureManagerStages(prisma, manager2.id),
  };
  // Приоритеты для наглядности (звёзды на карточках).
  const PRIORITY: Record<string, number> = {
    "ООО «ТрансЛогистик»": 3,
    "ООО «ТехноИмпорт»": 2,
    "ООО «СтройГрупп»": 2,
    "ЗАО «АгроТрейд»": 1,
  };

  // Создаём лиды и выставляем позицию внутри каждой колонки
  for (const stage of STAGES) {
    const inStage = leads.filter((l) => l.stage === stage);
    const stageIndex = STAGES.indexOf(stage);
    const counters: Record<string, number> = {};
    for (const l of inStage) {
      const { comments, stage: _legacy, ...leadData } = l;
      void _legacy;
      const position = (counters[l.assignedManagerId] = (counters[l.assignedManagerId] ?? -1) + 1);
      const created = await prisma.lead.create({
        data: {
          ...leadData,
          stageId: stagesOf[l.assignedManagerId][stageIndex].id,
          priority: PRIORITY[l.company] ?? 0,
          position,
          comments: comments
            ? { create: comments.map((c) => ({ text: c.text, authorId: c.authorId })) }
            : undefined,
        },
      });
      // комментарии уже созданы через relation; логируем
      void created;
    }
  }

  // --- Тестовые заявки (лиды с заявками появятся в разделе «Клиенты») ---
  const day = (offset: number) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offset);
    return d;
  };
  const leadId = async (company: string) =>
    (await prisma.lead.findFirstOrThrow({ where: { company }, select: { id: true } })).id;

  const orders = [
    {
      company: "ООО «ТрансЛогистик»",
      createdById: manager1.id,
      status: OrderStatus.PAID,
      loadingAddress: "Москва, ул. Складская, 12",
      unloadingAddress: "Казань, ул. Техническая, 3",
      loadingDate: day(-14),
      unloadingDate: day(-13),
      cargo: "Палеты, 33 места",
      weightTons: 18,
      volumeM3: 82,
      vehicleType: "Тент 20 т",
      clientRate: 145000,
      carrierRate: 118000,
      carrierName: "ИП Петров А. А.",
      driverName: "Сергей Петров",
      driverPhone: "+7 (916) 555-12-34",
      vehiclePlate: "А123ВС 777",
    },
    {
      company: "ООО «ТрансЛогистик»",
      createdById: manager1.id,
      status: OrderStatus.IN_TRANSIT,
      loadingAddress: "Москва, ул. Складская, 12",
      unloadingAddress: "Нижний Новгород, Московское ш., 52",
      loadingDate: day(-1),
      unloadingDate: day(1),
      cargo: "Бытовая техника",
      weightTons: 12,
      volumeM3: 70,
      vehicleType: "Тент 20 т",
      clientRate: 92000,
      carrierRate: 74000,
      carrierName: "ООО «Магистраль»",
      driverName: "Игорь Смирнов",
      driverPhone: "+7 (903) 222-33-44",
      vehiclePlate: "М456КР 750",
    },
    {
      company: "ООО «ФудМаркет»",
      createdById: manager1.id,
      status: OrderStatus.SEARCHING,
      loadingAddress: "Санкт-Петербург, Пулковское ш., 40",
      unloadingAddress: "Москва, МКАД 47-й км",
      loadingDate: day(2),
      unloadingDate: day(3),
      cargo: "Продукты (+2…+4 °C)",
      weightTons: 15,
      vehicleType: "Рефрижератор",
      clientRate: 120000,
      comment: "Нужен термописец, выгрузка до 18:00",
    },
    {
      company: "ООО «СтройГрупп»",
      createdById: manager2.id,
      status: OrderStatus.NEW,
      loadingAddress: "Москва, Варшавское ш., 170",
      unloadingAddress: "Калуга, ул. Строителей, 8",
      loadingDate: day(5),
      cargo: "Стройматериалы",
      weightTons: 20,
      vehicleType: "Борт",
      clientRate: 65000,
      carrierRate: 52000,
    },
  ];
  for (const { company, ...data } of orders) {
    await prisma.order.create({ data: { ...data, leadId: await leadId(company) } });
  }

  const totalLeads = await prisma.lead.count();
  const totalComments = await prisma.comment.count();
  const totalOrders = await prisma.order.count();

  console.log(`✅ Создано лидов: ${totalLeads}, комментариев: ${totalComments}, заявок: ${totalOrders}`);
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
