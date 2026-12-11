# Эстафета — незакрытая задача

Записка для следующего агента на случай, если сессия оборвётся посреди задачи.

- Во время многошаговой задачи обновляйте этот файл **в каждом коммите**.
- Когда задача закрыта, сотрите всё ниже линии и впишите «Незакрытой задачи нет».
- Итоги закрытых задач переносите в `docs/STATUS.md` и `docs/CHANGELOG.md`.

Шаблон:

```
Ветка: <ветка>, последний коммит этой задачи: <hash>
Задача: <что просил заказчик, его словами; план, на который он сказал «да»>
Сделано: <пункты плана, которые готовы и запушены>
Проверки: <tsc, unit, автотест N ✅ / M ❌ — на каком коммите>
Дальше: <следующий шаг; что ещё не проверено; что спросить у заказчика>
```

---

Ветка: arena/176fe04c-newcrm, последний коммит этой задачи: см. `git log` (v0.19.16)
Задача: код-ревью проекта (отчёт был в чате) → заказчик: «Начинаем делать все
по порядку». План действий из отчёта — 3 этапа, каждый — отдельная версия и
выкатка (после «работает» — следующий этап):
1. 0.19.5 безопасность — ВЫКАЧЕНО, «Работает»: Node 22 в Dockerfile (+@types/node
   22); лимит входа 30 неудач на email со всех IP (сброс при успехе); bcrypt
   12 + пересчёт старых хэшей при входе (needsRehash), seed/set-password — 12;
   CSP Report-Only + /api/csp-report (без входа, лимиты; строки «CSP:» в логе);
   soft() в layout — сбой меню (менеджеры, звонки, план) не роняет страницу.
   Проверки: tsc, unit 63/63, автотест 897 ✅ / 0 ❌ (~100 с из-за bcrypt 12).
2. 0.19.6 БД — ВЫКАЧЕНО, «Работает» (README 5.20): индексы Order/Lead(createdAt);
   getManagerStats — только месяц (monthQueryRange) + месяцы из БД (SQL, время CRM);
   Lead.phoneKey + индекс ("" — <10 цифр, null — не посчитан → fillPhoneKeys
   досчитывает при проверке пересечений); reorderLeads — один UPDATE unnest
   только изменившихся + история в транзакции. migrate diff: ADD COLUMN +
   3 CREATE INDEX. Проверки: tsc, unit 65/65, автотест 914 ✅ / 0 ❌.
