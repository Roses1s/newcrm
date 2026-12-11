// Доменные типы приложения.
// Используются слоем UI и прослойкой данных, чтобы код type-check'ился
// независимо от сгенерированных типов Prisma (актуально при локальной сборке
// без загруженного движка Prisma).

export type Role = "ADMIN" | "MANAGER";

/** Этап воронки (колонка). У каждого менеджера свой набор. */
export interface StageDTO {
  id: string;
  name: string;
  /** Ключ цвета (см. STAGE_COLORS). */
  color: string;
  position: number;
  ownerId: string;
}

/**
 * Колонка доски. На доске одного менеджера — его этап (stageId задан);
 * на общей доске администратора — этапы разных менеджеров с одинаковым
 * названием, объединённые в одну колонку (stageId = null).
 */
export interface BoardColumn {
  key: string;
  stageId: string | null;
  name: string;
  color: string;
}

/** Краткие сведения об этапе лида. */
export interface LeadStageInfo {
  id: string;
  name: string;
  color: string;
}

/** Статус заявки (0.13): Новая → Проверена и подписана → Машина загрузилась → Машина выгрузилась. */
export type OrderStatus = "NEW" | "VERIFIED" | "LOADED" | "UNLOADED";

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarUrl: string | null;
}

/** Тег лида. color — ключ палитры этапов (STAGE_COLORS). */
export interface TagDTO {
  id: string;
  name: string;
  color: string;
}

export interface LeadDTO {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  /** Этап; null — лид в отказе (0.19.1). */
  stage: LeadStageInfo | null;
  position: number;
  /** Приоритет 0–3 (звёзды). */
  priority: number;
  /** Дата следующего звонка «YYYY-MM-DD» или null. */
  nextCallDate: string | null;
  /** Реквизиты (0.12.1): ИНН, e-mail, оператор ЭДО (ключ), бухгалтер. */
  inn: string | null;
  email: string | null;
  edoOperator: string | null;
  accountant: string | null;
  /** Аватар компании (0.14.2) — адрес картинки или null. */
  logoUrl: string | null;
  /** Ответственный; null — лид в отказе (0.19.1). */
  assignedManager: UserSummary | null;
  /** Отказ (0.19.1): причина, комментарий, кто и когда; null — не в отказе. */
  refusal: RefusalInfo | null;
  /** Теги лида (из набора ответственного менеджера). */
  tags: TagDTO[];
  /** Количество заявок по лиду. */
  ordersCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Лид на доске: с этапом и менеджером (лиды в отказе на доску не попадают). */
export type BoardLeadDTO = LeadDTO & { stage: LeadStageInfo; assignedManager: UserSummary };

/** Лид на доске? (не в отказе) */
export function isBoardLead(lead: LeadDTO): lead is BoardLeadDTO {
  return lead.stage !== null && lead.assignedManager !== null;
}

/** Отказ лида (0.19.1). */
export interface RefusalInfo {
  reason: string;
  comment: string | null;
  byName: string | null;
  /** ISO-время отказа. */
  at: string;
}

/** Причина отказа (0.19.1); список ведёт Admin. */
export interface RefusalReasonDTO {
  id: string;
  name: string;
  /** Без комментария нельзя («Другое»). */
  requireComment: boolean;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarUrl: string | null;
}

/** Блок «План» в боковом меню (0.19.2). */
export interface SidebarPlan {
  /** own — свой план менеджера; team — план команды (у Admin). */
  scope: "own" | "team";
  /** «YYYY-MM» */
  month: string;
  plan: number;
  /** Маржа месяца. */
  fact: number;
  /** Сколько менеджеров в плане команды (у own — 1). */
  managers: number;
}

export interface CreateLeadInput {
  company: string;
  contactName?: string | null;
  phone: string;
  /** ИНН — 10 или 12 цифр (необязательно). */
  inn?: string | null;
  /** E-mail (необязательно, с 0.14.4). */
  email?: string | null;
  /** Этап (из этапов ответственного менеджера); пусто — первый этап. */
  stageId?: string | null;
  /** Приоритет 0–3. */
  priority?: number;
  /** Дата следующего звонка «YYYY-MM-DD» (пусто — не задана). */
  nextCallDate?: string | null;
  /** Только для Admin — кому назначить лида. */
  assignedManagerId?: string;
  /** Необязательный первый комментарий (Chatter). */
  comment?: string;
}

/**
 * Изменение лида: передаются только изменяемые поля
 * (не переданные — остаются как были).
 */
export interface UpdateLeadInput {
  id: string;
  company?: string;
  contactName?: string | null;
  phone?: string;
  stageId?: string;
  priority?: number;
  nextCallDate?: string | null;
  inn?: string | null;
  email?: string | null;
  edoOperator?: string | null;
  accountant?: string | null;
  /** Передача другому менеджеру (админ или ответственный; этап и теги подбираются у нового). */
  assignedManagerId?: string;
}

/** Менеджер в списках выбора (фильтр доски, форма лида). */
export interface ManagerOption {
  id: string;
  name: string;
  isActive: boolean;
}

/** Строка таблицы «Пользователи» (только для Admin). */
export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  leadsCount: number;
  createdAt: string; // ISO
}

