// Автотест, часть 01: Вход и сессии, профиль, пользователи (админ). Здесь же — общие для следующих частей ADMIN, MGR2, MGR3, adminId, m1, m2, m3.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { action, check, login, page, userId } from '../lib.mjs';

// ===========================================================================
console.log('\n▶ Вход и сессии');
const bad = await login('admin@detroid.ru', 'wrong-password');
check('неверный пароль — ошибка', bad.data?.error === 'Неверный email или пароль', JSON.stringify(bad.data));
const adm = await login('admin@detroid.ru', 'admin123');
check('вход админа — cookie + редирект на /leads', !!adm.cookie && adm.redirect?.includes('/leads'), JSON.stringify(adm));
let ADMIN = adm.cookie;
let p = await page('/leads', ADMIN);
check('/leads открывается', p.status === 200 && p.html.includes('Лиды'), p.status);
check('страница входа без демо-паролей', !(await page('/login')).html.includes('admin123'));

const loCookie = (await login('admin@detroid.ru', 'admin123')).cookie;
const lo = await page('/api/auth/logout', loCookie);
check('/api/auth/logout → 303 на /login', lo.status === 303 && lo.location === '/login', `${lo.status} ${lo.location}`);
p = await page('/leads', loCookie);
check('/api/auth/logout отзывает сессию', p.status === 307 && (p.location ?? '').includes('/api/auth/logout'), `${p.status} ${p.location}`);
p = await page('/leads', ADMIN);
check('другая сессия после /api/auth/logout жива', p.status === 200, p.status);

console.log('\n▶ Профиль');
let r = await action('updateProfile', [{ name: 'А' }], { cookie: ADMIN, path: '/profile' });
check('слишком короткое имя — ошибка', r.data?.ok === false, JSON.stringify(r.data));
r = await action('updateProfile', [{ name: 'Админ Тестов' }], { cookie: ADMIN, path: '/profile' });
check('смена имени', r.data?.ok === true, JSON.stringify(r.data));
p = await page('/profile', ADMIN);
check('/profile показывает новое имя', p.status === 200 && p.html.includes('Админ Тестов'), p.status);

r = await action('changePassword', [{ currentPassword: 'nope', newPassword: 'NewAdminPass1' }], { cookie: ADMIN, path: '/profile' });
check('неверный текущий пароль — ошибка', r.data?.error === 'Текущий пароль указан неверно', JSON.stringify(r.data));
r = await action('changePassword', [{ currentPassword: 'admin123', newPassword: 'short' }], { cookie: ADMIN, path: '/profile' });
check('короткий новый пароль — ошибка', r.data?.ok === false, JSON.stringify(r.data));

const adminSecondDevice = (await login('admin@detroid.ru', 'admin123')).cookie;
r = await action('changePassword', [{ currentPassword: 'admin123', newPassword: 'NewAdminPass1' }], { cookie: ADMIN, path: '/profile' });
check('смена пароля — ok + новая cookie', r.data?.ok === true && !!r.cookie, JSON.stringify(r.data));
const OLD_ADMIN = ADMIN;
ADMIN = r.cookie;
p = await page('/leads', ADMIN);
check('текущая сессия продолжает работать', p.status === 200, p.status);
p = await page('/leads', adminSecondDevice);
check('сессия на «другом устройстве» завершена', p.status === 307 && p.location?.includes('/api/auth/logout'), `${p.status} ${p.location}`);
p = await page('/leads', OLD_ADMIN);
check('старая cookie этого браузера недействительна', p.status === 307, `${p.status} ${p.location}`);
check('вход со старым паролем невозможен', (await login('admin@detroid.ru', 'admin123')).data?.ok === undefined && !(await login('admin@detroid.ru', 'admin123')).cookie);
check('вход с новым паролем', !!(await login('admin@detroid.ru', 'NewAdminPass1')).cookie);

console.log('\n▶ Пользователи (админ)');
p = await page('/users', ADMIN);
check('/users открывается у админа', p.status === 200 && p.html.includes('Пользователи'), p.status);
const MGR2 = (await login('manager2@detroid.ru', 'manager123')).cookie;
p = await page('/users', MGR2);
check('/users для менеджера → редирект на /leads', p.status === 307 && p.location?.includes('/leads'), `${p.status} ${p.location}`);

r = await action('createUser', [{ name: 'Пётр Новиков', email: 'Manager3@Detroid.ru ', password: 'Manager3Pass', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('создание пользователя (email нормализуется)', r.data?.ok === true && r.data.user.email === 'manager3@detroid.ru', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Дубль', email: 'manager3@detroid.ru', password: 'Manager3Pass', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('дубль email — ошибка', r.data?.error === 'Пользователь с таким email уже существует', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Плохой', email: 'not-an-email', password: 'Manager3Pass', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('некорректный email — ошибка', r.data?.error === 'Некорректный email', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Хакер', email: 'h@detroid.ru', password: 'Manager3Pass', role: 'ADMIN' }], { cookie: MGR2, path: '/users' });
check('менеджер не может создавать пользователей', r.data?.error === 'Доступно только администратору', JSON.stringify(r.data));

let MGR3 = (await login('manager3@detroid.ru', 'Manager3Pass')).cookie;
check('новый менеджер может войти', !!MGR3);

const adminId = await userId('admin@detroid.ru');
const m1 = await userId('manager1@detroid.ru');
const m2 = await userId('manager2@detroid.ru');
const m3 = await userId('manager3@detroid.ru');

r = await action('updateUser', [{ id: adminId, name: 'Админ Тестов', email: 'admin@detroid.ru', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('нельзя сменить собственную роль', r.data?.error === 'Нельзя изменить собственную роль', JSON.stringify(r.data));
r = await action('updateUser', [{ id: m1, name: 'Ирина Соколова', email: 'manager1@detroid.ru', role: 'ADMIN' }], { cookie: ADMIN, path: '/users' });
check('нельзя сделать админом менеджера с лидами', r.data?.ok === false && String(r.data.error).includes('лид'), JSON.stringify(r.data));
r = await action('updateUser', [{ id: m3, name: 'Пётр Новиков-Старший', email: 'manager2@detroid.ru', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('нельзя занять чужой email', r.data?.error === 'Пользователь с таким email уже существует', JSON.stringify(r.data));
r = await action('updateUser', [{ id: m3, name: 'Пётр Новиков-Старший', email: 'petr@detroid.ru', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('редактирование имени и email', r.data?.ok === true && r.data.user.email === 'petr@detroid.ru', JSON.stringify(r.data));

r = await action('resetUserPassword', [{ id: adminId, password: 'Whatever123' }], { cookie: ADMIN, path: '/users' });
check('админ не сбрасывает свой пароль здесь', r.data?.ok === false, JSON.stringify(r.data));
r = await action('resetUserPassword', [{ id: m3, password: 'PetrNewPass1' }], { cookie: ADMIN, path: '/users' });
check('новый пароль сотруднику', r.data?.ok === true, JSON.stringify(r.data));
p = await page('/leads', MGR3);
check('сессия сотрудника завершена после сброса', p.status === 307, `${p.status} ${p.location}`);
MGR3 = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
check('вход с новым паролем и email', !!MGR3);

// Нужны следующим частям теста.
export { ADMIN, MGR2, MGR3, adminId, m1, m2, m3 };
