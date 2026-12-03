#!/usr/bin/env bash
# =============================================================================
# server-setup.sh — подготовка чистого сервера Ubuntu LTS для CRM «Детройд»
#
# Что делает скрипт:
#   1. Создаёт non-root пользователя с sudo и ключами SSH (опционально).
#   2. Настраивает файрвол UFW (SSH + 80 + 443).
#   3. Устанавливает Docker и Docker Compose (плагин).
#   4. Устанавливает Nginx + Certbot, выпускает SSL для домена.
#   5. Клонирует репозиторий, создаёт .env, запускает docker compose.
#   6. Применяет миграции и выполняет seed (админ, менеджер, лиды).
#
# Запуск от root на ЧИСТОМ сервере:
#   chmod +x scripts/server-setup.sh
#   sudo ./scripts/server-setup.sh
#
# Перед запуском убедитесь, что DNS crmdetroid.ru уже указывает на IP сервера.
# =============================================================================
set -euo pipefail

# ----------------------------- Настраиваемые переменные ----------------------
DOMAIN="${DOMAIN:-crmdetroid.ru}"
APP_USER="${APP_USER:-crm}"
APP_DIR="/home/${APP_USER}/newcrm"
CERTBOT_EMAIL="${CERTBOT_EMAIL:-admin@detroid.ru}"
DB_USER="${DB_USER:-crm_user}"
DB_PASSWORD="${DB_PASSWORD:-crm_password}"
DB_NAME="${DB_NAME:-crmdetroid}"
JWT_SECRET="${JWT_SECRET:-$(openssl rand -base64 32)}"
# -----------------------------------------------------------------------------

echo "==> Начинаем настройку сервера для ${DOMAIN}"

# ----------------------------- 0. Обновление системы ------------------------
echo "==> [0/6] Обновление пакетов"
apt-get update -y
apt-get upgrade -y

# ----------------------------- 1. Пользователь ------------------------------
echo "==> [1/6] Создание пользователя ${APP_USER}"
if id "${APP_USER}" &>/dev/null; then
  echo "    Пользователь ${APP_USER} уже существует — пропускаем."
else
  useradd -m -s /bin/bash "${APP_USER}"
  usermod -aG sudo "${APP_USER}"
  # Задайте пароль, если планируете вход по паролю (рекомендуем по ключу)
  echo "    Установите пароль для ${APP_USER}:"
  passwd "${APP_USER}" || true
fi

# Разрешаем sudo без пароля (опционально, для автоматизации)
echo "${APP_USER} ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/${APP_USER}"
chmod 440 "/etc/sudoers.d/${APP_USER}"

# ----------------------------- 2. Файрвол UFW -------------------------------
echo "==> [2/6] Настройка UFW"
apt-get install -y ufw
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# ----------------------------- 3. Docker ------------------------------------
echo "==> [3/6] Установка Docker + Docker Compose"
apt-get install -y ca-certificates curl gnupg lsb-release
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(lsb_release -cs) stable" > /etc/apt/sources.list.d/docker.list
apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
usermod -aG docker "${APP_USER}"
echo "    Docker установлен: $(docker --version)"

# ----------------------------- 4. Nginx + Certbot ---------------------------
echo "==> [4/6] Установка Nginx + Certbot"
apt-get install -y nginx certbot python3-certbot-nginx
systemctl enable --now nginx

# Каталог для webroot challenge
mkdir -p /var/www/letsencrypt

# Копируем конфиг Nginx из репозитория (после клонирования)
# (выполняется ниже, после клонирования)

# ----------------------------- 5. Клонирование и запуск ---------------------
echo "==> [5/6] Клонирование репозитория и запуск контейнеров"
if [ ! -d "${APP_DIR}" ]; then
  sudo -u "${APP_USER}" git clone https://github.com/Roses1s/newcrm.git "${APP_DIR}"
fi

# Конфиг Nginx
if [ -f "${APP_DIR}/nginx/crmdetroid.conf" ]; then
  ln -sf "${APP_DIR}/nginx/crmdetroid.conf" /etc/nginx/sites-available/crmdetroid.conf
  ln -sf /etc/nginx/sites-available/crmdetroid.conf /etc/nginx/sites-enabled/crmdetroid.conf
  rm -f /etc/nginx/sites-enabled/default
  nginx -t && systemctl reload nginx
fi

# Создаём .env для docker compose
cat > "${APP_DIR}/.env" <<EOF
DATABASE_URL=postgresql://${DB_USER}:${DB_PASSWORD}@db:5432/${DB_NAME}?schema=public
JWT_SECRET=${JWT_SECRET}
NEXT_PUBLIC_APP_URL=https://${DOMAIN}
PORT=3000
EOF
chown "${APP_USER}:${APP_USER}" "${APP_DIR}/.env"

# Запуск (от имени пользователя, т.к. он в группе docker)
sudo -u "${APP_USER}" bash -c "cd ${APP_DIR} && docker compose up -d --build"

# Ждём, пока контейнер app поднимется
echo "    Ожидание запуска приложения..."
sleep 15

# ----------------------------- 6. Миграции, seed, SSL -----------------------
echo "==> [6/6] Создание схемы БД, seed и выпуск SSL"
# db push создаёт таблицы по schema.prisma (для Этапа 1 без истории миграций)
sudo -u "${APP_USER}" bash -c "cd ${APP_DIR} && docker compose exec -T app npx prisma db push --accept-data-loss"
sudo -u "${APP_USER}" bash -c "cd ${APP_DIR} && docker compose exec -T app npx prisma db seed"

# Выпуск SSL-сертификата Let's Encrypt (webroot)
certbot certonly --webroot -w /var/www/letsencrypt \
  -d "${DOMAIN}" -d "www.${DOMAIN}" \
  --non-interactive --agree-tos -m "${CERTBOT_EMAIL}" --redirect

# Обновляем конфиг Nginx, чтобы он указывал на выпущенный сертификат
# (в нашем шаблоне пути уже корректные; просто перепроверяем)
nginx -t && systemctl reload nginx

# Автообновление сертификата (certbot ставит таймер сам, но проверим)
systemctl enable --now certbot.timer 2>/dev/null || true

echo ""
echo "==================================================================="
echo " ✅ Готово! CRM «Детройд» доступна на https://${DOMAIN}"
echo ""
echo " Данные для входа (созданы seed-скриптом):"
echo "   Админ:    admin@detroid.ru / admin123"
echo "   Менеджер: manager1@detroid.ru / manager123"
echo "   Менеджер: manager2@detroid.ru / manager123"
echo ""
echo " Полезные команды:"
echo "   cd ${APP_DIR} && docker compose logs -f app   # логи"
echo "   docker compose exec app npx prisma studio     # БД в браузере"
echo "==================================================================="
