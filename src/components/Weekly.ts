import { escapeHtml as esc } from "@nexly/utils";
import { social } from "../modules/social";
import { user } from "../modules/user";
import type { Match, WeeklyAction } from "../modules/weekly";
import { activityLabel, button, daily, play } from "./weekly/activity";
import { card, feedCard, flame, history, metrics, progress, waiting } from "./weekly/card";
import { readDraft, saveDraft } from "./weekly/draft";

type Mode = "friends" | "feed" | "chat" | "list";

function update(element: HTMLElement, markup: string): void {
  if (element.dataset.view === markup) { return; }
  element.dataset.view = markup;
  element.innerHTML = markup;
}

function attachToChat(root: HTMLElement, box: HTMLElement, mode: Mode, room: string, match?: Match): boolean {
  if (!match?.chat || (room && room !== match.chat) || !["active", "final"].includes(match.status)) {
    box.remove();
    return false;
  }
  const row = mode === "chat" ? root.querySelector(".conversation__header")
    : root.querySelector(`[data-uid="${CSS.escape(match.chat)}"] .chat-list__person`);
  if (!row) { box.remove(); return false; }
  if (box.parentElement !== row) { row.append(box); }
  const day = match.status === "final" ? "Финал" : `${match.day}/${match.duration}`;
  const label = activityLabel(match);
  update(box, mode === "list" ? `Знакомство недели · ${flame(match)} · ${day}`
    : `<button type="button" class="week__trigger" data-week="open" aria-haspopup="dialog"
      aria-label="${label} · Знакомство недели · ${day} · Серия ${match.streak}">${flame(match)}<span>${label}</span></button>`);
  return true;
}

function renderActivity(dialog: HTMLDialogElement, match: Match, answers: number[], page: number): void {
  const title = match.daily ? "Вопрос дня" : match.game ? "Угадай меня" : "Прогресс";
  const content = match.daily ? daily(match) : match.game ? play(match.game, answers, page)
    : `<p>Сегодня свободный день. Общайтесь в чате, а после недели вас ждёт игра «Угадай меня».</p>${metrics(match)}`;
  const day = match.status === "final" ? "Финал" : `День ${match.day} из ${match.duration}`;
  const stats = dialog.querySelector<HTMLElement>(".week__stats")!;
  update(stats, `<small>${day} · ${match.xp} XP</small>${progress(match)}`);
  dialog.querySelector("header strong")!.textContent = title;
  const body = dialog.querySelector<HTMLElement>(".week__content")!;
  if (body.dataset.view !== content) {
    update(body, content);
    dialog.scrollTop = 0;
  }
}

/**
 * Подключает знакомство к странице и сохраняет черновики при обновлении прогресса.
 * @param root Контейнер страницы.
 * @param mode Место размещения.
 * @param room UUID открытого чата.
 * @returns Отписка при смене страницы.
 */
