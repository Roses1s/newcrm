# Тестовый стенд в песочнице Arena

Как в песочнице агента поднять настоящий Postgres и собранный сайт, чтобы
прогнать автотест `tests/e2e/smoke.mjs` (с 0.19.9 — запуск частей
`tests/e2e/smoke/*.mjs`; `smoke.sh` копирует все). Docker, `psql` и браузера в песочнице
нет, а движки Prisma нельзя скачать. Поэтому стенд собран из npm-пакетов
(встроенный Postgres) и wasm-движка Prisma.

Скрипты лежат в `scripts/sandbox/`. Все файлы стенда хранятся вне
репозитория, в `$CRM_SANDBOX` (по умолчанию `/tmp/crm-sandbox`).
**`/tmp` не сохраняется между сессиями**: в новой сессии начинайте с шага 1.

## Порядок запуска

| Шаг | Команда | Как запускать | Время | Признак успеха |
|---|---|---|---|---|
| 1 | `bash scripts/sandbox/setup.sh` | bash, таймаут 600 | ~40 с в новой сессии, повторно ~1 с | `setup-ok` |
| 2 | `bash scripts/sandbox/pg.sh` | **start_process** (долгий процесс) | ~2 с | `PG READY on 5433` |
| 3 | `bash scripts/sandbox/build.sh` | bash, таймаут 1200 | ~65 с (с `npm ci` дольше) | `build-ok` |
| 4 | `bash scripts/sandbox/reset-db.sh` | bash | ~24 с | `reset-ok` |
| 5 | `bash scripts/sandbox/app.sh` | **start_process**, отдельным вызовом **после** `build-ok` | ~1 с | `Ready`, порт 3100 |
| 6 | `bash scripts/sandbox/smoke.sh` | bash, таймаут 600 | ~100 с (вместе со сбросом БД; bcrypt 12 с 0.19.5) | `Итого: 947 ✅  0 ❌` |

После правок кода повторяйте шаги 3, 5 и 6: `build.sh` сам останавливает
сайт стенда.

Число проверок растёт вместе с тестом. На версии 0.19.15 их 1004. Лог сайта на стенде — `$CRM_SANDBOX/app.log` (с 0.19.10; из него автотест проверяет журнал удалений). Главное —
`0 ❌`.

## Что делает каждый скрипт

- `env.sh` — общие переменные (подключается остальными скриптами). Через
  окружение можно задать:
  - `CRM_SANDBOX` — папка стенда, по умолчанию `/tmp/crm-sandbox`;
  - `CRM_PG_PORT` — порт Postgres, по умолчанию 5433;
  - `CRM_APP_PORT` — порт сайта, по умолчанию 3100.

  Пример второго стенда: `CRM_SANDBOX=/tmp/sb2 CRM_PG_PORT=5434 CRM_APP_PORT=3200`.
- `setup.sh` — ставит в `$CRM_SANDBOX`:
  - `embedded-postgres`, `pg` и `@prisma/adapter-pg@5.22.0`;
  - в подпапку `push/` — Prisma 6 (нужна только для `migrate diff`);
  - пустые «движки» в `fake/`.

  Кроме того, в самом репозитории он запускает `npm ci` (если нет
  `node_modules` или изменился `package-lock.json`) и `prisma generate` (если
  изменилась схема). Без этого `tsc` падает на типах Prisma.

  Повторный запуск безопасен.
- `pg.sh` → `start-pg.mjs` — встроенный Postgres 19. Данные лежат в
  `$CRM_SANDBOX/pgdata`; пользователь `crm_user` / `crm_password`, база
  `crmdetroid`.
- `build.sh`:
  1. останавливает сайт, запущенный из копии стенда (другие процессы Next не трогает);
  2. копирует репозиторий в `$CRM_SANDBOX/app`;
  3. запускает `npm ci`, только если изменился `package-lock.json`;
  4. добавляет флаг `driverAdapters` в **копию** схемы;
  5. выполняет `prisma generate` с пустыми движками и кладёт прослойку из
     `prisma-wasm/` (wasm-клиент Prisma + PrismaPg);
  6. запускает `next build`. Лог — `$CRM_SANDBOX/build.log`.
- `reset-db.sh`:
  1. пересоздаёт базу;
  2. выполняет SQL миграций `prisma/migrations/*/migration.sql` по порядку
     (с 0.19.8; тот же SQL, что применил бы `migrate deploy` на сервере);
  3. выполняет `prisma/prepare-db.ts`, затем `prisma/seed.ts`.

  Логи: `prepare.log`, `seed.log`. Сайт можно не останавливать.
