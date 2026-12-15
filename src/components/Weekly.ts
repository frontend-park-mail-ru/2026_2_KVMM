import { escapeHtml as esc } from "@nexly/utils";
import { social } from "../modules/social";
import type { Game, Match } from "../modules/social";
import { user } from "../modules/user";
import { avatarTemplate } from "../modules/avatar";
import { postRuntime } from "../modules/postRuntime";

const button = (action: string, label: string, style = "outline") =>
  `<button type="button" class="button button_${style}" data-week="${action}">${esc(label)}</button>`;
const link = (url: string, label: string) =>
  `<a class="button button_primary" href="${esc(url)}" data-link>${esc(label)}</a>`;

function progress(m: Match): string {
  return `<div class="week__progress" aria-label="Дней общения: ${m.days.length} из ${m.duration}">
    ${Array.from({length: m.duration}, (_, i) => `<i class="${m.days.includes(i + 1) ? "lit" : ""}"></i>`).join("")}</div>`;
}

function identity(m: Match): string {
  const me = user.profile!;
  return `<div class="week__pair"><div>${avatarTemplate("week", me.nickname, me.avatar_urls?.[0] ?? "")}
    ${avatarTemplate("week", m.peer.nickname, m.peer.avatar_url ?? "")}</div>
    <a data-link href="/profile/${esc(m.peer.uid)}">@${esc(m.peer.nickname)}</a></div>`;
}

function result(g: Game, index: number): string {
  const q = g.questions[index];
  if (!q?.reveal) {return "";}
  const label = (n: number) => n ? esc(q.choices[n - 1]) : "Пропуск";
  const pair = (a: number, b: number, name: string) => `<div class="week__answer">
    <strong>${name}${a && a === b ? ' <span class="week__spark">🔥 Угадано</span>' : ""}</strong>
    <p>Ответ — ${label(a)}</p><p>Прогноз — ${label(b)}</p></div>`;
  const [a,b,x,y] = q.reveal;
  return `<p>Результаты · ${index+1} из ${g.questions.length}</p><strong>${esc(q.prompt)}</strong>
    ${pair(a,y,"Вы")}${pair(b,x,"Собеседник")}
    <div class="week__actions">${index ? button("back","Назад") : ""}
    ${index+1 < g.questions.length ? button("next","Дальше","primary") : button("close","К итогам","primary")}</div>`;
}

function play(g: Game, answers: number[], page: number): string {
  const title = g.round ? "Угадай меня" : "Мы на одной волне?";
  if (g.stage === "start") {return button("start",title,"primary");}
  if (g.stage === "wait_results" || g.stage === "wait_self") {
    return `<p>${title} · Ваши ответы приняты. Ждём собеседника.</p>`;
  }
  if (g.stage === "results") {
    return page < 0 ? button("reveal", "Открыть ответы") : result(g,page);
  }
  const i = answers.length;
  const q = g.questions[i];
  return `<strong>${title}</strong>
    <p>${g.stage === "guess" ? "Предскажите ответ собеседника" : "Ответьте за себя"} · ${Math.min(i+1,g.questions.length)} из ${g.questions.length}</p>
    ${q ? `<strong>${esc(q.prompt)}</strong>${q.choices.map((v,n) => button("pick:"+ (n+1),v)).join("")}
    <div class="week__actions">${i ? button("undo","Назад") : ""}${button("pick:0","Пропустить")}</div>`
    : `<p>После подтверждения изменить ответы нельзя.</p><div class="week__actions">${button("undo","Назад")}${button("submit","Подтвердить","primary")}</div>`}`;
}

function summary(m: Match): string {
  const g = m.game;
  const finished = g?.stage === "results";
  return `<strong>Ваши ${m.duration} дн. вместе</strong>
    <div class="week__metrics"><span>🔥 Рекорд ${m.best}</span><span>Дней общения ${m.days.length}</span>
    <span>Заданий ${m.tasks}</span><span>${m.xp} XP</span></div>
    ${finished ? `<p>${g.total ? `Угадано ${g.hits} из ${g.total} · ${Math.round(100*g.hits/g.total)}%` : "Все вопросы пропущены"}</p>` : "<p>Финальное испытание не пройдено</p>"}`;
}

