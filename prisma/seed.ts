import { PrismaClient, Role, OrderStatus, OrderStopKind, VatRate } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ensureManagerStages } from "./stages-core";
import { linkStopsToCities, seedCities } from "./cities-seed";

const prisma = new PrismaClient();

// Индексы стандартных этапов (DEFAULT_STAGES в stages-core.ts).
const NEW = 0;
const CALLBACK = 1;
const LPR = 2;
const POTENTIAL = 3;
// «Уехали, ждем заявку» (0.14.2 — один этап вместо двух).
const LEFT = 4;
const WAITING = 4;
const STAGE_COUNT = 5;

async function main() {
  console.log("🌱 Запуск seed-скрипта CRM «Детроид»...");

  // --- Пользователи ---
  // Стоимость — как BCRYPT_COST в src/lib/auth.ts (12).
  const adminPassword = await bcrypt.hash("admin123", 12);
  const manager1Password = await bcrypt.hash("manager123", 12);
  const manager2Password = await bcrypt.hash("manager123", 12);

  await prisma.user.upsert({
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
  await prisma.tag.deleteMany();

  // --- Тестовые лиды ---
  type SeedLead = {
    company: string;
    contactName?: string;
    phone: string;
    /** Индекс стандартного этапа. */
    stage: number;
    assignedManagerId: string;
    comments?: { text: string; authorId: string }[];
  };

  const leads: SeedLead[] = [
    {
      company: "ООО «ТрансЛогистик»",
      contactName: "Пётр Иванов",
      phone: "+7 (495) 111-22-33",
      stage: NEW,
      assignedManagerId: manager1.id,
      comments: [
        { text: "Первичный звонок: интересуются регулярные перевозки.", authorId: manager1.id },
      ],
    },
    {
      company: "ИП Кузнецов",
      contactName: "Сергей Кузнецов",
      phone: "+7 (903) 555-12-34",
      stage: NEW,
      assignedManagerId: manager2.id,
    },
    {
      company: "ООО «Сибирь-Авто»",
      contactName: "Ольга Петрова",
      phone: "+7 (383) 222-33-44",
      stage: CALLBACK,
      assignedManagerId: manager1.id,
      comments: [
        { text: "Не дозвонились, перезвонить во вторник после 14:00.", authorId: manager1.id },
      ],
    },
    {
      company: "ЗАО «АгроТрейд»",
      contactName: "Михаил Сидоров",
      phone: "+7 (846) 777-88-99",
      stage: LPR,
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
      stage: POTENTIAL,
      assignedManagerId: manager1.id,
    },
    {
      company: "ИП Гребнев",
      contactName: "Антон Гребнев",
      phone: "+7 (912) 444-55-66",
      stage: LEFT,
      assignedManagerId: manager2.id,
      comments: [
        { text: "Клиент уехал к конкуренту — цена выше рынка.", authorId: manager2.id },
      ],
    },
    {
      company: "ООО «ФудМаркет»",
      contactName: "Екатерина Зайцева",
      phone: "+7 (495) 666-77-88",
      stage: WAITING,
      assignedManagerId: manager1.id,
      comments: [
        { text: "Ждём заявку на следующую неделю.", authorId: manager1.id },
      ],
    },
    {
      company: "ООО «СтройГрупп»",
      contactName: "Виктор Лебедев",
      phone: "+7 (495) 999-00-11",
      stage: CALLBACK,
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
  for (let stageIndex = 0; stageIndex < STAGE_COUNT; stageIndex++) {
    const inStage = leads.filter((l) => l.stage === stageIndex);
    const counters: Record<string, number> = {};
    for (const l of inStage) {
      const { comments, stage: _stage, ...leadData } = l;
      void _stage;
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

  // --- Реквизиты (ИНН, e-mail, оператор ЭДО, бухгалтер) ---
  const REQUISITES: Record<string, { inn: string; email?: string; edoOperator?: string; accountant?: string }> = {
    "ООО «ТрансЛогистик»": { inn: "7701234567", email: "info@translogistic.ru", edoOperator: "kontur", accountant: "Смирнова О. П." },
    "ООО «ФудМаркет»": { inn: "7812345678", email: "zakaz@foodmarket.ru", edoOperator: "sbis" },
    "ООО «СтройГрупп»": { inn: "5003123456", edoOperator: "astral", accountant: "Козлова Е. В." },
    "ИП Кузнецов": { inn: "502912345678" },
  };
  for (const [company, data] of Object.entries(REQUISITES)) {
    await prisma.lead.updateMany({ where: { company }, data });
  }

  // --- Теги (у каждого менеджера свой набор) ---
  const SEED_TAGS: { name: string; color: string }[] = [
    { name: "Постоянный", color: "emerald" },
    { name: "Срочно", color: "rose" },
    { name: "Тендер", color: "violet" },
    { name: "Рефрижератор", color: "sky" },
    { name: "Опт", color: "amber" },
  ];
  const tagsOf: Record<string, Record<string, string>> = {};
  for (const managerId of [manager1.id, manager2.id]) {
    tagsOf[managerId] = {};
    for (const t of SEED_TAGS) {
      const tag = await prisma.tag.create({ data: { ownerId: managerId, ...t } });
      tagsOf[managerId][t.name] = tag.id;
    }
  }
  const LEAD_TAGS: Record<string, string[]> = {
    "ООО «ТрансЛогистик»": ["Постоянный", "Опт"],
    "ООО «ФудМаркет»": ["Рефрижератор", "Срочно"],
    "ООО «ТехноИмпорт»": ["Тендер"],
    "ООО «СтройГрупп»": ["Постоянный"],
    "ЗАО «АгроТрейд»": ["Опт", "Срочно"],
  };
  for (const [company, names] of Object.entries(LEAD_TAGS)) {
    const lead = await prisma.lead.findFirstOrThrow({
      where: { company },
      select: { id: true, assignedManagerId: true },
    });
    await prisma.leadTag.createMany({
      data: names.map((n) => ({ leadId: lead.id, tagId: tagsOf[lead.assignedManagerId!][n] })),
    });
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
      status: OrderStatus.UNLOADED,
      loading: [{ city: "Москва", street: "ул. Складская, 12", contact: "Игорь, +7 900 100-20-30" }],
      unloading: [{ city: "Казань", street: "ул. Техническая, 3", contact: null }],
      loadingDate: day(-14),
      unloadingDate: day(-13),
      cargo: "Палеты, 33 места",
      weightTons: 18,
      volumeM3: 82,
      vehicleType: "Тент",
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
      status: OrderStatus.LOADED,
      loading: [{ city: "Москва", street: "ул. Складская, 12", contact: "Игорь, +7 900 100-20-30" }],
      // Две точки выгрузки (0.15.0).
      unloading: [
        { city: "Владимир", street: "ул. Промышленная, 5", contact: "Склад, +7 900 200-30-40" },
        { city: "Нижний Новгород", street: "Московское ш., 52", contact: null },
      ],
      loadingDate: day(-1),
      unloadingDate: day(1),
      cargo: "Бытовая техника",
      weightTons: 12,
      volumeM3: 70,
      vehicleType: "Тент",
      clientRate: 92000,
      carrierRate: 74000,
      carrierVat: VatRate.NONE,
      carrierName: "ООО «Магистраль»",
      carrierInn: "7701234567",
      carrierContact: "Олег, +7 (916) 555-12-34",
      carrierEmail: "petrov.trans@mail.ru",
      driverName: "Игорь Смирнов",
      driverPhone: "+7 (903) 222-33-44",
      vehiclePlate: "М456КР 750",
      hasTrailer: true,
      trailerPlate: "ВЕ 4512 50",
    },
    {
      company: "ООО «ФудМаркет»",
      createdById: manager1.id,
      status: OrderStatus.VERIFIED,
      loading: [{ city: "Санкт-Петербург", street: "Пулковское ш., 40", contact: null }],
      unloading: [{ city: "Москва", street: "МКАД 47-й км", contact: null }],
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
      loading: [{ city: "Москва", street: "Варшавское ш., 170", contact: null }],
      unloading: [{ city: "Калуга", street: "ул. Строителей, 8", contact: null }],
      loadingDate: day(5),
      cargo: "Стройматериалы",
      weightTons: 20,
      vehicleType: "Борт",
      clientRate: 65000,
      carrierRate: 52000,
    },
  ];
  for (const { company, loading, unloading, ...data } of orders) {
    await prisma.order.create({
      data: {
        ...data,
        leadId: await leadId(company),
        // Точки маршрута (0.15.0): загрузка и выгрузка по порядку.
        stops: {
          create: [
            ...loading.map((x, position) => ({ ...x, kind: OrderStopKind.LOADING, position })),
            ...unloading.map((x, position) => ({ ...x, kind: OrderStopKind.UNLOADING, position })),
          ],
        },
      },
    });
  }

  // --- Справочник городов (0.18.0): начальный список — только в пустой
  // справочник; точки маршрута с однозначным названием связываются с ним.
  if ((await prisma.city.count()) === 0) await seedCities(prisma);
  await linkStopsToCities(prisma);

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
