import { escapeHtml as esc } from "@nexly/utils";
import { api } from "../../modules/api";
import { avatarTemplate } from "../../modules/avatar";
import { user } from "../../modules/user";
import { birthdayRange, validateBirthday } from "../../modules/validation";
import { serverErrorMessage } from "../../modules/errors";
import { social } from "../../modules/social";
import { postRuntime } from "../../modules/postRuntime";

const sections = {
  general: [
    ["theme", "Тема оформления", "system light dark"],
    ["seasonal_effects", "Снег и новогодние шапки", ""],
    ["animations_enabled", "Дополнительные анимации", ""],
  ],
  privacy: [
    ["profile_name", "Имя", "all friends self"],
    ["surname", "Фамилия", "all friends self"],
    ["birthday", "Дата рождения", "all friends self"],
    ["bio", "О себе", "all friends self"],
    ["city", "Город", "all friends self"],
    ["education", "Образование", "all friends self"],
    ["workplace", "Место работы", "all friends self"],
    ["interests", "Интересы", "all friends self"],
    ["messages", "Кто может писать мне", "all friends nobody"],
  ],
  matching: [
    ["enabled", "Участвовать в знакомствах", ""],
    ["goal", "Зачем вы знакомитесь", "friend interests talk"],
    ["pace", "Как часто вам удобно переписываться", "slow daily often"],
  ],
};
const options: Record<string, string> = {
  system: "Системная", light: "Светлая", dark: "Тёмная", all: "Все пользователи",
  friends: "Только друзья", self: "Только я", nobody: "Никто",
  friend: "Найти друга", interests: "Обсудить общие увлечения", talk: "Просто поболтать",
  slow: "Несколько раз в неделю", daily: "Раз в день", often: "Несколько раз в день",
};
type Group = keyof typeof sections;

function birthdayForm(): string {
  const { min, max } = birthdayRange();
  return `<form data-birthday class="settings__fields">
    <label>Дата рождения
      <input type="date" min="${min}" max="${max}" required>
    </label>
    <button type="submit" class="button button_primary">Сохранить дату рождения</button>
    <p role="status"></p>
  </form>`;
}

const weeklyRules = `<dialog class="settings__rules" aria-labelledby="weekly-rules-title">
  <h2 id="weekly-rules-title">Как работает «Знакомство недели»</h2>
  <p>Раз в неделю мы подбираем собеседника по общим интересам, цели знакомства и тому, как часто вам удобно переписываться.</p>
  <p>У вас есть 24 часа, чтобы принять предложение. Если вы оба согласитесь, откроется чат на семь дней. Для этого чата действует отдельное разрешение на переписку.</p>
  <p>В первые шесть дней в чате появляется вопрос дня. Ответы видны только после того, как ответят оба. Если кто-то пропустит вопрос, ответы останутся скрытыми. Седьмой день свободный.</p>
  <p>В финале у вас будет 72 часа на игру «Угадай меня». Сначала ответьте на 10 вопросов за себя, затем угадайте ответы собеседника. Если оба захотите продолжить общение, вы станете друзьями.</p>
  <p>Знакомство можно завершить досрочно. История переписки сохранится.</p>
  <button type="button" class="button button_primary" data-close-rules>Понятно</button>
</dialog>`;

function form(group: Group, title: string, note = ""): string {
  const values = social.settings![group];
  const rows = sections[group].map(([key, label, choices]) => {
    if (!postRuntime.snowAvailable && (key === "seasonal_effects" || key === "animations_enabled")) {
      return "";
    }
    const value = key === "enabled" && values.paused ? false : values[key];
    const control = choices ? `<select name="${key}">${choices.split(" ").map((v) =>
      `<option value="${esc(v)}" ${value === v ? "selected" : ""}>${esc(options[v] ?? v)}</option>`).join("")}</select>`
      : `<input type="checkbox" role="switch" name="${key}" ${value ? "checked" : ""}>`;
    return `<label class="pref-row"><span>${label}</span>${control}</label>`;
  }).join("");
  return `<details class="settings__card preferences" data-section="${group}">
    <summary>${title}${group === "matching" ? '<button type="button" class="settings__info" data-rules aria-label="Правила знакомства недели" aria-haspopup="dialog"><span>i</span></button>' : ""}</summary>
    ${note ? `<p class="settings__note">${note}</p>` : ""}
    <div class="settings__fields">${rows}</div>
    ${group === "privacy" ? `
      <h3>Заблокированные пользователи</h3>
      ${social.settings!.blocks.map(b => `<div class="settings__blocked-user">
        ${avatarTemplate("week",b.nickname,b.avatar_url ?? "")}<span>@${esc(b.nickname)}</span>
        <button type="button" class="settings__unblock" data-unblock="${esc(b.uid)}" aria-label="Разблокировать @${esc(b.nickname)}" title="Разблокировать">×</button></div>`).join("") || "<p>У вас нет заблокированных пользователей</p>"}` : ""}
    ${group === "matching" ? '<a href="/friends" data-link class="button button_primary">К знакомствам</a>' : ""}
  </details>`;
}

