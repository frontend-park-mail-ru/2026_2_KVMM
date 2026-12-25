import { escapeHtml as esc } from "@nexly/utils";
import type { Game, Match } from "../../modules/weekly";

export const button = (action: string, label: string, style = "outline") =>
  `<button type="button" class="button button_${style}" data-week="${esc(action)}">${esc(label)}</button>`;

/**
 * Подпись кнопки в чате.
 * @param match Состояние знакомства.
 * @returns Название следующего действия.
 */
export function activityLabel(match: Match): string {
  if (match.daily) {
    return { self: "Вопрос дня", waiting: "Ждём ответ", results: "Ответы", skipped: "Пропущено" }[match.daily.stage];
  }
  if (!match.game) { return "Прогресс"; }
  return {
    start: "Начать финал", self: "Ответить", wait_self: "Ждём ответ",
    guess: "Угадать", wait_results: "Ждём ответ", results: "Итоги",
  }[match.game.stage];
}

/**
 * Показывает вопрос дня или ответы пары.
 * @param match Знакомство с вопросом дня.
 * @returns Разметка вопроса.
 */
export function daily(match: Match): string {
  const day = match.daily!;
  const { prompt, format, choices } = day.question;
  const header = `<p class="week__prompt">${esc(prompt)}</p>`;
  if (day.stage === "skipped") { return header + "<p>Сегодня вопрос пропущен.</p>"; }
  if (day.stage === "waiting") {
    return header + "<p>Ответ сохранён. Когда собеседник ответит, вы увидите оба ответа.</p>";
  }
  if (day.stage === "results") {
    return `${header}
      <div class="week__answer"><strong>Вы</strong><p>${esc(day.mine ?? "")}</p></div>
      <div class="week__answer"><strong>@${esc(match.peer.nickname)}</strong><p>${esc(day.peer ?? "")}</p></div>
      <small>+${day.xp} XP за совместный ответ</small>
      ${button("discuss", "Обсудить", "primary")}`;
  }
  const field = format === "text"
    ? '<textarea maxlength="500" rows="3" placeholder="Ваш ответ" aria-label="Ваш ответ"></textarea>'
    : `<div class="week__choices" role="group" aria-label="${esc(prompt)}">
      ${format === "multi" ? "<small>Можно выбрать несколько вариантов</small>" : ""}
      ${format === "scale" ? "<small>1 — совсем нет, 5 — очень</small>" : ""}
      ${choices.map((choice, index) => `<label><input name="daily" type="${format === "multi" ? "checkbox" : "radio"}" value="${index + 1}"> ${esc(choice)}</label>`).join("")}
    </div>`;
  return `${header}${field}<div class="week__actions">
    ${button("answer", "Ответить", "primary")}${button("skip", "Пропустить")}
  </div>`;
}

function result(game: Game, page: number): string {
  const question = game.questions[page];
  if (!question?.reveal) { return ""; }
  const label = (n: number) => n ? esc(question.choices[n - 1]) : "Пропуск";
  const pair = (answer: number, guess: number, name: string) => `<div class="week__answer">
    <strong>${name}${answer && answer === guess ? ' <span class="week__spark">🔥 Угадано</span>' : ""}</strong>
    <p>Ответ — ${label(answer)}</p><p>Прогноз — ${label(guess)}</p></div>`;
  const [mine, peer, myGuess, peerGuess] = question.reveal;
  return `<small>Результаты · ${page + 1} из ${game.questions.length}</small>
    <strong>${esc(question.prompt)}</strong>${pair(mine, peerGuess, "Вы")}${pair(peer, myGuess, "Собеседник")}
    <div class="week__actions">${page ? button("back", "Назад") : ""}
    ${page + 1 < game.questions.length ? button("next", "Дальше", "primary") : button("close", "К итогам", "primary")}</div>`;
}

/**
 * Показывает текущий шаг финальной игры.
 * @param game Состояние игры.
 * @param answers Выбранные варианты текущего этапа.
 * @param page Номер результата или −1 для итогов.
 * @returns Разметка игры.
 */
export function play(game: Game, answers: number[], page: number): string {
  if (game.stage === "start") {
    return `<p>Сначала ответьте за себя, затем попробуйте угадать ответы собеседника.</p>${button("start", "Начать игру", "primary")}`;
  }
  if (game.stage === "wait_results" || game.stage === "wait_self") {
    return "<p>Ваши ответы приняты. Ждём собеседника.</p>";
  }
  if (game.stage === "results") {
    if (page >= 0) { return result(game, page); }
    const score = game.total ? `Угадано ${game.hits} из ${game.total}` : "Все вопросы пропущены";
    return `<strong>${score}</strong>${button("reveal", "Открыть ответы", "primary")}`;
  }
  const index = answers.length;
  const question = game.questions[index];
  if (!question) {
    return `<p>После подтверждения изменить ответы нельзя.</p><div class="week__actions">
      ${button("undo", "Назад")}${button("submit", "Подтвердить", "primary")}</div>`;
  }
  const stage = game.stage === "guess" ? "Угадайте ответ собеседника" : "Ответьте за себя";
  return `<small>${stage} · ${index + 1} из ${game.questions.length}</small>
    <strong>${esc(question.prompt)}</strong>
    ${question.choices.map((value, i) => button("pick:" + (i + 1), value)).join("")}
    <div class="week__actions">${index ? button("undo", "Назад") : ""}${button("pick:0", "Пропустить", "neutral")}</div>`;
}
