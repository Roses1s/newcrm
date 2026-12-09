// Страница заявки (0.13): полоса статусов, карточки с полями (редактируются
// сразу, как на странице лида), действия в шапке.
// Чаттер — LeadChatter с orderId. Маршрут (0.15.0) — точки загрузки и
// выгрузки: город, улица, ответственный; «+ Добавить город» — ещё точка.
//
// С 0.19.9 разбита на части (раньше — один order-page.tsx на 1470 строк):
//   header.tsx     — «Копировать заявку», статусы, «⋯», номер, дата создания;
//   info-cards.tsx — карточки с полями и сохранение по одному полю;
//   route.tsx      — точки маршрута;
//   carrier.tsx    — «Перевозчик» / «ИНН перевозчика» с подсказками;
//   items.tsx      — позиции заказа (цены, налоги, маржа) и комментарий;
//   pills.tsx      — значение пилюлей (тип кузова, город);
//   fields.tsx     — строки и поля карточек, useCommitInput, типы полей.

export {
  OrderCopyButton,
  OrderCreatedDate,
  OrderHeaderActions,
  OrderNumberTitle,
  OrderStatusStrip,
} from "./header";
export { OrderInfoCards } from "./info-cards";
export { ORDER_PRODUCT } from "./items";