export function mountWeekly(root: HTMLElement, mode: Mode, room = ""): () => void {
  const box = document.createElement("section");
  box.className = "week week_" + mode;
  const messaging = mode === "list" || mode === "chat";
  if (!messaging) { root.prepend(box); }
  const dialog = document.createElement("dialog");
  dialog.className = "week week_activity";
  dialog.setAttribute("aria-label", "Знакомство недели");
  dialog.innerHTML = `<header><strong></strong><button type="button" data-week="dismiss" aria-label="Закрыть">×</button></header>
    <div class="week__box"><div class="week__stats"></div><div class="week__content"></div>
      <small role="status"></small><a data-link href="/friends">К знакомству</a>
    </div>`;
  let past: Match | undefined;
  let page = -1;
  let key = "";
  let answers: number[] = [];
  let note = "";
  let disposed = false;
  const render = (): void => {
    const match = past ?? social.match;
    const prefs = social.settings?.matching;
    if (mode === "feed") {
      box.hidden = !social.enabled || !social.ready || !prefs?.enabled || Boolean(prefs.paused);
      if (!box.hidden) { update(box, feedCard(match, prefs)); }
      return;
    }
    if (messaging) {
      if (!attachToChat(root, box, mode, room, match)) {
        dialog.close();
        dialog.remove();
        return;
      }
      if (mode === "list") { return; }
      if (!dialog.isConnected) { document.body.append(dialog); }
    }
    box.hidden = !user.isAuthorized || !social.ready || (!social.enabled && !match && !social.history.length);
    if (box.hidden) { return; }
    const game = match?.game;
    const next = `weekly:${user.profile?.uid}:${match?.id}:${game?.round}:${game?.stage}`;
    if (key !== next) {
      key = next;
      page = -1;
      answers = readDraft(key, game);
    }
    if (mode === "chat" && match) {
      renderActivity(dialog, match, answers, page);
      dialog.querySelector('[role="status"]')!.textContent = note;
      return;
    }
    const details = box.querySelector("details")?.open;
    const gameView = past && game?.stage === "results" ? play(game, answers, page) : "";
    update(box, `<div class="week__heading"><h2>Знакомство недели</h2>
      ${social.enabled ? '<a href="/settings?section=matching" data-link>Настройки</a>' : ""}</div>
      ${past ? button("current", "К текущему знакомству") : ""}
      ${match ? card(match, user.profile!, gameView) : social.enabled ? waiting(prefs) : ""}
      <small role="status">${esc(note)}</small>${history(social.history)}`);
    const list = box.querySelector("details");
    if (list && details) { list.open = true; }
  };

  const send = async (action: string, match: Match): Promise<void> => {
    const id = match.id;
    let params: WeeklyAction;
    switch (action) {
      case "answer": {
        const text = dialog.querySelector("textarea")?.value.trim();
        const choices = Array.from(dialog.querySelectorAll<HTMLInputElement>("input:checked"), input => Number(input.value));
        if (!text && !choices.length) {
          note = "Введите или выберите ответ";
          return;
        }
        params = { action, id, round: match.day, text, answers: choices };
        break;
      }
      case "skip": params = { action, id, round: match.day }; break;
      case "submit":
        if (!match.game) { return; }
        params = { action, id, round: match.game.round, guess: match.game.stage === "guess", answers };
        break;
      case "accept":
      case "decline":
      case "cancel":
      case "friend":
      case "finish":
      case "start": params = { action, id }; break;
      default: return;
    }
    const draftKey = key;
    dialog.inert = box.inert = true;
    try {
      note = await social.act(params);
      if (!note && action === "submit") { saveDraft(draftKey, []); }
    } finally {
      dialog.inert = box.inert = false;
    }
  };

  dialog.onclick = box.onclick = async (event: MouseEvent) => {
    const target = (event.target as Element).closest<HTMLButtonElement>("[data-week]");
    const [action, arg] = target?.dataset.week?.split(":") ?? [];
    if (!action || box.inert) { return; }
    const match = past ?? social.match;
    note = "";
    switch (action) {
      case "open":
        dialog.showModal();
        dialog.scrollTop = 0;
        return;
      case "dismiss": dialog.close(); return;
      case "discuss":
        dialog.close();
        root.querySelector<HTMLTextAreaElement>(".conversation__input")?.focus();
        return;
      case "pick":
      case "undo":
        if (action === "undo") { answers.pop(); }
        else { answers.push(Number(arg)); }
        saveDraft(key, answers);
        break;
      case "past":
        box.inert = true;
        past = await social.past(arg);
        box.inert = false;
        if (!past) { note = "Не удалось открыть знакомство"; }
        break;
      case "current": past = undefined; break;
      case "reveal": page = 0; break;
      case "back": page--; break;
      case "next": page++; break;
      case "close": page = -1; break;
      default:
        if (!match || past) { return; }
        if (["cancel", "finish"].includes(action) && !window.confirm("Завершить знакомство? История сообщений сохранится.")) { return; }
        await send(action, match);
    }
    if (!disposed) { render(); }
  };
  const observer = new MutationObserver(render);
  if (messaging) { observer.observe(root, { childList: true, subtree: true }); }
  const off = social.subscribe(render);
  return () => {
    disposed = true;
    off();
    observer.disconnect();
    dialog.close();
    dialog.remove();
    box.remove();
  };
}
