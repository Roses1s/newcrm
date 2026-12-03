#!/usr/bin/env bash
# =============================================================================
# update-nginx.sh — применяет nginx/crmdetroid.conf из репозитория к Nginx
# на сервере (после обновления кода, если менялся конфиг Nginx).
#
# Запуск (от root):
#   bash /home/crm/newcrm/scripts/update-nginx.sh
#
# Домен и www определяются по текущему конфигу. Старый конфиг сохраняется
# рядом (*.bak-ДАТА); если новый не проходит проверку `nginx -t`, старый
# автоматически возвращается и сайт продолжает работать.
# =============================================================================
set -euo pipefail
exec < /dev/null

if [ "$(id -u)" -ne 0 ]; then
  echo "Запустите от root: sudo bash $0" >&2
  exit 1
fi

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TEMPLATE="${APP_DIR}/nginx/crmdetroid.conf"
NGINX_SITE=/etc/nginx/sites-available/crmdetroid.conf

# Домен: из переменной DOMAIN, иначе из пути сертификата в текущем конфиге.
if [ -z "${DOMAIN:-}" ] && [ -f "${NGINX_SITE}" ]; then
  DOMAIN=$(grep -oE 'live/[^/]+/fullchain' "${NGINX_SITE}" | head -1 | cut -d/ -f2 || true)
fi
DOMAIN="${DOMAIN:-crmdetroid.ru}"

# www: из переменной WITH_WWW, иначе — как в текущем конфиге.
if [ -z "${WITH_WWW:-}" ]; then
  if [ -f "${NGINX_SITE}" ] && ! grep -q "www\.${DOMAIN}" "${NGINX_SITE}"; then
    WITH_WWW=0
  else
    WITH_WWW=1
  fi
fi

if [ ! -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
  echo "!! Нет SSL-сертификата для ${DOMAIN} — сначала выпустите его (scripts/server-setup.sh)." >&2
  exit 1
fi

WWW_NAME=""
[ "${WITH_WWW}" = "1" ] && WWW_NAME="www.${DOMAIN}"

TMP=$(mktemp)
sed -e "s/www\.crmdetroid\.ru/__WWW__/g" \
    -e "s/crmdetroid\.ru/${DOMAIN}/g" \
    -e "s/__WWW__/${WWW_NAME}/g" \
    "${TEMPLATE}" > "${TMP}"

# Nginx >= 1.25.1: "listen ... http2" устарел, используем "http2 on;"
NGINX_VER=$(nginx -v 2>&1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
if [ -n "${NGINX_VER}" ] && dpkg --compare-versions "${NGINX_VER}" ge 1.25.1; then
  sed -i -e 's/listen 443 ssl http2;/listen 443 ssl;\n    http2 on;/' "${TMP}"
fi

BACKUP=""
if [ -f "${NGINX_SITE}" ]; then
  BACKUP="${NGINX_SITE}.bak-$(date +%Y%m%d-%H%M%S)"
  cp "${NGINX_SITE}" "${BACKUP}"
fi
install -m 644 "${TMP}" "${NGINX_SITE}"
rm -f "${TMP}"
ln -sf "${NGINX_SITE}" /etc/nginx/sites-enabled/crmdetroid.conf

if nginx -t; then
  systemctl reload nginx
  echo "✅ Конфиг Nginx обновлён (${DOMAIN}${WWW_NAME:+, ${WWW_NAME}})"
  [ -n "${BACKUP}" ] && echo "   Предыдущий конфиг: ${BACKUP}"
else
  echo "!! Новый конфиг не прошёл проверку — возвращаю прежний." >&2
  if [ -n "${BACKUP}" ]; then
    cp "${BACKUP}" "${NGINX_SITE}"
    nginx -t && systemctl reload nginx
  fi
  exit 1
fi
