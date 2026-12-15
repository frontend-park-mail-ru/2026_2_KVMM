import { escapeHtml as esc } from "@nexly/utils";
import { api, request } from "../../modules/api";
import type { Profile, ProfileInterestsResponse } from "../../modules/api";
import { user } from "../../modules/user";
import { social } from "../../modules/social";
import { postRuntime } from "../../modules/postRuntime";
import { displayName } from "../../modules/profileName";
import { profileCardTemplate } from "../../components/ProfileCard/ProfileCard";

const sections = {
  general: [
    ["theme", "Тема оформления", "system light dark"],
    ["timezone", "Часовой пояс", "tz"],
    ["seasonal_effects", "Снег и новогодние шапки", ""],
    ["animations_enabled", "Дополнительные анимации", ""],
  ],
  privacy: [
    ["profile_name", "Имя", "all friends self"],
    ["surname", "Фамилия", "all friends self"],
    ["patronymic", "Отчество", "all friends self"],
    ["gender", "Пол", "all friends self"],
    ["age", "Возраст", "all friends self"],
    ["birthday", "Дата рождения", "all friends self"],
    ["bio", "О себе", "all friends self"],
    ["city", "Город", "all friends self"],
    ["education", "Образование", "all friends self"],
    ["workplace", "Работа", "all friends self"],
    ["interests", "Интересы", "all friends self"],
    ["friends", "Список друзей", "all friends self"],
    ["communities", "Сообщества", "all friends self"],
    ["messages", "Кто может писать мне", "all friends nobody"],
    ["requests", "Кто может присылать заявки", "all friends nobody"],
  ],
  notifications: [
    ["messages", "Сообщения", ""],
    ["friend_requests", "Заявки в друзья", ""],
    ["likes", "Реакции", ""],
    ["comments", "Комментарии", ""],
    ["reposts", "Репосты", ""],
    ["community", "События сообществ", ""],
    ["matching", "Новые знакомства", ""],
    ["reminders", "Совместные задания", ""],
    ["final", "Финальное испытание", ""],
  ],
  matching: [
    ["enabled", "Участвовать в знакомствах", ""],
    ["frequency", "Как часто", "weekly fortnight monthly manual"],
    ["mode", "Способ подбора", "similar mixed surprise"],
    ["goal", "Цель общения", "friend interests talk"],
    ["pace", "Темп общения", "daily slow often"],
    ["auto_rematch", "Повторить после неудачного подбора", ""],
    ["games_enabled", "Задания и игры", ""],
    ["paused", "Поставить на паузу", ""],
    ["skip_next", "Пропустить ближайший подбор", ""],
    ["use_interests", "Использовать интересы при подборе", ""],
  ],
};
const options: Record<string, string> = {
  system: "Системная", light: "Светлая", dark: "Тёмная", all: "Все пользователи",
  friends: "Только друзья", self: "Только я", nobody: "Никто", weekly: "Каждую неделю",
  fortnight: "Раз в две недели", monthly: "Раз в месяц", manual: "По моему запросу",
  similar: "Похожие интересы", mixed: "Общее и новое", surprise: "Удивите меня",
  friend: "Найти друга", interests: "По интересам", talk: "Пообщаться",
  daily: "Понемногу ежедневно", slow: "Без спешки", often: "Люблю много общаться",
};
type Group = keyof typeof sections;

function form(group: Group, title: string, note = ""): string {
  const values = social.settings![group];
  const rows = sections[group].map(([key, label, choices]) => {
    if (key === "seasonal_effects" && !postRuntime.snowAvailable) {return "";}
    const value = values[key];
    const zones = choices === "tz" ? ["UTC", ...Intl.supportedValuesOf("timeZone")] : [];
    const items = choices === "tz" ? zones : choices.split(" ");
    const control = choices ? `<select name="${key}">${items.map((v) =>
      `<option value="${esc(v)}" ${value === v ? "selected" : ""}>${esc(options[v] ?? v)}</option>`).join("")}</select>`
      : `<input type="checkbox" role="switch" name="${key}" ${value ? "checked" : ""}>`;
    return `<label class="pref-row"><span>${label}</span>${control}</label>`;
  }).join("");
  return `<details class="settings__card preferences" data-section="${group}">
    <summary>${title}</summary>${note ? `<p class="settings__note">${note}</p>` : ""}
    <div class="settings__fields">${rows}</div>
    ${group === "privacy" ? `<div class="settings__actions"><button class="button button_outline" data-view="public">Как видят другие</button>
    <button class="button button_outline" data-view="friend">Как видят друзья</button></div><div data-preview></div>` : ""}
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

async function preview(box: HTMLElement, mode: string): Promise<void> {
  const uid = user.profile!.uid;
  const [p, i] = await Promise.all([
    request<Profile>("GET", `/profiles/find?uid=${uid}&preview=${mode}`),
    request<ProfileInterestsResponse>("GET", `/profiles/${uid}/interests?preview=${mode}`),
  ]);
  if (p.status !== 200 || !p.data) {box.textContent = "Предпросмотр недоступен";return;}
  box.innerHTML = profileCardTemplate({
    ...p.data, name: displayName(p.data), avatarPath: p.data.avatar_urls?.[0] ?? "",
    interests: i.data?.interests ?? [], actions: "",
  });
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
    const flags = [postRuntime.settingsEnabled, postRuntime.snowAvailable, social.enabled,
      postRuntime.flag("profile_privacy_settings_enabled"), postRuntime.flag("profile_interests_enabled")];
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
      ${flags[3] ? form("privacy", "Приватность", "Почту и телефон видите только вы. Разрешение на чат знакомства действует отдельно.") : ""}
      ${form("notifications", "Уведомления", "Настройки для Nexly. Для событий без оповещений выбор сохраняется на будущее.")}
      ${social.enabled ? form("matching", "Знакомство недели", "Для новых друзей по интересам. От 18 лет. Отключение подбора не прерывает текущую неделю.") : ""}
      ${flags[4] ? '<details data-section="interests" class="settings__card preferences"><summary>Мои интересы</summary><div data-interests></div></details>' : ""}
      ${s.blocks.length ? `<section class="settings__card"><h2>Заблокированы</h2>${s.blocks.map((b) => `<button data-unblock="${esc(b.uid)}">Разблокировать @${esc(b.nickname)}</button>`).join("")}</section>` : ""}
`);
    root.querySelectorAll<HTMLDetailsElement>("details").forEach((d) => {d.open = open.has(d.dataset.section!);});
    const tags = root.querySelector<HTMLElement>("[data-interests]");
    if (tags) {void interests(tags);}
  };
  root.onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    if (!input.name) {return;}
    const group = input.closest("details")!.dataset.section!;
    const value = input.type === "checkbox" ? input.checked : input.value;
    root.inert = true;
    const error = await social.save(group, {[input.name]: value});
    root.inert = false;
    notice = error || "Сохранено";
    signature = "";
    render();
    const row = root.querySelector(`[data-section="${group}"] [name="${input.name}"]`)?.closest("label");
    row?.insertAdjacentHTML("afterend", `<small role="status" class="${error ? "settings__error" : "settings__note"}">${esc(notice)}</small>`);
  };
  root.onclick = (e) => {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn) {return;}
    if (btn.dataset.view) {void preview(root.querySelector("[data-preview]")!, btn.dataset.view);}
    if (btn.dataset.unblock) {void social.act("unblock", {id: btn.dataset.unblock});}
    if (btn.hasAttribute("data-retry")) {void social.load();}
  };
  return social.subscribe(render);
}
