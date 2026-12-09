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

Ветка: arena/176fe04c-newcrm, последний коммит этой задачи: см. `git log` (v0.19.7)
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
   getManagerStats — только месяц (monthQueryRange) + месяцы из БД (SQL, МСК);
   Lead.phoneKey + индекс ("" — <10 цифр, null — не посчитан → fillPhoneKeys
   досчитывает при проверке пересечений); reorderLeads — один UPDATE unnest
   только изменившихся + история в транзакции. migrate diff: ADD COLUMN +
   3 CREATE INDEX. Проверки: tsc, unit 65/65, автотест 914 ✅ / 0 ❌.
3. Инженерная база — план согласован («Согласен»), три версии:
   - 0.19.7 — СДЕЛАНО: .github/workflows/check.yml (push arena/** и PR:
     typecheck, lint, unit, build, smoke на Postgres 16 service), ESLint 9
     flat config (eslint.config.mjs, next/core-web-vitals + next/typescript),
     `npm run lint` = eslint --max-warnings 0; LeadWithRelations /
     OrderWithRelations = Prisma.*GetPayload (`satisfies Prisma.*Include`),
     FieldChange — type (подходит для InputJsonValue). Остались только
     обоснованные `as unknown as` в src/lib/db.ts (globalThis, Proxy).
   - 0.19.8 — prisma migrate: prisma/migrations/0_init (migrate diff
     --from-empty), CMD `migrate deploy`; переход на сервере АВТОМАТИЧЕСКИЙ
     (обещано заказчику): нет _prisma_migrations и есть таблица Lead →
     migrate diff --from-url --to-schema-datamodel --exit-code; пусто →
     migrate resolve --applied 0_init; расхождение → остановка с понятным
     сообщением, база не меняется. Проверить на стенде на «старой» и пустой БД.
   - 0.19.9 — разбить order-page.tsx (шапка/статус, данные, маршрут, деньги,
     перевозчик, файлы, чаттер) и smoke.mjs (по разделам + общие помощники);
     число проверок то же.
   Дополнительно из отчёта (мелкое): deleteFeedItem → `orderId: scope`;
   выход GET — проверка Sec-Fetch-Site; копия тома uploads в deploy.sh;
   chown только чужих файлов в docker-entrypoint.sh; журнал audit() удалений.
CSP: заказчик прислал пустой вывод `grep "CSP:"`, но сразу после деплоя
(контейнер пересоздан — старые логи пропали). Попросить повторить через 1–2 дня
работы; если пусто/только безобидное — включить CSP (переименовать заголовок)
отдельной версией.