/** Результат серверного действия. */
export type ActionResult = { ok: true } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Заявки и клиенты
// ---------------------------------------------------------------------------

/** Клиент заявки (лид, из которого она создана). */
export interface OrderClient {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
}

export interface OrderDTO {
  id: string;
  number: number;
  status: OrderStatus;
  client: OrderClient;
  /** Менеджер клиента; null — клиент в отказе (0.19.1, заявки видит только Admin). */
  manager: { id: string; name: string } | null;
  /** id = null — автор удалён. */
  createdBy: { id: string | null; name: string };
  /** Точки загрузки и выгрузки по порядку (с 0.15.0); в каждой — хотя бы одна. */
  loadingStops: OrderStopDTO[];
  unloadingStops: OrderStopDTO[];
  /** Дата в формате YYYY-MM-DD */
  loadingDate: string | null;
  unloadingDate: string | null;
  cargo: string | null;
  weightTons: number | null;
  volumeM3: number | null;
  vehicleType: string | null;
  clientRate: number | null;
  carrierRate: number | null;
  clientVat: VatRate;
  carrierVat: VatRate;
  carrierName: string | null;
  carrierInn: string | null;
  carrierContact: string | null;
  /** E-mail перевозчика (0.15.4). */
  carrierEmail: string | null;
  hasTrailer: boolean;
  trailerPlate: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehiclePlate: string | null;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Вид точки маршрута: загрузка или выгрузка (с 0.15.0). */
export type OrderStopKind = "LOADING" | "UNLOADING";

/** Точка маршрута заявки: город, улица, ответственный (имя и телефон). */
export interface OrderStopDTO {
  id: string;
  kind: OrderStopKind;
  city: string | null;
  /** Город справочника (0.18.0) и его регион; null — «не из справочника». */
  cityId: string | null;
  cityRegion: string | null;
  street: string | null;
  contact: string | null;
}

/**
 * Поля точки маршрута (создание заявки и правка точки). `cityId` — город,
 * выбранный из подсказок (0.18.0); без него сервер сам связывает город со
 * справочником, если название однозначное. `cityId` передаётся только вместе
 * с `city`.
 */
export interface OrderStopInput {
  city: string | null;
  cityId?: string | null;
  street?: string | null;
  contact?: string | null;
}

/** Правка точки маршрута на странице заявки: только изменённые поля. */
export type OrderStopPatch = Partial<OrderStopInput>;

/** Налог в ставке заявки (с 0.13.1). */
export type VatRate = "VAT22" | "VAT10" | "VAT7" | "VAT5" | "VAT0" | "NONE";

/** Поля формы заявки (создание и редактирование). */
export interface OrderInput {
  /** Номер заявки — только при создании; пусто — следующий по порядку (0.14). */
  number?: number | null;
  /**
   * Дата создания — только при создании (0.15.1): «YYYY-MM-DD» по времени CRM, не
   * позже сегодня; пусто — сегодня. На странице заявки — setOrderCreatedAt.
   */
  createdAt?: string | null;
  /**
   * Время «Даты заявки» «ЧЧ:ММ» по времени CRM (0.19.14) — только при создании,
   * по желанию; не позже текущего момента. Пусто — текущее время суток.
   */
  createdTime?: string | null;
  status: OrderStatus;
  /**
   * Точки маршрута — только при создании (0.15.0): у первой точки загрузки и
   * выгрузки город обязателен. На странице заявки точки правятся отдельными
   * действиями (addOrderStop, updateOrderStop, deleteOrderStop).
   */
  loadingStops?: OrderStopInput[];
  unloadingStops?: OrderStopInput[];
  loadingDate: string | null;
  unloadingDate: string | null;
  cargo: string | null;
  weightTons: number | null;
  volumeM3: number | null;
  vehicleType: string | null;
  clientRate: number | null;
  carrierRate: number | null;
  /** Не передан — остаётся прежним (при создании — НДС 22%). */
  clientVat?: VatRate;
  carrierVat?: VatRate;
  carrierName: string | null;
  carrierInn?: string | null;
  carrierContact?: string | null;
  /** 0.15.4. Не передано — не меняется; пусто — очистить. */
  carrierEmail?: string | null;
  /** 0.14.1. Не передано — не меняется. */
  hasTrailer?: boolean;
  trailerPlate?: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehiclePlate: string | null;
  comment: string | null;
}

/**
 * Правка заявки на её странице (0.14.5): только изменённые поля. Остальные
 * поля в БД не трогаются — правки разных полей (и смена статуса) не
 * перетирают друг друга. Статус меняется через setOrderStatus, номер — через
 * setOrderNumber.
 */
export type OrderPatch = Partial<Omit<OrderInput, "status" | "number" | "createdAt" | "createdTime" | "loadingStops" | "unloadingStops">>;

/** Лид в списке выбора при создании заявки. */
export interface LeadOption {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  managerName: string;
}

/**
 * Строка раздела «Клиенты» — все лиды CRM.
 * Для чужих клиентов (canOpen = false) сервер отдаёт только название, этап и
 * ответственного менеджера: контакты и финансы обнулены и в браузер не попадают.
 */
/** Строка страницы «Звонки» (0.17.0): лид с запланированным звонком. */
export interface CallRow {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  priority: number;
  /** Дата следующего звонка «YYYY-MM-DD». */
  nextCallDate: string;
  stage: LeadStageInfo;
  logoUrl: string | null;
  manager: { id: string; name: string };
}

export interface ClientRow {
  id: string;
  company: string;
  /** Аватар компании (виден всем — как и название). */
  logoUrl: string | null;
  /** Этап; null — в отказе. */
  stage: LeadStageInfo | null;
  /** Менеджер; null — в отказе (0.19.1). */
  manager: { id: string; name: string } | null;
  /** Отказ (0.19.1): лента «ПРОИГРЫШ», причина. Карточку может открыть любой. */
  refusal: { reason: string; at: string } | null;
  /** Свой клиент (или пользователь — Admin), или клиент в отказе: можно открыть карточку. */
  canOpen: boolean;
  /** Контактное лицо — видно всем, и у чужого клиента (0.16.2). */
  contactName: string | null;
  /** Телефон — виден всем (0.16.3). */
  phone: string | null;
  /** ИНН (10 или 12 цифр) — виден всем (0.16.2). */
  inn: string | null;
  /** Теги клиента (теги его менеджера) — видны всем (0.16.2). */
  tags: TagDTO[];
  ordersCount: number | null;
  activeOrdersCount: number | null;
  /** Сумма ставок клиента по всем заявкам */
  turnover: number | null;
  /** Сумма маржи по всем заявкам (где указаны обе ставки) */
  margin: number | null;
  /** Точные маржи по месяцам «YYYY-MM» → «n/d» (копейки) — для итога таблицы (0.16.0). */
  marginByMonth: Record<string, string> | null;
  lastOrderAt: string | null;
}

// ---------------------------------------------------------------------------
// Чаттер лида: записи, история изменений, файлы
// ---------------------------------------------------------------------------

export interface AttachmentDTO {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

/** Изменение поля: «старое → новое (Поле)». */
// type, а не interface: так массив изменений без приведения типов подходит
// для JSON-колонки Prisma (LeadEvent.changes).
export type FieldChange = {
  field: string;
  from: string | null;
  to: string | null;
};

export interface FeedAuthor {
  /** null — автор удалён (name = «Имя (удалён)»). */
  id: string | null;
  name: string;
}

/** Запись чаттера: примечание (текст + файлы) или событие истории. */
export type FeedItem =
  | {
      kind: "note";
      id: string;
      createdAt: string;
      author: FeedAuthor;
      text: string;
      /** Когда текст правили (0.19.15); null — не правили. */
      editedAt: string | null;
      attachments: AttachmentDTO[];
    }
  | {
      kind: "event";
      id: string;
      createdAt: string;
      author: FeedAuthor;
      text: string | null;
      changes: FieldChange[];
    };

/** Перевозчик для подсказок в форме заявки (0.17.2). */
/** Город справочника для подсказок (0.18.0). */
export type CityOption = {
  id: string;
  name: string;
  /** «Московская обл», «Респ Адыгея»; у Москвы, СПб, Севастополя — null. */
  region: string | null;
  population: number | null;
  /** Другие написания (0.18.1): «Питер» у Санкт-Петербурга — тоже ищутся. */
  aliases: string[];
};

/** Подсказка DaData в поле города (0.18.2): ещё не в справочнике. */
export type DadataSuggestion = {
  fiasId: string;
  name: string;
  /** «Ленинградская обл, Пушкинский р-н»; у городов федерального значения — null. */
  region: string | null;
  /** «посёлок», «город» — для показа. */
  kind: string | null;
};

/**
 * Пересечение карточки (0.19.0): другой лид с тем же ИНН, телефоном или
 * e-mail. Видно то же, что и в «Клиентах»: название, менеджер, этап, дата
 * последней заявки.
 */
export type LeadOverlap = {
  field: "inn" | "phone" | "email";
  leadId: string;
  company: string;
  managerName: string | null;
  stageName: string | null;
  /** Дата последней заявки (ISO) или null. */
  lastOrderAt: string | null;
  /** Свой лид (ответственный — тот, кто смотрит). */
  own: boolean;
  /** Можно открыть карточку (свой лид, Admin или лид в отказе). */
  canOpen: boolean;
  /** Причина отказа, если лид в отказе (0.19.1) — его можно взять себе. */
  refusalReason: string | null;
};

/** Состояние компании по ЕГРЮЛ (0.18.3); ACTIVE — действующая. */
export type CompanyStatus = "ACTIVE" | "LIQUIDATING" | "LIQUIDATED" | "BANKRUPT" | "REORGANIZING";

/** Компания из подсказки DaData (0.18.3): выбор подставляет название и ИНН. */
export type CompanySuggestion = {
  inn: string;
  /** «ООО "Ромашка"», «ИП Иванов Иван Иванович». */
  name: string;
  /** Город юридического адреса — для показа. */
  city: string | null;
  /** «Иванов Иван Иванович, генеральный директор» — только для показа. */
  director: string | null;
  status: CompanyStatus | null;
};

/** Откуда город справочника (0.18.0): начальный список, DaData, своё место. */
export type CitySource = "SEED" | "DADATA" | "MANUAL";

/** Заявка в раскрытой строке экрана «Города»: чужая — номер без ссылки. */
export type CityOrderRef = { number: number; canOpen: boolean };

/** Написание города не из справочника (экран «Города», 0.18.1). */
export type CitySpellingRow = {
  /** cityKey: без регистра, «ё» и «г.» — все варианты одной строкой. */
  key: string;
  /** Самое частое написание (при равенстве — из самой свежей заявки). */
  name: string;
  /** Все варианты написания, как в заявках. */
  variants: string[];
  orderCount: number;
  /** «Дата заявки» последней заявки (ISO). */
  lastOrderAt: string | null;
  /** Заявки — новые сверху. */
  orders: CityOrderRef[];
};

/** Город справочника на экране «Города» (0.18.1). */
export type CityRow = {
  id: string;
  name: string;
  region: string | null;
  source: CitySource;
  aliases: { id: string; name: string }[];
  orderCount: number;
  lastOrderAt: string | null;
  orders: CityOrderRef[];
};

export type CarrierOption = {
  id: string;
  name: string;
  inn: string | null;
  contact: string | null;
  email: string | null;
};

/** Строка раздела «Перевозчики» (0.17.2): запись справочника и заявки с ней. */
export type CarrierRow = CarrierOption & {
  orderCount: number;
  /** «Дата заявки» последней заявки (ISO) или null. */
  lastOrderAt: string | null;
};

/**
 * Рейс перевозчика (0.17.3) — заявка с перевозчиком и его ставкой. Клиента и
 * ставки клиента здесь нет: справочник направлений видят все.
 */
export type CarrierTrip = {
  orderId: string;
  number: number;
  /** «Дата заявки» (ISO). */
  createdAt: string;
  /** Первый город загрузки → последний город выгрузки; промежуточные — via. */
  from: string;
  to: string;
  via: string[];
  /** Города справочника (0.18.0) и их регионы; null — город не из справочника. */
  fromId: string | null;
  toId: string | null;
  fromRegion: string | null;
  toRegion: string | null;
  /** Запись справочника (по ИНН / названию) или null — перевозчика там нет. */
  carrierId: string | null;
  /** Название перевозчика — как в заявке. */
  carrierName: string;
  vehicleType: string | null;
  weightTons: number | null;
  /** Ставка перевозчика с налогом и налог — как в заявке. */
  rate: number;
  vat: VatRate;
  /** Ставка без налога (до копеек). */
  rateNet: number;
  /** Можно открыть заявку (своя или Admin) — иначе номер без ссылки. */
  canOpen: boolean;
};

/** Направление «Откуда → Куда» (0.17.3) со всеми рейсами по нему. */
export type DirectionRow = {
  key: string;
  from: string;
  to: string;
  /** Регионы городов справочника (подсказка при наведении). */
  fromRegion: string | null;
  toRegion: string | null;
  /** Рейсы — свежие сверху. */
  trips: CarrierTrip[];
  carrierCount: number;
  /** Самый свежий рейс (его ставка — «Последняя ставка»). */
  last: CarrierTrip;
  /** Мин и макс ставки: с налогом и без налога (считаются отдельно). */
  minRate: number;
  maxRate: number;
  minNet: number;
  maxNet: number;
};