function card(m: Match, compact: boolean, game: string): string {
  if (m.status === "pending") {
    if (compact) {return `<p>${m.accepted ? "Ждём взаимного согласия" : "Есть предложение познакомиться"}</p>${link("/friends","Посмотреть")}`;}
    return `${identity(m)}<p>${m.peer.common.length ? "Общие интересы · "+esc(m.peer.common.join(", ")) : "Подбор по предпочтениям общения"}</p>
    <small>Предложение до ${social.date(m.expires)}</small>
    <div class="week__actions">${m.accepted ? "Ждём взаимного согласия" : button("accept","Познакомиться","primary")}${button("decline","Не в этот раз")}</div>`;
  }
  const active = m.status === "active";
  const final = m.status === "final";
  const stats = `${identity(m)}${progress(m)}<p>🔥 ${m.streak} · День ${m.day} из ${m.duration} · ${m.xp} XP</p>`;
  if (compact) {return stats + (active ? link("/chats/"+m.chat,"В чат") : link("/friends","К итогам"));}
  return `${stats}
    ${m.chat ? link("/chats/"+m.chat,"Открыть диалог") : ""}
    ${active && m.task ? `<div class="week__box"><strong>Идея для разговора</strong><p>${esc(m.task)}</p>
    ${m.task_done ? "Вы отметили задание выполненным" : button("task","Выполнено")}</div>` : ""}
    ${final ? `<p>Финал до ${social.date(m.final_until)}</p>` : ""}
    ${game ? `<div class="week__box">${game}</div>` : ""}
    ${!active ? summary(m) : ""}
    ${final ? `<p>${m.friends ? "Вы уже друзья" : "Семь дней — только начало?"}</p>
    <div class="week__actions">${m.voted ? "Выбор сохранён" : `${m.friends ? "" : button("friend","Добавить в друзья","primary")}${button("finish","Завершить знакомство")}`}</div>` : ""}
    ${active ? button("cancel","Завершить досрочно","danger") : ""}`;
}

function waiting(compact: boolean): string {
  const prefs = social.settings?.matching;
  if (!prefs?.enabled || prefs.paused) {
    return `<p>${prefs?.paused ? "Подбор на паузе" : "Находите новых друзей по интересам. Семь дней для общения вдвоём."}</p>${link("/settings?section=matching",prefs?.paused ? "Настроить" : "Подключить")}`;
  }
  const manual = prefs.frequency === "manual" && !prefs.requested_at;
  const later = Date.parse(String(prefs.next_at)) > Date.now()+30000;
  return `<p>${manual ? "Подбор по запросу" : later ? "Следующий подбор" : "Ищем подходящего собеседника"}</p>
    ${later ? `<small>Не раньше ${social.date(String(prefs.next_at))}</small>` : ""}
    ${compact ? link("/friends","Подробнее") : button("request","Запросить подбор","primary")}`;
}

/**
 * Связывает карточку знакомства с текущим экраном.
 * @param root Колонка или страница чатов.
 * @param mode Место размещения.
 * @param room UUID текущего чата.
 * @returns Функция отключения подписок.
 */
