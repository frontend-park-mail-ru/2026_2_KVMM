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

function flame(m: Match): string {
  const lit = m.days.includes(m.day);
  const title = lit ? "Сегодня вы оба написали" : "Огонёк зажжётся, когда оба напишут сегодня";
  return `<span class="week__flame${lit ? " week__flame_lit" : ""}" title="${title}" role="img" aria-label="${title}">🔥</span> ${m.streak}`;
}

function activityLabel(m: Match): string {
  const stage = m.daily?.stage ?? m.game?.stage;
  switch (stage) {
    case "results": return m.daily ? "Ответы" : "Итоги";
    case "waiting":
    case "wait_self":
    case "wait_results": return "Ждём ответ";
    case "skipped": return "Пропущено";
    case "guess": return "Угадать";
    case "start": return "Начать финал";
    case "self": return m.daily ? "Вопрос дня" : "Ответить";
    default: return "Прогресс";
  }
}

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
    <strong>${name}${a && a === b ? ' <span class="week__spark">🔥 Угадано</span>' : a && b ? " · Новый факт" : ""}</strong>
    <p>Ответ — ${label(a)}</p><p>Прогноз — ${label(b)}</p></div>`;
  const [a,b,x,y] = q.reveal;
  return `<p>Результаты · ${index+1} из ${g.questions.length}</p><strong>${esc(q.prompt)}</strong>
    ${pair(a,y,"Вы")}${pair(b,x,"Собеседник")}
    <div class="week__actions">${index ? button("back","Назад") : ""}
    ${index+1 < g.questions.length ? button("next","Дальше","primary") : button("close","К итогам","primary")}</div>`;
}

function play(g: Game, answers: number[], page: number): string {
  const title = "Угадай меня";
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
    <span>Вопросов вместе ${m.tasks}</span><span>${m.xp} XP</span></div>
    ${finished ? `<p>${g.total ? `Угадано ${g.hits} из ${g.total} · ${Math.round(100*g.hits/g.total)}%` : "Все вопросы пропущены"}</p>` : "<p>Финальное испытание не пройдено</p>"}`;
}

function feedCard(m?: Match): string {
  let detail = "Ищем собеседника";
  if (m?.status === "pending") {
    detail = m.accepted ? "Ждём согласия" : "Новое предложение";
  } else if (m) {
    detail = m.status === "final" ? "Финал" : "День " + m.day + " из " + m.duration;
    detail += " · " + m.xp + " XP";
  } else {
    const prefs = social.settings?.matching;
    if (prefs?.frequency === "manual" && !prefs.requested_at) {
      detail = "Запросить подбор";
    } else if (Date.parse(String(prefs?.next_at)) > Date.now() + 30000) {
      detail = "Следующий подбор";
    }
  }
  return `<a href="/friends" data-link><strong>Знакомство недели</strong><span>${detail}</span></a>`;
}

function card(m: Match, game: string): string {
  if (m.status === "pending") {
    return `${identity(m)}<p>${m.peer.common.length ? "Общие интересы · "+esc(m.peer.common.join(", ")) : "Подбор по предпочтениям общения"}</p>
    <small>Предложение до ${social.date(m.expires)}</small>
    <div class="week__actions">${m.accepted ? "Ждём взаимного согласия" : button("accept","Познакомиться","primary")}${button("decline","Не в этот раз")}</div>`;
  }
  const active = m.status === "active";
  const final = m.status === "final";
  const stats = `${identity(m)}${progress(m)}<p>${flame(m)} · День ${m.day} из ${m.duration} · ${m.xp} XP</p>`;
  return `${stats}
    ${m.chat ? link("/chats/"+m.chat,final && m.game ? "К финалу в чате" : "Открыть диалог") : ""}
    ${final ? `<p>Финал до ${social.date(m.final_until)}</p>` : ""}
    ${game ? `<div class="week__box">${game}</div>` : ""}
    ${!active ? summary(m) : ""}
    ${final ? `<p>${m.friends ? "Вы уже друзья" : "Семь дней — только начало?"}</p>
    <div class="week__actions">${m.voted ? "Выбор сохранён" : `${m.friends ? "" : button("friend","Добавить в друзья","primary")}${button("finish","Завершить знакомство")}`}</div>` : ""}
    ${active ? button("cancel","Завершить досрочно","danger") : ""}`;
}

