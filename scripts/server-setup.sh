#!/usr/bin/env bash
# =============================================================================
# server-setup.sh — подготовка сервера Ubuntu LTS (22.04 / 24.04) для CRM «Детройд»
#
# Что делает скрипт (безопасно запускать повторно):
#   1. Создаёт non-root пользователя (по умолчанию crm) с sudo.
#   2. Настраивает файрвол UFW (SSH + 80 + 443).
#   3. Устанавливает Docker и Docker Compose (плагин).
#   4. Устанавливает Nginx + Certbot.
#   5. Клонирует/обновляет репозиторий, создаёт .env (только при первом запуске).
#   6. Собирает и запускает контейнеры, ждёт готовности приложения.
#   7. Seed демо-данных — ТОЛЬКО если в БД ещё нет пользователей.
#   8. Выпускает SSL (Let's Encrypt) и включает HTTPS-конфиг Nginx.
#
# Запуск (от root):
#   curl -fsSL -o server-setup.sh \
#     https://raw.githubusercontent.com/Roses1s/newcrm/arena/176fe04c-newcrm/scripts/server-setup.sh
#   sudo DOMAIN=crmdetroid.ru CERTBOT_EMAIL=you@example.com bash server-setup.sh
#
# ВАЖНО: перед запуском A-запись DNS домена (и www, если WITH_WWW=1)
# должна указывать на IP этого сервера — иначе SSL не выпустится.
# =============================================================================
set -euo pipefail
# Скрипт никогда не читает ввод с клавиатуры: на новых версиях Docker
# `docker compose exec` иначе может зависнуть в ожидании stdin.
exec < /dev/null

# ----------------------------- Настраиваемые переменные ----------------------
DOMAIN="${DOMAIN:-crmdetroid.ru}"
WITH_WWW="${WITH_WWW:-1}"                 # 1 — выпускать SSL и для www.DOMAIN
CERTBOT_EMAIL="${CERTBOT_EMAIL:-admin@detroid.ru}"
APP_USER="${APP_USER:-crm}"
APP_DIR="/home/${APP_USER}/newcrm"
REPO_URL="${REPO_URL:-https://github.com/Roses1s/newcrm.git}"
BRANCH="${BRANCH:-arena/176fe04c-newcrm}"
SKIP_SSL="${SKIP_SSL:-0}"                 # 1 — пропустить выпуск SSL (тест по IP)
# -----------------------------------------------------------------------------

if [ "$(id -u)" -ne 0 ]; then
  echo "Запустите скрипт от root: sudo bash $0" >&2
  exit 1
fi

DOMAINS=("${DOMAIN}")
[ "${WITH_WWW}" = "1" ] && DOMAINS+=("www.${DOMAIN}")
SERVER_NAMES="${DOMAINS[*]}"

echo "==> Настройка сервера для: ${SERVER_NAMES} (ветка ${BRANCH})"

# ----------------------------- 0. Обновление системы ------------------------
echo "==> [0/8] Обновление пакетов"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg lsb-release git openssl ufw

# Swap: сборке Next.js нужно ~2 ГБ памяти. На маленьких VPS без swap
# сборка падает с "Killed" / out of memory.
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "${MEM_MB}" -lt 3500 ] && [ "$(swapon --show | wc -l)" -eq 0 ]; then
  echo "    RAM ${MEM_MB} МБ, swap нет — создаём /swapfile 2 ГБ"
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ----------------------------- 1. Пользователь ------------------------------
echo "==> [1/8] Пользователь ${APP_USER}"
if id "${APP_USER}" &>/dev/null; then
  echo "    уже существует — пропускаем"
else
  useradd -m -s /bin/bash "${APP_USER}"
  usermod -aG sudo "${APP_USER}"
  # Копируем SSH-ключи root, чтобы можно было входить как ${APP_USER}
  if [ -f /root/.ssh/authorized_keys ]; then
    install -d -m 700 -o "${APP_USER}" -g "${APP_USER}" "/home/${APP_USER}/.ssh"
    install -m 600 -o "${APP_USER}" -g "${APP_USER}" \
      /root/.ssh/authorized_keys "/home/${APP_USER}/.ssh/authorized_keys"
  fi
  echo "    создан. Пароль можно задать позже: passwd ${APP_USER}"
fi

# ----------------------------- 2. Файрвол UFW -------------------------------
echo "==> [2/8] UFW"
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# ----------------------------- 3. Docker ------------------------------------
echo "==> [3/8] Docker + Docker Compose"
if ! command -v docker &>/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
    | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
usermod -aG docker "${APP_USER}"
echo "    $(docker --version)"

# ----------------------------- 4. Nginx + Certbot ---------------------------
echo "==> [4/8] Nginx + Certbot"
apt-get install -y nginx certbot
systemctl enable --now nginx
mkdir -p /var/www/letsencrypt

# ----------------------------- 5. Код и .env --------------------------------
echo "==> [5/8] Репозиторий ${REPO_URL} (${BRANCH})"
if [ ! -d "${APP_DIR}/.git" ]; then
  sudo -u "${APP_USER}" git clone --branch "${BRANCH}" "${REPO_URL}" "${APP_DIR}"
else
  sudo -u "${APP_USER}" git -C "${APP_DIR}" fetch origin
  sudo -u "${APP_USER}" git -C "${APP_DIR}" checkout "${BRANCH}"
  sudo -u "${APP_USER}" git -C "${APP_DIR}" pull --ff-only origin "${BRANCH}"
fi