export function mountWeekly(root: HTMLElement, mode: "friends"|"feed"|"chat"|"list", room = ""): () => void {
  const box = document.createElement("section");
  box.className = "week week_"+mode;
  let past: Match | undefined;
  let page = -1;
  let key = "";
  let answers: number[] = [];
  let note = "";
  const compact = mode === "feed";
  const messaging = mode === "list" || mode === "chat";
  if (!messaging) {root.prepend(box);}
  const render = (): void => {
    const m = past ?? social.match;
    if (messaging) {
      const row = mode === "chat" ? root.querySelector(".conversation__header") :
        root.querySelector(`[data-uid="${m?.chat}"] .chat-list__person`);
      if (!m?.chat || !row || (room && room !== m.chat)) {box.remove();return;}
      if (box.parentElement !== row) {row.append(box);}
      const label = `🔥 ${m.streak} · ${m.status === "final" ? "Финал" : m.day+"/"+m.duration}`;
      const markup = mode === "list" ? `Знакомство недели · ${label}` :
        `<a data-link href="/friends" title="Задания и управление знакомством">${label} ›${progress(m)}</a>`;
      if (box.dataset.view !== markup) {box.dataset.view = markup;box.innerHTML = markup;}
      return;
    }
    box.hidden = !user.isAuthorized || !social.ready || (!social.enabled && !m && (compact || !social.history.length));
    if (box.hidden) {return;}
    const g = m?.game;
    const next = `weekly:${user.profile?.uid}:${m?.id}:${g?.round}:${g?.stage}`;
    if (next !== key) {
      key = next;page = -1;answers = [];
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) ?? "[]");
        if (Array.isArray(saved) && saved.length <= (g?.questions?.length ?? 0)) {answers = saved;}
      } catch {answers = [];}
    }
    const showGame = g && (g.stage === "results" || social.enabled && postRuntime.flag(g.round ? "weekly_match_daily_challenges_enabled" : "weekly_match_final_game_enabled"));
    box.innerHTML = `<div class="week__heading"><h2>Знакомство недели</h2>${compact ? "" : '<a href="/settings?section=matching" data-link>Настройки</a>'}</div>
      ${past ? button("current","К текущему знакомству") : ""}
      ${m ? card(m,compact,showGame ? play(g,answers,page) : "") : social.enabled ? waiting(compact) : ""}
      ${m && !compact ? `<details><summary>Безопасность</summary>
      <div class="week__actions">${m.blocked ? "Пользователь заблокирован" : button("block","Заблокировать","danger")}
      ${m.reported ? "Жалоба отправлена" : button("report","Пожаловаться")}</div></details>` : ""}
      <small role="status">${esc(note)}</small>
      ${!compact && social.history.length ? `<details><summary>История знакомств</summary>${social.history.map((h) =>
        button("past:"+h.id,`@${h.nickname} · ${social.date(h.created_at)}`)).join("")}</details>` : ""}`;
  };
  box.onclick = async (e) => {
    const btn = (e.target as Element).closest("button");
    const [action,arg] = btn?.dataset.week?.split(":") ?? [];
    if (!action) {return;}
    const m = past ?? social.match;
    const g = m?.game;
    note = "";
    if (action === "pick" || action === "undo") {
      if (action === "undo") {answers.pop();} else {answers.push(Number(arg));}
      try {sessionStorage.setItem(key,JSON.stringify(answers));} catch { /* Хранилище закрыто. */ }
    } else if (action === "past") {past = await social.past(arg);}
    else if (action === "current") {past = undefined;}
    else if (action === "reveal") {page = 0;}
    else if (action === "back") {page--;}
    else if (action === "next") {page++;}
    else if (action === "close") {page = -1;}
    else {
      if (["cancel","block","finish"].includes(action) && !window.confirm("Завершить знакомство? История сообщений сохранится.")) {return;}
      const reason = action === "report" ? window.prompt("Что случилось? До 500 символов.")?.trim() : "";
      if (action === "report" && !reason) {return;}
      const old = key;
      box.inert = true;
      note = await social.act(action, {id:m?.id,reason,round:g?.round,guess:g?.stage==="guess",answers});
      box.inert = false;
      if (!note) {
        if (action === "submit") {try {sessionStorage.removeItem(old);} catch { /* Хранилище закрыто. */ }}
        if (action === "request") {note = "Запрос принят";}
        if (past) {past = await social.past(past.id);}
      }
    }
    render();
  };
  const observer = new MutationObserver(render);
  if (messaging) {observer.observe(root,{childList:true,subtree:true});}
  const off = social.subscribe(render);

  return () => {off();observer.disconnect();};
}
