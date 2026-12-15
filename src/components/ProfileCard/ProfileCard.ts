import { escapeHtml, formatBirthday } from "@nexly/utils";
import { avatarTemplate, keepAvatar } from "../../modules/avatar";
import type { ProfileInterest } from "../../modules/api";
import cityIcon from "./icons/city.svg";
import educationIcon from "./icons/education.svg";
import birthdayIcon from "./icons/birthday.svg";
import phoneIcon from "./icons/phone.svg";
import emailIcon from "./icons/email.svg";
import workIcon from "./icons/work.svg";

/**
 * Данные карточки профиля. name = null — имя ещё загружается, avatarPath = null — ещё неизвестно, есть ли аватарка. actions — готовая разметка кнопок справа.
 */
export interface ProfileCardData {
  name: string | null;
  avatarPath: string | null;
  bio?: string;
  birthday?: string;
  age?: number;
  city?: string;
  education?: string;
  workplace?: string;
  nickname?: string;
  email?: string;
  phone_number?: string;
  interests?: ProfileInterest[];
  /** Место для действий: у владельца — иконка сверху, у другого профиля — отдельная строка. */
  actionPlacement?: "header" | "below";
  actions: string;
}

const LOADING_NAME = "Загружаем имя";

/**
 * Строки под карточкой: «О себе» и дата рождения, только заполненные.
 * @param details Поля для отображения.
 * @param details.bio Рассказ о себе.
 * @returns Разметка блока или пустая строка, если показывать нечего.
 */
function detailsTemplate({ bio }: ProfileCardData): string {
  const lines = [
    ["О себе", bio?.trim() ?? ""],
  ]
    .filter(([, value]) => value)
    .map(
      ([label, value]) =>
        `<p class="profile-card__detail"><span class="profile-card__label">${label}</span><span>${escapeHtml(value)}</span></p>`,
    );
  return lines.length
    ? `<div class="profile-card__details">${lines.join("")}</div>`
    : "";
}

/**
 * Раздел с публичными интересами и контролами владельца профиля.
 * @param data Данные карточки профиля.
 * @returns Разметка раздела интересов.
 */
function interestsTemplate(data: ProfileCardData): string {
  const { interests = [] } = data;
  if (interests.length === 0) {
    return "";
  }
  const tags = interests.map((interest) => `
    <li class="profile-card__interest">
      <span>${escapeHtml(interest.name)}</span>
    </li>
  `).join("");
  return `
    <div class="profile-card__interests">
      <span>Интересы:</span>
      <ul class="profile-card__interest-list">${tags}</ul>
    </div>
  `;
}

/**
 * Карточка профиля: аватар, имя, кнопки, «О себе» и дата рождения. Используется и на своей, и на чужой странице.
 * @param data Данные карточки.
 * @returns Разметка карточки, данные с бэка экранированы.
 */
export function profileCardTemplate(data: ProfileCardData): string {
  const { name, avatarPath, actions } = data;
  const facts = [
    [cityIcon, "Город", data.city],
    [birthdayIcon, "Возраст", data.age === undefined ? "" : String(data.age)],
    [educationIcon, "Образование", data.education],
    [birthdayIcon, "Дата рождения", data.birthday ? formatBirthday(data.birthday) : ""],
    [workIcon, "Место работы", data.workplace],
  ].filter(([, , value]) => value?.trim());
  const contacts = [
    [phoneIcon, "Телефон", data.phone_number],
    [emailIcon, "Email", data.email],
  ].filter(([, , value]) => value?.trim());
  const title = name
    ? `<h1 class="profile-card__name" title="${escapeHtml(name)}">${escapeHtml(name)}</h1>`
    : `<h1 class="profile-card__name profile-card__name_loading">${LOADING_NAME}</h1>`;
  return `
    <section class="profile-card">
      <div class="profile-card__main">
        ${avatarTemplate("profile-card", name ?? "", avatarPath)}
        <div class="profile-card__identity">
          ${title}
          ${data.nickname ? `<p class="profile-card__nickname">@${escapeHtml(data.nickname)}</p>` : ""}
          <div class="profile-card__facts">
            ${facts.map(([icon, label, value]) => `<span class="profile-card__fact" title="${label}">${icon ? `<i class="profile-symbol" style="--symbol:url(${icon})" aria-hidden="true"></i>` : ""}<span>${escapeHtml(value ?? "")}</span></span>`).join("")}
          </div>
          <div class="profile-card__contacts">
            ${contacts.map(([icon, label, value]) => `<span title="${label}"><i class="profile-symbol" style="--symbol:url(${icon})" aria-hidden="true"></i>${escapeHtml(value ?? "")}</span>`).join("")}
          </div>
        </div>
        ${actions && data.actionPlacement === "header" ? `<div class="profile-card__actions profile-card__actions_header">${actions}</div>` : ""}
      </div>
      ${actions && data.actionPlacement !== "header" ? `<div class="profile-card__actions profile-card__actions_below">${actions}</div>` : ""}
      ${detailsTemplate(data)}
      ${interestsTemplate(data)}
    </section>
  `;
}

/**
 * Заменяет карточку новой разметкой. Уже загруженная аватарка переносится в новую карточку, если картинка та же, поэтому при обновлении имени, кнопок или «О себе» она не мигает.
 * @param card Текущий элемент карточки.
 * @param data Новые данные карточки.
 * @returns Новый элемент карточки.
 */
export function replaceProfileCard(
  card: HTMLElement,
  data: ProfileCardData,
): HTMLElement {
  card.insertAdjacentHTML("afterend", profileCardTemplate(data));
  const next = card.nextElementSibling as HTMLElement;
  keepAvatar(card, next, "profile-card");
  card.remove();
  return next;
}