# .env создаём ТОЛЬКО один раз: пароль БД сохраняется в volume Postgres,
# и его смена при повторном запуске сломала бы подключение.
if [ ! -f "${APP_DIR}/.env" ]; then
  cat > "${APP_DIR}/.env" <<EOF
DB_USER=crm_user
DB_PASSWORD=$(openssl rand -hex 24)
DB_NAME=crmdetroid
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
NEXT_PUBLIC_APP_URL=https://${DOMAIN}
EOF
  echo "    .env создан со случайными паролями"
else
  echo "    .env уже есть — не трогаем"
fi
chown "${APP_USER}:${APP_USER}" "${APP_DIR}/.env"
chmod 600 "${APP_DIR}/.env"

# ----------------------------- 6. Контейнеры --------------------------------
echo "==> [6/8] Сборка и запуск контейнеров (первая сборка — несколько минут)"
sudo -u "${APP_USER}" bash -c "cd '${APP_DIR}' && docker compose up -d --build"

echo "    Ожидание готовности приложения на 127.0.0.1:3000..."
for i in $(seq 1 60); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/login; then
    echo "    приложение отвечает"
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "!!  Приложение не поднялось за 5 минут. Логи:" >&2
    sudo -u "${APP_USER}" bash -c "cd '${APP_DIR}' && docker compose logs --tail=80 app" >&2
    exit 1
  fi
  sleep 5
done

# ----------------------------- 7. Seed (однократно) -------------------------
echo "==> [7/8] Демо-данные"
# shellcheck disable=SC1091
DB_USER_ENV=$(grep '^DB_USER=' "${APP_DIR}/.env" | cut -d= -f2)
DB_NAME_ENV=$(grep '^DB_NAME=' "${APP_DIR}/.env" | cut -d= -f2)
USERS_COUNT=$(sudo -u "${APP_USER}" bash -c \
  "cd '${APP_DIR}' && docker compose exec -T db psql -U '${DB_USER_ENV}' -d '${DB_NAME_ENV}' -tAc 'SELECT COUNT(*) FROM \"User\"'" \
  | tr -d '[:space:]')
if [ "${USERS_COUNT}" = "0" ]; then
  sudo -u "${APP_USER}" bash -c "cd '${APP_DIR}' && docker compose exec -T app npx prisma db seed"
  SEEDED=1
else
  echo "    в БД уже есть пользователи (${USERS_COUNT}) — seed пропущен"
  SEEDED=0
fi

# ----------------------------- 8. Nginx + SSL -------------------------------
echo "==> [8/8] Nginx и SSL"
NGINX_SITE=/etc/nginx/sites-available/crmdetroid.conf
rm -f /etc/nginx/sites-enabled/default

write_http_only_conf() {
  cat > "${NGINX_SITE}" <<EOF
# Временный HTTP-конфиг (до выпуска SSL)
server {
    listen 80;
    server_name ${SERVER_NAMES};
    location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
  ln -sf "${NGINX_SITE}" /etc/nginx/sites-enabled/crmdetroid.conf
  nginx -t && systemctl reload nginx
}

if [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
  echo "    сертификат уже выпущен"
elif [ "${SKIP_SSL}" = "1" ]; then
  echo "    SKIP_SSL=1 — работаем по HTTP"
  write_http_only_conf
else
  write_http_only_conf
  CERT_ARGS=()
  for d in "${DOMAINS[@]}"; do CERT_ARGS+=(-d "$d"); done
  certbot certonly --webroot -w /var/www/letsencrypt "${CERT_ARGS[@]}" \
    --cert-name "${DOMAIN}" --non-interactive --agree-tos -m "${CERTBOT_EMAIL}" \
    --deploy-hook "systemctl reload nginx"
fi

if [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
  # Боевой HTTPS-конфиг из репозитория с подстановкой домена
  sed -e "s/www\.crmdetroid\.ru/__WWW__/g" \
      -e "s/crmdetroid\.ru/${DOMAIN}/g" \
      -e "s/__WWW__/$( [ "${WITH_WWW}" = "1" ] && echo "www.${DOMAIN}" )/g" \
      "${APP_DIR}/nginx/crmdetroid.conf" > "${NGINX_SITE}"
  # Nginx >= 1.25.1: "listen ... http2" устарел, используем "http2 on;"
  NGINX_VER=$(nginx -v 2>&1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
  if [ -n "${NGINX_VER}" ] && dpkg --compare-versions "${NGINX_VER}" ge 1.25.1; then
    sed -i -e 's/listen 443 ssl http2;/listen 443 ssl;\n    http2 on;/' "${NGINX_SITE}"
  fi
  ln -sf "${NGINX_SITE}" /etc/nginx/sites-enabled/crmdetroid.conf
  nginx -t && systemctl reload nginx
  systemctl enable --now certbot.timer 2>/dev/null || true
  URL="https://${DOMAIN}"
else
  URL="http://${DOMAIN}"
fi

echo ""
echo "==================================================================="
echo " ✅ Готово! CRM «Детройд»: ${URL}"
if [ "${SEEDED}" = "1" ]; then
  echo ""
  echo " Демо-доступы (СРАЗУ смените пароли или удалите демо-пользователей!):"
  echo "   Админ:    admin@detroid.ru / admin123"
  echo "   Менеджер: manager1@detroid.ru / manager123"
  echo "   Менеджер: manager2@detroid.ru / manager123"
fi
echo ""
echo " Обновление после новых коммитов:  sudo -u ${APP_USER} ${APP_DIR}/scripts/deploy.sh"
echo " Логи:                              cd ${APP_DIR} && docker compose logs -f app"
echo "==================================================================="
