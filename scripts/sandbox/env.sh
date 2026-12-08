# Общие настройки тестового стенда в песочнице Arena (подключается другими скриптами).
# Всё живёт вне репозитория — в $CRM_SANDBOX (по умолчанию /tmp/crm-sandbox):
#   $CRM_SANDBOX/node_modules — встроенный Postgres, pg, адаптер Prisma для wasm-движка;
#   $CRM_SANDBOX/push         — Prisma 6 для SQL схемы (`migrate diff`, без скачивания движков);
#   $CRM_SANDBOX/app          — копия репозитория, из которой собирается и запускается сайт;
#   $CRM_SANDBOX/pgdata       — данные Postgres.
# /tmp не сохраняется между сессиями: в новой сессии снова запустите setup.sh.

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SB_SCRIPTS="$REPO/scripts/sandbox"
CRM_SANDBOX="${CRM_SANDBOX:-/tmp/crm-sandbox}"
CRM_PG_PORT="${CRM_PG_PORT:-5433}"
CRM_APP_PORT="${CRM_APP_PORT:-3100}"
DB_URL="postgresql://crm_user:crm_password@127.0.0.1:${CRM_PG_PORT}/crmdetroid?schema=public"
JWT_SECRET_SB="sandbox-test-secret-0123456789-abcdefghijklmnop"
# Имитация DaData для автотеста (0.18.2): порт и ненастоящий ключ.
CRM_DADATA_PORT="${CRM_DADATA_PORT:-3199}"
DADATA_KEY_SB="sandbox-dadata-key-7f3a9c"
# Пустые «движки»: Prisma не пытается их скачивать (binaries.prisma.sh из песочницы недоступен).
FAKE_ENGINES="PRISMA_QUERY_ENGINE_LIBRARY=$CRM_SANDBOX/fake/qe.so.node PRISMA_SCHEMA_ENGINE_BINARY=$CRM_SANDBOX/fake/se PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1"
export REPO SB_SCRIPTS CRM_SANDBOX CRM_PG_PORT CRM_APP_PORT DB_URL JWT_SECRET_SB FAKE_ENGINES CRM_DADATA_PORT DADATA_KEY_SB