- `new-migration.sh <имя> [git-ref]` — новая миграция после правки схемы
  (`prisma migrate dev` здесь не работает): SQL от схемы в `git-ref`
  (по умолчанию HEAD) к текущей `prisma/schema.prisma` → папка
  `prisma/migrations/<ГГГГММДДччммсс>_<имя>/`. Просмотрите SQL (см. ловушки).
- `app.sh` — `next start` на `0.0.0.0:$CRM_APP_PORT` (виден заказчику как превью).
- `smoke.sh`:
  1. сбрасывает БД (без сброса: `--no-reset`);
  2. запускает автотест;
  3. выводит упавшие проверки и строку «Итого».

  Полный лог — `$CRM_SANDBOX/smoke.log`.
- `sql.sh` — один SQL-запрос, результат выводится таблицей:
  `bash scripts/sandbox/sql.sh 'select email, role from "User"'`.
  Файл SQL можно выполнить так: `cd /tmp/crm-sandbox && node q.mjs -f file.sql`.

## Данные для входа (seed)

- `admin@detroid.ru` / `admin123`. Автотест меняет пароль на `NewAdminPass1`,
  поэтому после него сбросьте БД.
- `manager1@detroid.ru` и `manager2@detroid.ru` / `manager123`.
- Строка подключения к БД:
  `postgresql://crm_user:crm_password@127.0.0.1:5433/crmdetroid`.

## Ловушки

- **Почему не `prisma migrate deploy` / `db push`, как на сервере.** Wasm-движок
  схемы падает с ошибкой «Column type 'name' could not be deserialized» и на
  пустой, и на заполненной базе; `migrate diff` с `--from-url`,
  `--from-migrations` и `--shadow-database-url` при адаптере в
  `prisma.config.ts` не поддерживается. Причину не ищите. Поэтому стенд
  выполняет SQL миграций напрямую, а сравнивать умеет только две схемы-файла
  (`--from-schema-datamodel` / `--from-empty`).
- **Стенд НЕ проверяет `migrate deploy` и переход старой базы** (на сервере —
  на живых данных). Это делает GitHub Actions (`.github/workflows/check.yml`):
  миграции = `schema.prisma` (с базой-«тенью»), переход базы из `db push`,
  остановка при расхождении. После push дождитесь зелёной проверки. При
  изменении схемы продумайте вручную, что миграция сделает с существующими
  данными, и допишите перенос данных в её `migration.sql`.

  Увидеть, что изменится в базе, можно без базы, сравнив две схемы (так же
  работает `new-migration.sh`):

  ```bash
  git show <старый коммит>:prisma/schema.prisma > /tmp/old.prisma
  cd /tmp/crm-sandbox/push && source /home/user/newcrm/scripts/sandbox/env.sh
  env $FAKE_ENGINES DATABASE_URL="${DB_URL%%\?*}" npx prisma migrate diff \
    --from-schema-datamodel /tmp/old.prisma \
    --to-schema-datamodel /home/user/newcrm/prisma/schema.prisma --script
  ```

  Каждый `DROP COLUMN` или смена типа в выводе грозит потерей данных:
  `migrate deploy` выполнит миграцию как написано. Переименование Prisma
  выдаёт как DROP + ADD — перепишите на `ALTER TABLE … RENAME COLUMN`.
- **Сайт сразу после сборки.** Не запускайте `app.sh` в том же вызове, что и
  `build.sh`, или параллельно с ним. Иначе сайт может отдавать старую сборку, и
  автотест упадёт на «новых» проверках. Порядок такой: `build-ok` → отдельный
  start_process `app.sh`.
- `build.sh` останавливает сайт стенда, поэтому процесс start_process с
  `app.sh` завершится. Это нормально: запустите его заново.
- **Автотест меняет данные** (пароль админа, заявки, теги). Перед каждым
  прогоном нужна чистая БД. `smoke.sh` сбрасывает её сам; с `--no-reset`
  отвечаете вы.
- Автотест работает только с localhost: на чужом адресе он откажется
  запускаться.
- Если в приложении меняется версия Prisma (`@prisma/client`), поправьте
  версию `@prisma/adapter-pg` в `setup.sh` и, возможно, прослойку в
  `prisma-wasm/`.
- Безвредные сообщения, на которые не надо обращать внимания:
  - предупреждение Next о «multiple lockfiles»;
  - ошибки `duplicate key … Order_number_key` в логе Postgres во время
    автотеста (это проверки занятого номера);
  - `57P01` в логе сайта, если остановить Postgres раньше сайта.
- `git fetch` в песочнице требует явного refspec (см. `AGENTS.md`).
