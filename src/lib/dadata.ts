// Клиент подсказок DaData на сервере: города (0.18.2), компании (0.18.3). Ключ — только в `.env`
// сервера (DADATA_API_KEY), в браузер не передаётся: браузер спрашивает наш
// сервер (/api/cities/suggest, /api/companies/suggest). Без ключа подсказок DaData нет — работает
// только свой справочник.
//   DADATA_API_KEY      — API-ключ из личного кабинета dadata.ru (секретный не нужен);
//   DADATA_DAILY_LIMIT  — защитный потолок запросов в сутки (по умолчанию 9000);
//   DADATA_SUGGEST_URL  — адрес подсказок без вида (/address, /party) — только для тестового стенда.
import "server-only";
import { createDadataClient, type DadataClient } from "@/lib/dadata-core";

// Один клиент на процесс: маршрут /api/cities/suggest и server actions Next
// собирает в разные экземпляры модулей, а показанные подсказки, кэш и счётчик
// запросов должны быть общими — поэтому клиент хранится в globalThis.
const holder = globalThis as typeof globalThis & { __crmDadata?: DadataClient };

export function dadata(): DadataClient {
  holder.__crmDadata ??= createDadataClient({
    apiKey: process.env.DADATA_API_KEY ?? "",
    baseUrl: process.env.DADATA_SUGGEST_URL || undefined,
    dailyLimit: Number(process.env.DADATA_DAILY_LIMIT) || undefined,
  });
  return holder.__crmDadata;
}
