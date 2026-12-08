// ТОЛЬКО ДЛЯ СТЕНДА В ПЕСОЧНИЦЕ (build.sh кладёт в $CRM_SANDBOX/app/node_modules/.prisma/client).
// PrismaClient на wasm-движке + драйвер pg: бинарный движок Prisma из песочницы не скачать.
// В репозиторий приложения и в Docker-образ не попадает.
const wasm = require('./wasm.js');
const { PrismaPg } = require('@prisma/adapter-pg');
const pg = require('pg');
class PrismaClient extends wasm.PrismaClient {
  constructor(opts = {}) {
    const url = (process.env.DATABASE_URL || '').replace(/\?.*$/, '');
    super({ ...opts, adapter: new PrismaPg(new pg.Pool({ connectionString: url })) });
  }
}
module.exports = { ...wasm, PrismaClient };
