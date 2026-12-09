# Деплой CRM «Детроид» на чистый сервер — пошагово

Инструкция для человека, который настраивает сервер впервые.
Весь код берётся из рабочей ветки **`arena/176fe04c-newcrm`** (`main` не используется).

Займёт ~30 минут, из них ~10 — ожидание сборки.

---

## Шаг 0. Что нужно заранее

| Что | Требования |
| --- | --- |
| **VPS-сервер** | Ubuntu **24.04** (или 22.04) LTS, 2 vCPU, **2–4 ГБ RAM**, 20+ ГБ SSD. Подойдёт любой провайдер (Timeweb, Selectel, REG.RU, Hetzner и т.п.) |
| **Домен** | `crmdetroid.ru` + доступ к панели управления DNS (у регистратора) |
| **Компьютер** | Терминал: на Windows — PowerShell, на macOS/Linux — «Терминал» |

---

## Шаг 1. SSH-ключ (на своём компьютере)

Ключ безопаснее пароля. Если ключ уже есть (`~/.ssh/id_ed25519.pub`) — пропустите.

```bash
ssh-keygen -t ed25519 -C "crm-detroid"
# на все вопросы можно просто нажать Enter
```

Показать публичный ключ (его нужно вставить в панели провайдера):

```bash
# macOS / Linux
cat ~/.ssh/id_ed25519.pub
# Windows PowerShell
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

---

## Шаг 2. Создать сервер у провайдера

1. Образ: **Ubuntu 24.04 LTS**.
2. Тариф: от 2 ГБ RAM.
3. В разделе «SSH-ключи» добавьте ключ из шага 1.
4. После создания запишите **IP-адрес** сервера (например, `203.0.113.10`).

---

## Шаг 3. Настроить DNS домена

В панели DNS регистратора домена `crmdetroid.ru` создайте две записи:

| Тип | Имя (хост) | Значение | TTL |
| --- | --- | --- | --- |
| A | `@` | IP сервера | 600 |
| A | `www` | IP сервера | 600 |

Если раньше были другие A/AAAA-записи для `@` и `www` — удалите их.

Проверка (обновление DNS занимает от 5 минут до нескольких часов):

```bash
nslookup crmdetroid.ru
nslookup www.crmdetroid.ru
# должны вернуть IP вашего сервера
```

> Не дожидаясь DNS, можно продолжать: скрипт можно запустить с `SKIP_SSL=1`
> (сайт заработает по `http://IP`), а потом перезапустить для выпуска SSL.

---

## Шаг 4. Подключиться к серверу

```bash
ssh root@<IP_СЕРВЕРА>
```

При первом подключении ответьте `yes`. Если провайдер выдал пароль root
(без ключа) — введите его.

---

## Шаг 5. Запустить установку (одна команда)

На сервере:

```bash
curl -fsSL -o server-setup.sh \
  https://raw.githubusercontent.com/Roses1s/newcrm/arena/176fe04c-newcrm/scripts/server-setup.sh

DOMAIN=crmdetroid.ru CERTBOT_EMAIL=ваш@email.ru bash server-setup.sh
```

Варианты:
- DNS ещё не обновился → добавьте `SKIP_SSL=1`, потом запустите ещё раз без него.
- Нет записи для `www` → добавьте `WITH_WWW=0`.

### Что делает скрипт

| Шаг | Действие |
| --- | --- |
| 0 | Обновляет систему; при RAM < 3,5 ГБ создаёт swap 2 ГБ (иначе сборка падает) |
| 1 | Создаёт пользователя `crm` (с вашим SSH-ключом) |
| 2 | Файрвол UFW: открыты только SSH, 80, 443 |
| 3 | Docker + Docker Compose |
| 4 | Nginx + Certbot |
| 5 | Клонирует ветку `arena/176fe04c-newcrm` в `/home/crm/newcrm`, создаёт `.env` со случайными паролями |
| 6 | Собирает и запускает контейнеры (приложение + PostgreSQL) — **5–15 минут** |
| 7 | Заполняет демо-данными, если база пустая |
| 8 | Выпускает SSL Let's Encrypt, включает HTTPS и автопродление |

В конце будет `✅ Готово! CRM «Детроид»: https://crmdetroid.ru`.

Скрипт безопасно запускать повторно — данные и пароли не перезаписываются.

---

## Шаг 6. Проверить

1. Откройте **https://crmdetroid.ru** — должна открыться страница входа.
2. Войдите: `admin@detroid.ru` / `admin123`.

---

## Шаг 7. Сменить демо-пароли — обязательно!

Сайт открыт в интернете, демо-пароли публичны. Проще всего — в самой CRM:
войдите админом → меню профиля → **«Профиль»** → «Смена пароля»; пароли
менеджеров — в разделе **«Пользователи»** → ключ «Задать новый пароль».

Или командой на сервере:

```bash
su - crm
cd ~/newcrm
./scripts/set-password.sh admin@detroid.ru
./scripts/set-password.sh manager1@detroid.ru
./scripts/set-password.sh manager2@detroid.ru
# пароль скрипт спросит сам (ввод не виден)
```

---

## Шаг 8 (рекомендуется). Закрыть вход root по паролю