3. Инженерная база — план согласован («Согласен»), три версии:
   - 0.19.7 — ВЫКАЧЕНО, «Работает»: .github/workflows/check.yml (push arena/** и PR:
     typecheck, lint, unit, build, smoke на Postgres 16 service), ESLint 9
     flat config (eslint.config.mjs, next/core-web-vitals + next/typescript),
     `npm run lint` = eslint --max-warnings 0; LeadWithRelations /
     OrderWithRelations = Prisma.*GetPayload (`satisfies Prisma.*Include`),
     FieldChange — type (подходит для InputJsonValue). Остались только
     обоснованные `as unknown as` в src/lib/db.ts (globalThis, Proxy).
   - 0.19.8 — ВЫКАЧЕНО (на сервере «0_init marked as applied», «No pending migrations»): prisma/migrations/0_init (+ migration_lock.toml),
     prisma/baseline.prisma (снимок схемы 0_init — не менять),
     prisma/migrate-db.ts (Dockerfile CMD: migrate-db.ts && npm run start):
     есть _prisma_migrations → deploy; пусто → deploy; старая база →
     prepare-db → migrate diff --from-url --to-schema-datamodel baseline
     --exit-code → resolve --applied 0_init → deploy; расхождение → exit 1,
     база не меняется. CI: задание migrations (db push baseline + seed →
     переход, данные на месте, повторный запуск; drift → стоп; пустая база)
     и в check — «миграции = схема» с shadow DB. Стенд: reset-db применяет SQL
     миграций; scripts/sandbox/new-migration.sh. Автотест 918.
   - 0.19.9 — СДЕЛАНО: src/components/orders/order-page/ (index.ts —
     реэкспорт; header, info-cards, route, carrier, items, pills, fields;
     чаттер и файлы и раньше были в LeadChatter); tests/e2e/lib.mjs +
     smoke/01…18 (разбивка скриптом по анализу областей видимости: общие
     переменные — только ADMIN/MGR2/MGR3/adminId/m1–m3 из части 01; p, r —
     свои в каждой части). Проверок 918, как было. ВЫКАЧЕНО, «Работает».
   - 0.19.10 — ВЫКАЧЕНО (AUDIT и backups/uploads-*.tar.gz на сервере есть): 3.4 logout/route.ts — Sec-Fetch-Site
     cross-site/same-site + действующая сессия → 303 /leads; 3.5 deleteFeedItem
     where { id, leadId, orderId: scope }; 5.2 src/lib/audit.ts — audit() после
     каждого успешного удаления (лид, заявка, примечание, история, сотрудник,
     перевозчик, город/объединение/написание, этап, тег, причина отказа);
     6.3 deploy.sh — backups/uploads-*.tar.gz (5), при ошибке предупреждение;
     docker-entrypoint.sh — find ! -user/! -group node -exec chown. Стенд:
     app.sh пишет лог в $CRM_SANDBOX/app.log, smoke.sh и CI передают
     E2E_APP_LOG — часть 19 сверяет строки AUDIT. Проверок 934.
     Первый deploy после изменения deploy.sh выполнял старую версию (bash
     дочитывает открытый файл) — копия uploads появилась со второго запуска.
   - 0.19.11 — ВЫКАЧЕНО, «Работает»: 1.3 src/lib/input.ts (InputError,
     squish, cleanName) — orders/cities/stages/tags/refusal; 2.3 Order.orderDate
     @map("createdAt") — migrate diff пустой, миграции нет; DTO/формы/API
     по-прежнему createdAt; 4.5 LeadCard = memo, handleOpen/handlePriority —
     useCallback; deploy.sh — sha256 себя до/после git pull, изменился →
     exec заново (DEPLOY_REEXEC=1). Часть 20, проверок 942. Дальше —
     обсудить с заказчиком 1.2 сервисный слой; CSP — по логам за 1–2 дня.
   - 1.2 сервисный слой — ОБСУЖДЕНО: заказчик выбрал вариант В «не делать
     сейчас». Вернуться, когда появится второй вход в CRM (бот, импорт, API) —
     тогда предложить вынести правила заявок и лидов в src/services/. Раньше
     не предлагать. Все пункты ревью закрыты, остался только CSP.
   - 0.19.12 — ВЫКАЧЕНО, «Работает»: подсказка узкого меню — одна, fixed,
     вне <nav> (раньше absolute внутри overflow-y-auto → обрезалась, браузер
     показывал горизонтальную полосу); nav overflow-x-hidden. Часть 21, 945.
   - Сервер: диск 20 ГБ; кэш сборки Docker 7,5 ГБ и журналы почищены вручную
     (свободно 13 ГБ). 0.19.13 — ВЫКАЧЕНО, «Работает»: deploy.sh после
     успеха — docker builder prune -f --filter until=168h (|| true). Часть 22, 947.
   - 0.19.14 — ВЫКАЧЕНО, «Работает»: время CRM — Челябинск (APP_TIME_ZONE =
     Asia/Yekaterinburg, APP_TZ_OFFSET_MIN = 300 в utils.ts; MSK_OFFSET_MS убран;
     crmMoment/timeKeyOf). Время «Даты заявки» правится: шапка (день+время,
     сохранение при уходе фокуса из обоих полей), «Маршрут» (CommitInput
     type="time"), окно новой заявки (createdTime, в черновике).
     setOrderCreatedAt(id, день, время?) — время не позже «сейчас», без времени —
     прежнее время суток. На сервере проверено: месяцы заявок не меняются
     (0 rows). Часть 23, тесты с Europe/Moscow переведены на Челябинск.
   - 0.19.15 — СДЕЛАНО (ждём выкатку): правка сообщений чаттера — editComment
     (src/actions/leads.ts): своё — автору, любое — Admin; только Comment (не
     LeadEvent); только из своего чаттера (лида ↔ заявки); права как addComment.
     Миграция 20261211043918_comment_edited_at: "Comment"."editedAt" (nullable).
     UI: FeedEntry — карандаш, поле правки, «(изменено)»; LeadChatter — правки
     вкладки в `edited`, currentUser.isAdmin. AUDIT «изменено примечание» was=…
     Часть 24, проверок 1004. Заказчик 0.19.15 НЕ выкладывал — выкладывать сразу 0.19.16.
   - 0.19.16 — СДЕЛАНО (ждём выкатку): файлы при правке — editComment(…, files:
     { remove, add, replace: [{from, to}] }); замена — новый файл получает createdAt
     старого (порядок по createdAt); одна транзакция, файлы с диска — после;
     FeedEntry — slots (existing / upload), uploadAttachment, dropPending (отмена).
     Часть 25, проверок 1030.
   ЭТАП 3 ЗАКРЫТ. Дальше — пункты 🟢 из отчёта (1.2 сервисный слой, 1.3
   InputError/cleanName → src/lib/input.ts, 2.3 orderDate @map, 3.4, 3.5,
   4.5 memo(LeadCard), 5.2 audit(), 6.3) — заказчику сначала план.
   Дополнительно из отчёта (мелкое): deleteFeedItem → `orderId: scope`;
   выход GET — проверка Sec-Fetch-Site; копия тома uploads в deploy.sh;
   chown только чужих файлов в docker-entrypoint.sh; журнал audit() удалений.
CSP: заказчик прислал пустой вывод `grep "CSP:"`, но сразу после деплоя
(контейнер пересоздан — старые логи пропали). Попросить повторить через 1–2 дня
работы; если пусто/только безобидное — включить CSP (переименовать заголовок)
отдельной версией.