async function interests(box: HTMLElement): Promise<void> {
  const uid = user.profile?.uid;
  if (!uid) {return;}
  const {status, data} = await api.profileInterests(uid);
  if (!box.isConnected) {return;}
  if (status !== 200 || !data) {box.textContent = "Не удалось загрузить интересы";return;}
  const selected = data.interests;
  const tags = [...new Set([...selected.map((item) => item.name), ...social.settings?.catalog ?? []])];
  box.innerHTML = `<input type="search" aria-label="Поиск интересов" placeholder="Поиск интересов">
    <div class="pref-tags">${tags.map((name, i) => `<button type="button" data-tag="${i}" aria-pressed="${selected.some((item) => item.name === name)}">${esc(name)}</button>`).join("")}</div>
    <small role="alert"></small>`;
  const search = box.querySelector("input")!;
  search.oninput = () => {
    box.querySelectorAll("button").forEach((b) => {
      b.hidden = !b.textContent?.toLowerCase().includes(search.value.trim().toLowerCase());
    });
  };
  box.onclick = async (e) => {
    const btn = (e.target as Element).closest("button");
    if (!btn) {return;}
    const name = tags[Number(btn.dataset.tag)];
    const tag = selected.find((t) => t.name === name);
    btn.disabled = true;
    const res = tag ? await api.deleteProfileInterest(tag.uid) : await api.addProfileInterest(name);
    if (res.status >= 200 && res.status < 300) {await interests(box);}
    else {btn.disabled = false;box.querySelector("small")!.textContent = "Не удалось изменить интересы. Лимит — 20.";}
  };
}

/**
 * Подключает настройки к странице аккаунта.
 * @param root Контейнер разделов.
 * @returns Отписка при смене страницы.
 */
export function preferences(root: HTMLElement): () => void {
  let open = new Set([new URLSearchParams(location.search).get("section") === "matching" ? "matching" : "general"]);
  let signature = "";
  let notice = "";
  const render = (): void => {
    const s = social.settings;
    const flags = [postRuntime.settingsEnabled, postRuntime.snowAvailable];
    const next = JSON.stringify([s, flags, notice]);
    if (next === signature) {return;}
    signature = next;
    if (root.querySelector("details")) {
      open = new Set([...root.querySelectorAll<HTMLDetailsElement>("details[open]")].map((d) => d.dataset.section!));
    }
    const show = postRuntime.settingsEnabled;
    root.innerHTML = `<h1>${show ? "Настройки" : "Аккаунт"}</h1>`;
    if (!show) {return;}
    if (!s) {root.insertAdjacentHTML("beforeend", '<button class="button button_outline" data-retry>Загрузить настройки</button>');return;}
    root.insertAdjacentHTML("beforeend", `
      ${form("general", "Основные")}
      ${form("privacy", "Приватность", "Почту и телефон видите только вы.")}
      ${social.enabled ? form("matching", "Знакомство недели") + weeklyRules : ""}
      ${show ? '<details data-section="interests" class="settings__card preferences"><summary>Мои интересы</summary><div data-interests></div></details>' : ""}
`);
    root.querySelectorAll<HTMLDetailsElement>("details").forEach((d) => {d.open = open.has(d.dataset.section!);});
    const tags = root.querySelector<HTMLElement>("[data-interests]");
    if (tags) {void interests(tags);}
  };
  root.onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    if (input.matches("[data-birthday] input")) {
      input.closest("form")!.querySelector('[role="status"]')!.textContent = "";
      return;
    }
    if (!input.name) {return;}
    const group = input.closest("details")!.dataset.section as Group;
    const value = input.type === "checkbox" ? input.checked : input.value;
    if (group === "matching" && input.name === "enabled" && value && !user.profile?.birthday) {
      input.checked = false;
      const row = input.closest("label")!;
      row.parentElement!.querySelector('[role="status"]')?.remove();
      if (!row.parentElement!.querySelector("[data-birthday]")) {
        row.insertAdjacentHTML("afterend", birthdayForm());
      }
      row.parentElement!.querySelector<HTMLInputElement>("[data-birthday] input")!.focus();
      return;
    }
    root.inert = true;
    const error = await social.save(group, input.name === "enabled" ? {enabled: value, paused: false, skip_next: false} : {[input.name]: value});
    root.inert = false;
    notice = error || "Сохранено";
    signature = "";
    render();
    const row = root.querySelector(`[data-section="${group}"] [name="${input.name}"]`)?.closest("label");
    row?.insertAdjacentHTML("afterend", `<small role="status" class="${error ? "settings__error" : "settings__note"}">${esc(notice)}</small>`);
  };
  root.onsubmit = async (event) => {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const date = form.querySelector("input")!;
    const status = form.querySelector<HTMLElement>('[role="status"]')!;
    status.className = "settings__error";
    status.textContent = validateBirthday(date.value, date.validity);
    if (status.textContent) { return; }
    root.inert = true;
    const result = await api.updateProfile({ birthday: date.value });
    root.inert = false;
    if (result.status !== 200 || !result.data?.birthday) {
      status.textContent = serverErrorMessage(result, "Не удалось сохранить дату рождения");
      return;
    }
    if (user.profile?.uid !== result.data.uid) { return; }
    const birthday = result.data.birthday;
    user.setProfile({ ...user.profile, birthday });
    form.outerHTML = '<p class="settings__note" role="status">Дата рождения сохранена. Теперь можно включить участие.</p>';
    root.querySelector<HTMLInputElement>('[data-section="matching"] [name="enabled"]')?.focus();
  };
  root.onclick = (e) => {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn) {return;}
    if (btn.hasAttribute("data-rules")) {
      e.preventDefault();
      root.querySelector<HTMLDialogElement>(".settings__rules")!.showModal();
    }
    if (btn.hasAttribute("data-close-rules")) {btn.closest("dialog")?.close();}
    if (btn.dataset.unblock) {void social.act({action: "unblock", id: btn.dataset.unblock}).then(error=>{if(error){window.alert(error);}});}
    if (btn.hasAttribute("data-retry")) {void social.load();}
  };
  return social.subscribe(render);
}