Сначала **в новом окне терминала** убедитесь, что вход как `crm` работает:

```bash
ssh crm@<IP_СЕРВЕРА>
sudo whoami   # должно вывести root
```

Только после этого на сервере:

```bash
sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config
sudo systemctl restart ssh
```

---

## Шаг 9 (рекомендуется). Ежедневный бэкап БД

```bash
su - crm
mkdir -p ~/backups
crontab -e
# добавьте строку (бэкап в 3:00, хранить 14 дней):
0 3 * * * cd ~/newcrm && docker compose exec -T db pg_dump -U crm_user crmdetroid | gzip > ~/backups/crm-$(date +\%F).sql.gz && find ~/backups -name '*.sql.gz' -mtime +14 -delete
```

**Файлы из чаттера** (скрепка на странице лида) хранятся не в БД, а в
Docker-томе `uploads` (`/app/uploads` в контейнере). Добавьте в тот же
`crontab` вторую строку — архив файлов в 3:30, хранить 14 дней:

```bash
30 3 * * * cd ~/newcrm && docker compose exec -T app tar czf - -C /app/uploads . > ~/backups/files-$(date +\%F).tar.gz && find ~/backups -name 'files-*.tar.gz' -mtime +14 -delete
```

Периодически копируйте `~/backups` на другой компьютер/хранилище.

---

## Обновление после новых коммитов

```bash
ssh crm@<IP_СЕРВЕРА>
~/newcrm/scripts/deploy.sh
```

Подтягивает текущую ветку сервера (`arena/176fe04c-newcrm`), **делает
резервную копию БД** в `~/newcrm/backups/` (хранятся 10 последних) и
копию файлов чаттера `backups/uploads-ДАТА.tar.gz` (с 0.19.10; хранятся 5
последних), пересобирает и перезапускает. После успешного обновления удаляет
старые образы Docker и кэш сборки старше недели (с 0.19.13). Данные сохраняются.

Под root то же самое: `sudo -u crm /home/crm/newcrm/scripts/deploy.sh`.

### Если менялся конфиг Nginx (`nginx/crmdetroid.conf`)

После `deploy.sh` примените его (от root):

```bash
bash /home/crm/newcrm/scripts/update-nginx.sh
```

Скрипт сохранит старый конфиг рядом (`*.bak-ДАТА`), проверит новый
(`nginx -t`) и, если что-то не так, вернёт прежний — сайт не упадёт.

### Восстановление из резервной копии

```bash
cd /home/crm/newcrm
ls -lt backups/
gunzip -c backups/db-ДАТА.sql.gz | docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

(Восстанавливать — в пустую БД; при необходимости сначала обратитесь к
разработчику.)

Файлы чаттера (копия распаковывается поверх тома; файлы, которых нет в копии,
не удаляются):

```bash
docker compose exec -T app tar -C /app/uploads -xzf - < backups/uploads-ДАТА.tar.gz
```

### Кто что удалил

```bash
cd /home/crm/newcrm && sudo -u crm docker compose logs app | grep "AUDIT:"
```

Строка: время (UTC) | действие | email (роль) | что удалено. Лог — до следующего
`deploy.sh` (контейнер пересоздаётся).

### Переход сервера на другую ветку (однократно)

Каждый новый чат Arena работает в своей ветке. Когда рабочая ветка меняется,
сервер нужно один раз переключить на неё. Новую ветку называет агент, и он
же вписывает её в `docs/STATUS.md`:

```bash
sudo -u crm env BRANCH=<новая ветка> /home/crm/newcrm/scripts/deploy.sh
```

Дальше достаточно обычного `deploy.sh`: он обновляет ту ветку, на которой
стоит клон. Прежние ветки остаются архивом.
Пример прошлого перехода: `arena/21e7f483-newcrm` → `arena/176fe04c-newcrm`.

---

## Если что-то пошло не так

| Симптом | Что делать |
| --- | --- |
| `Certbot failed` / `unauthorized` / `NXDOMAIN` | DNS ещё не указывает на сервер. Проверьте `nslookup crmdetroid.ru`, подождите, запустите скрипт снова |
| Ошибка при скачивании образов (`docker.io`, `toomanyrequests`, `403`, timeout) | Docker Hub недоступен. Создайте `/etc/docker/daemon.json` с `{"registry-mirrors": ["https://mirror.gcr.io"]}`, затем `systemctl restart docker` и снова запустите скрипт |
| Сборка падает с `Killed` / `JavaScript heap out of memory` | Мало памяти: проверьте `free -h` (должен быть swap) или возьмите тариф с 4 ГБ |
| «Приложение не поднялось за 5 минут» | `cd /home/crm/newcrm && docker compose logs --tail=100 app` — пришлите вывод |
| `502 Bad Gateway` в браузере | Контейнер упал: `docker compose ps`, затем `docker compose logs app` |
| Не пускает с верным паролем | Очистите cookie сайта / откройте в режиме инкогнито; проверьте пароль через `set-password.sh` |

Полезные команды (из `/home/crm/newcrm`):

```bash
docker compose ps              # статус контейнеров
docker compose logs -f app     # логи приложения (Ctrl+C — выход)
docker compose restart app     # перезапуск приложения
```
