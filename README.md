# CRM «Детройд» — логистическая компания

Специализированная CRM-система для логистической компании.
Репозиторий — **монорепозиторий** (Next.js: фронтенд и бэкенд в одном проекте).

> **Статус:** Этап 1 (MVP Главной страницы). Реализованы только функции, описанные в ТЗ.

---

## 1. Стек технологий

| Слой            | Технология                                            |
| --------------- | ----------------------------------------------------- |
| Фреймворк       | Next.js 14 (App Router, TypeScript)                   |
| Стилизация      | Tailwind CSS + компоненты в стиле shadcn/UI           |
| Темы            | next-themes (Light / Dark из коробки)                 |
| Drag-and-Drop   | @hello-pangea/dnd (канбан-доска)                      |
| База данных     | PostgreSQL + Prisma ORM                               |
| Авторизация     | Email / Password (JWT-сессия в httpOnly cookie)       |
| Инфраструктура  | Docker & Docker Compose, Nginx, Certbot (Let's Encrypt) |

---

## 2. Требования к серверу (из ТЗ)

- Хостинг: vps.sweb.ru, IP `77.222.38.191`
- Домен: `crmdetroid.ru` (DNS уже указывает на IP)
- ОС: Ubuntu LTS (чистый сервер)
- Ресурсы: 2 CPU, 4 ГБ RAM, 20 ГБ NVMe

---

## 3. Структура проекта

```
newcrm/
├── prisma/
│   ├── schema.prisma        # Модели: User, Lead, Comment + enum LeadStage/Role
│   └── seed.ts              # Seed: админ, 2 менеджера, 8 лидов, комментарии
├── src/
│   ├── app/
│   │   ├── layout.tsx       # Корневой layout + ThemeProvider
│   │   ├── globals.css      # Tailwind + CSS-переменные тем
│   │   ├── page.tsx         # Редирект на /leads
│   │   ├── login/page.tsx   # Страница входа
│   │   └── (dashboard)/
│   │       ├── layout.tsx   # Sidebar + Header (общая обвязка)
│   │       ├── leads/       # Канбан-доска (активная страница)
│   │       ├── orders/      # Заглушка «Раздел в разработке»
│   │       ├── clients/     # Заглушка
│   │       ├── analytics/   # Заглушка
│   │       └── settings/    # Заглушка
│   ├── components/
│   │   ├── ui/              # Переиспользуемые UI-компоненты (button, dialog, …)
│   │   ├── sidebar.tsx      # Левая панель навигации
│   │   ├── header.tsx       # Шапка: тема + профиль/выход
│   │   ├── theme-*.tsx      # Переключатель темы
│   │   ├── coming-soon.tsx  # Заглушка раздела
│   │   └── kanban/          # board / column / lead-card / lead-modal / manager-filter
│   ├── actions/             # Серверные действия (auth, leads)
│   ├── lib/                 # utils, types, constants, db, auth
│   └── middleware.ts        # Защита маршрутов (редирект неавторизованных)
├── nginx/crmdetroid.conf    # Конфиг Nginx (reverse proxy + SSL)
├── scripts/server-setup.sh  # Пошаговая подготовка чистого сервера Ubuntu
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

---

## 4. Роли и доступ

- **Admin** — видит доски **всех** менеджеров, может переключаться между ними
  (выпадающий список «Менеджер» в шапке раздела Лиды). Видит все лиды.
- **Manager** — видит **только свою** канбан-доску и своих клиентов/лидов.
  На карточке ответственный менеджер не дублируется.

Контроль доступа дублируется на трёх уровнях: `middleware.ts` (маршруты),
загрузка данных в серверных компонентах (фильтрация по `assignedManagerId`),
и серверные действия `reorderLeads` / `addComment` (проверка владения лидом).

---

## 5. Главная страница (Лиды → Канбан)

- **Sidebar:** лого/название, навигация (Лиды — активна; Заказы, База клиентов,
  Аналитика, Настройки — заглушки).
- **Header:** переключатель Light/Dark, профиль (аватар, имя, роль, кнопка «Выход»).
- **Канбан:** 6 колонок-этапов — `Новый`, `Перезвонить`, `Вышел на ЛПР`,
  `Потенциальный`, `Уехали`, `Ждем заявку`. Карточки перетаскиваются между
  колонками; новый порядок и этап **сохраняются в БД** (серверное действие
  `reorderLeads`, транзакция). На карточке: название/ФИО, телефон, сумма сделки,
  ответственный менеджер.
- **Модальное окно лида:** слева (60%) — детали клиента (контакты, маршрут,
  тип груза, статус, бюджет, сумма); справа (40%) — «Chatter»: лента
  комментариев с датой и автором + поле добавления.

---

## 6. Локальная разработка

```bash
# 1. Клонировать и установить зависимости
npm install

# 2. Настроить переменные окружения
cp .env.example .env
#   укажите DATABASE_URL (локальный Postgres) и JWT_SECRET (openssl rand -base64 32)

# 3. Создать схему и наполнить тестовыми данными
npx prisma db push
npm run db:seed

# 4. Запустить
npm run dev
#   откройте http://localhost:3000
```

### Тестовые учётные данные (из seed)

| Роль    | Email                  | Пароль     |
| ------- | ---------------------- | ---------- |
| Админ   | `admin@detroid.ru`     | `admin123` |
| Менеджер| `manager1@detroid.ru`  | `manager123`|
| Менеджер| `manager2@detroid.ru`  | `manager123`|

---

## 7. Подготовка сервера (DevOps)

Полностью автоматизированный сценарий — `scripts/server-setup.sh`:
создание non-root пользователя, UFW, установка Docker + Compose,
Nginx + Certbot (SSL для `crmdetroid.ru`), клонирование, `.env`,
запуск контейнеров, `db push`, `seed`.

```bash
# на чистом сервере от root:
chmod +x scripts/server-setup.sh
sudo ./scripts/server-setup.sh
```

Скрипт ожидает, что DNS `crmdetroid.ru` уже указывает на IP сервера
(нужно для выпуска SSL через webroot-challenge Certbot).

### Ручной вариант (кратко)

1. **Пользователь + файрвол**
   ```bash
   adduser crm && usermod -aG sudo,docker crm
   ufw allow OpenSSH && ufw allow 80,443/tcp && ufw --force enable
   ```
2. **Docker**
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```
3. **Nginx + Certbot**
   ```bash
   apt install -y nginx certbot python3-certbot-nginx
   ln -s $(pwd)/nginx/crmdetroid.conf /etc/nginx/sites-enabled/crmdetroid.conf
   certbot --nginx -d crmdetroid.ru -d www.crmdetroid.ru
   ```
4. **Запуск**
   ```bash
   cp .env.example .env   # заполнить JWT_SECRET и DATABASE_URL
   docker compose up -d --build
   docker compose exec -T app npx prisma db push --accept-data-loss
   docker compose exec -T app npx prisma db seed
   ```

> **По поводу миграций.** Для Этапа 1 используется `prisma db push`
> (синхронизация схемы без истории миграций) — это проще и надёжнее при
> первом деплое. Для последующих этапов рекомендуется перейти на
> `prisma migrate dev` / `migrate deploy` с версионированными миграциями.

---

## 8. Переменные окружения (`.env`)

| Переменная        | Назначение                                            |
| ----------------- | ----------------------------------------------------- |
| `DATABASE_URL`    | Строка подключения к PostgreSQL                       |
| `JWT_SECRET`      | Секрет для подписи JWT-сессий (обязательно в проде!)  |
| `NEXT_PUBLIC_APP_URL` | Публичный URL приложения                          |
| `PORT`            | Порт Next.js внутри контейнера (по умолчанию 3000)    |

---

## 9. Что НЕ входит в Этап 1

Создание/редактирование лидов формами, профили пользователей, управление
правами из UI, экспорт, уведомления, аналитика, разделы Заказы/Клиенты —
всё это оставлено для следующих этапов (страницы-заглушки уже есть).
