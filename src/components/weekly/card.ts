import { escapeHtml as esc } from "@nexly/utils";
import { avatarTemplate } from "../../modules/avatar";
import type { Profile } from "../../modules/api";
import type { Fields } from "../../modules/social";
import type { Match, Summary } from "../../modules/weekly";
import { button } from "./activity";

const link = (url: string, label: string) =>
  `<a class="button button_primary" href="${esc(url)}" data-link>${esc(label)}</a>`;

const date = (value: string) => new Date(value).toLocaleString("ru", { dateStyle: "short", timeStyle: "short" });

/**
 * Показывает серию дней с сообщениями от обоих участников.
 * @param match Состояние знакомства.
 * @returns Значок серии и счётчик.
 */
export function flame(match: Match): string {
  const lit = match.days.includes(match.day);
  const title = lit ? "Сегодня вы оба написали" : "Огонёк зажжётся, когда оба напишут сегодня";
  return `<span class="week__flame${lit ? " week__flame_lit" : ""}" title="${title}" role="img" aria-label="${title}">🔥</span> ${match.streak}`;
}

/**
 * Отмечает дни взаимного общения.
 * @param match Состояние знакомства.
 * @returns Шкала прогресса.
 */
export function progress(match: Match): string {
  const days = Array.from({ length: match.duration }, (_, index) =>
    `<i class="${match.days.includes(index + 1) ? "lit" : ""}"></i>`).join("");
  return `<div class="week__progress" aria-label="Дней общения: ${match.days.length} из ${match.duration}">${days}</div>`;
}

/**
 * Сводка по общению и совместным ответам.
 * @param match Состояние знакомства.
 * @returns Разметка показателей.
 */
export function metrics(match: Match): string {
  return `<div class="week__metrics"><span>🔥 Рекорд ${match.best}</span><span>Дней общения ${match.days.length}</span>
    <span>Вопросов вместе ${match.tasks}</span></div>`;
}

function summary(match: Match): string {
  const game = match.game;
  const result = game?.stage === "results"
    ? game.total ? `Угадано ${game.hits} из ${game.total} · ${Math.round(100 * game.hits / game.total)}%` : "Все вопросы пропущены"
    : match.status === "final" ? "" : "Финальная игра не завершена";
  return `${metrics(match)}${result ? `<p>${result}</p>` : ""}`;
}

function later(prefs?: Fields): boolean {
  return Date.parse(String(prefs?.next_at)) > Date.now() + 30000;
}

/**
 * Краткая карточка в ленте.
 * @param match Текущее знакомство, если оно есть.
 * @param prefs Настройки подбора.
 * @returns Ссылка на страницу друзей.
 */
export function feedCard(match: Match | undefined, prefs?: Fields): string {
  let detail = later(prefs) ? "Следующий подбор" : "Ищем собеседника";
  if (match?.status === "pending") {
    detail = match.accepted ? "Ждём согласия" : "Новое предложение";
  } else if (match) {
    detail = match.status === "final" ? "Финал" : `День ${match.day} из ${match.duration}`;
    detail += ` · ${match.xp} XP`;
  }
  return `<a href="/friends" data-link><strong>Знакомство недели</strong><span>${detail}</span></a>`;
}

/**
 * Статус до появления предложения.
 * @param prefs Настройки подбора.
 * @returns Подпись или ссылка на настройки.
 */
export function waiting(prefs?: Fields): string {
  if (!prefs?.enabled || prefs.paused) {
    return `<p>${prefs?.paused ? "Подбор на паузе" : "Семь дней для общения вдвоём."}</p>
      ${link("/settings?section=matching", prefs?.paused ? "Настроить" : "Подключить")}`;
  }
  return later(prefs) ? `<p>Следующий подбор</p><small>Не раньше ${date(String(prefs.next_at))}</small>`
    : "<p>Ищем подходящего собеседника</p>";
}

/**
 * Список прошлых знакомств.
 * @param items Записи истории.
 * @returns Разметка списка.
 */
export function history(items: Summary[]): string {
  if (!items.length) { return ""; }
  return `<details><summary>История знакомств</summary>${items.map((item) =>
    button("past:" + item.id, `@${item.nickname} · ${date(item.created_at)}`)).join("")}</details>`;
}

/**
 * Карточка знакомства на странице друзей.
 * @param match Состояние знакомства.
 * @param me Текущий пользователь.
 * @param game Разметка результатов игры из истории.
 * @returns Разметка карточки.
 */
export function card(match: Match, me: Profile, game: string): string {
  const peer = match.peer;
  const identity = `<div class="week__pair"><div>${avatarTemplate("week", me.nickname, me.avatar_urls?.[0] ?? "")}
    ${avatarTemplate("week", peer.nickname, peer.avatar_url ?? "")}</div>
    <a data-link href="/profile/${encodeURIComponent(peer.uid)}">@${esc(peer.nickname)}</a></div>`;
  if (match.status === "pending") {
    return `${identity}<p>${peer.common.length ? "Общие интересы · " + esc(peer.common.join(", ")) : "Подбор по предпочтениям общения"}</p>
      <small>Предложение до ${date(match.expires)}</small>
      <div class="week__actions">${match.accepted ? "Ждём взаимного согласия" : button("accept", "Познакомиться", "primary")}
      ${button("decline", "Не в этот раз")}</div>`;
  }
  const active = match.status === "active";
  const final = match.status === "final";
  const day = active ? `День ${match.day} из ${match.duration}` : final ? "Финал" : "Знакомство завершено";
  return `${identity}${progress(match)}<p>${flame(match)} · ${day} · ${match.xp} XP</p>
    ${match.chat ? link("/chats/" + encodeURIComponent(match.chat), final ? "К финалу в чате" : "Открыть диалог") : ""}
    ${final ? `<p>Финал до ${date(match.final_until)}</p>` : ""}
    ${game ? `<div class="week__box">${game}</div>` : ""}
    ${active ? button("cancel", "Завершить досрочно", "danger") : summary(match)}
    ${final ? `<p>${match.friends ? "Вы уже друзья" : "Продолжить общение?"}</p>
      <div class="week__actions">${match.voted ? "Выбор сохранён" : `${match.friends ? "" : button("friend", "Добавить в друзья", "primary")}
      ${button("finish", "Завершить знакомство")}`}</div>` : ""}`;
}