function daily(m:Match):string {
  const d=m.daily;
  if(!d){return "";}
  const q=d.question;
  const header=`<p>${esc(q.prompt)}</p>`;
  if(d.stage==="skipped"){return "<small>Сегодня вопрос пропущен</small>";}
  if(d.stage==="waiting"){return header+"<small>Твой ответ сохранён. Ответ собеседника откроется, когда он тоже ответит.</small>";}
  if(d.stage==="results"){return header+`<p>Вы · ${esc(d.mine ?? "")}</p><p>@${esc(m.peer.nickname)} · ${esc(d.peer ?? "")}</p>
    <small>+${d.xp} общего XP за совместное участие</small>${button("discuss","Обсудить") }`;}
  const field=q.format==="text"?'<textarea maxlength="500" rows="2" placeholder="Твой ответ" aria-label="Твой ответ"></textarea>':
    `<div class="week__actions">${q.choices.map((v,i)=>`<label><input name="daily" type="${q.format==="multi"?"checkbox":"radio"}" value="${i+1}"> ${esc(v)}</label>`).join("")}</div>`;
  return header+field+`<div class="week__actions">${button("answer","Ответить","primary")}${button("skip","Пропустить")}</div>`;
}

function waiting(): string {
  const prefs = social.settings?.matching;
  if (!prefs?.enabled || prefs.paused) {
    return `<p>${prefs?.paused ? "Подбор на паузе" : "Находите новых друзей по интересам. Семь дней для общения вдвоём."}</p>${link("/settings?section=matching",prefs?.paused ? "Настроить" : "Подключить")}`;
  }
  const manual = prefs.frequency === "manual" && !prefs.requested_at;
  const later = Date.parse(String(prefs.next_at)) > Date.now()+30000;
  return `<p>${manual ? "Подбор по запросу" : later ? "Следующий подбор" : "Ищем подходящего собеседника"}</p>
    ${later ? `<small>Не раньше ${social.date(String(prefs.next_at))}</small>` : ""}
    ${button("request","Запросить подбор","primary")}`;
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
  const activity=document.createElement("dialog");
  activity.className="week week_activity";
  activity.setAttribute("aria-label", "Знакомство недели");
  const render = (): void => {
    const m = past ?? social.match;
    if (compact) {
      const prefs = social.settings?.matching;
      box.hidden = !social.enabled || !social.ready || !prefs?.enabled || Boolean(prefs.paused);
      if (!box.hidden) {
        const markup = feedCard(m);
        if (box.dataset.view !== markup) {box.dataset.view = markup;box.innerHTML = markup;}
      }
      return;
    }
    if (messaging) {
      const row = mode === "chat" ? root.querySelector(".conversation__header") :
        root.querySelector(`[data-uid="${m?.chat}"] .chat-list__person`);
      if (!m?.chat || !row || (room && room !== m.chat) || !["active", "final"].includes(m.status)) {
        box.remove();
        activity.close();
        activity.remove();
        return;
      }
      if (box.parentElement !== row) {row.append(box);}
      const label = m.status === "final" ? "Финал" : m.day + "/" + m.duration;
      const caption = activityLabel(m);
      const markup = mode === "list" ? `Знакомство недели · ${flame(m)} · ${label}` :
        `<button type="button" class="week__trigger" data-week="open" aria-haspopup="dialog"
          aria-label="${caption} · Знакомство недели · ${label} · Серия ${m.streak}">${flame(m)}<span>${caption}</span></button>`;
      if (box.dataset.view !== markup) {box.dataset.view = markup;box.innerHTML = markup;}
      if (mode === "list") {return;}
      if (!activity.isConnected) {document.body.append(activity);}
    }
    box.hidden = !user.isAuthorized || !social.ready || (!social.enabled && !m && !social.history.length);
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
    const showGame = g && (g.stage === "results" || social.enabled);
    if(messaging && m){
      const title = m.daily ? "Вопрос дня" : m.status === "final" ? "Угадай меня" : "Знакомство недели";
      const content = m.daily ? daily(m) : showGame ? play(g, answers, page) : "<p>Сегодня можно просто пообщаться.</p>";
      const markup = `<header><strong>${title}</strong><button type="button" data-week="dismiss" aria-label="Закрыть">×</button></header>
        <div class="week__box">
          <small>День ${m.day} из ${m.duration} · ${m.xp} XP</small>${progress(m)}
          ${content}<small role="status">${esc(note)}</small>
          <a data-link href="/friends">К знакомству</a>
        </div>`;
      if (activity.dataset.view !== markup) {
        activity.dataset.view = markup;
        activity.innerHTML = markup;
        activity.scrollTop = 0;
      }
      return;
    }
    box.innerHTML = `<div class="week__heading"><h2>Знакомство недели</h2>${!postRuntime.settingsEnabled ? "" : '<a href="/settings?section=matching" data-link>Настройки</a>'}</div>
      ${past ? button("current","К текущему знакомству") : ""}
      ${m ? card(m,past && showGame ? play(g,answers,page) : "") : social.enabled ? waiting() : ""}
      <small role="status">${esc(note)}</small>
      ${social.history.length ? `<details><summary>История знакомств</summary>${social.history.map((h) =>
        button("past:"+h.id,`@${h.nickname} · ${social.date(h.created_at)}`)).join("")}</details>` : ""}`;
  };
  activity.onclick = box.onclick = async (e:MouseEvent) => {
    const btn = (e.target as Element).closest("button");
    const [action,arg] = btn?.dataset.week?.split(":") ?? [];
    if (!action) {return;}
    const m = past ?? social.match;
    const g = m?.game;
    note = "";
    if (action === "open") {
      activity.showModal();
      activity.scrollTop = 0;
      return;
    }
    if (action === "dismiss") {activity.close();return;}
    if(action==="discuss"){
      activity.close();
      root.querySelector<HTMLTextAreaElement>(".conversation__input")?.focus();
      return;
    }
    if(action==="answer" || action==="skip"){
      const text=activity.querySelector("textarea")?.value.trim();
      const choices=Array.from(activity.querySelectorAll<HTMLInputElement>("input:checked"),i=>Number(i.value));
      activity.inert=true;
      const error=action==="answer" && !text && !choices.length?"Введите или выберите ответ":await social.act(action,{id:m?.id,round:m?.day,text,answers:choices});
      activity.inert=false;
      if(error){activity.querySelector("small[role=status]")!.textContent=error;return;}
    } else if (action === "pick" || action === "undo") {
      if (action === "undo") {answers.pop();} else {answers.push(Number(arg));}
      try {sessionStorage.setItem(key,JSON.stringify(answers));} catch { /* Хранилище закрыто. */ }
    } else if (action === "past") {past = await social.past(arg);}
    else if (action === "current") {past = undefined;}
    else if (action === "reveal") {page = 0;}
    else if (action === "back") {page--;}
    else if (action === "next") {page++;}
    else if (action === "close") {page = -1;}
    else {
      if (["cancel","finish"].includes(action) && !window.confirm("Завершить знакомство? История сообщений сохранится.")) {return;}
      const old = key;
      activity.inert=box.inert = true;
      note = await social.act(action, {id:m?.id,round:g?.round,guess:g?.stage==="guess",answers});
      activity.inert=box.inert = false;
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

  return () => {off();observer.disconnect();activity.close();activity.remove();};
}
