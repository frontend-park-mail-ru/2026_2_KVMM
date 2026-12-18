import { postRuntime } from "../../modules/postRuntime";
import type { Profile, ProfileInterest, ProfileUpdate } from "../../modules/api";
import { escapeHtml } from "@nexly/utils";
import { fieldConfigs } from "../../modules/profileFields";
import type { FieldConfig } from "../../modules/profileFields";
import { applyPhoneMask } from "../../modules/phoneMask";
import { normalizePhone, validateAvatarFile } from "../../modules/validation";
import { Input } from "../Input/Input";
import { FileField } from "../FileField/FileField";
import avatarPlaceholder from "../../pages/SignupPage/avatar-placeholder.svg";
import interestCloseIcon from "./icons/interest-close.svg";

const MAIN_FIELDS = [
  "phone_number",
  "email",
  "profile_name",
  "surname",
  "patronymic",
  "gender",
  "birthday",
  "city",
  "education",
  "workplace",
];

const SIDE_FIELDS = ["bio"];

const CLEARABLE_FIELDS = new Set(["phone_number", "bio", "city", "education", "workplace"]);

const REQUIRED = "Заполните поле";

interface EditorInterest extends ProfileInterest {
  isNew: boolean;
}

/**
 * Изменения из формы профиля: поля для PATCH, новый email для подтверждения кодом и новая аватарка.
 */
export interface ProfileChanges {
  fields: ProfileUpdate;
  email: string | null;
  avatar: File | null;
  addInterests: string[];
  deleteInterestUIDs: string[];
}

/**
 * Обработчики формы профиля.
 */
export interface ProfileEditorConfig {
  onSubmit: (changes: ProfileChanges) => void;
  onCancel: () => void;
}

/**
 * Разметка скрытой формы: колонка полей с кнопками, колонка аватарки и место под общую ошибку.
 * @returns Разметка формы.
 */
function template(): string {
  return `
    <form class="profile-editor profile-editor_hidden" novalidate>
      <div class="profile-editor__columns">
        <div class="profile-editor__main">
          <div class="profile-editor__fields"></div>
          <div class="profile-editor__actions">
            <button class="button button_neutral" type="button" data-action="cancel">Отменить</button>
            <button class="button button_primary" type="submit">Изменить</button>
          </div>
        </div>
        <div class="profile-editor__side">
          <img class="profile-editor__avatar" draggable="false" src="${avatarPlaceholder}" width="320" height="185" alt="">
          <section class="profile-editor__interests"></section>
        </div>
      </div>
      <p class="profile-editor__error" role="alert"></p>
    </form>
  `;
}

/**
 * Значение поля формы из профиля: телефон в маске, дата рождения без времени.
 * @param name Имя поля.
 * @param profile Профиль.
 * @returns Строка для поля ввода.
 */
function formValue(name: string, profile: Profile): string {
  const value = String(profile[name as keyof Profile] ?? "").trim();
  if (name === "phone_number") {
    return value ? applyPhoneMask(value).value : "";
  }
  return name === "birthday" ? value.slice(0, 10) : value;
}

/**
 * Значение в том виде, в каком оно уходит на бэк: телефон в формате +7…, email в нижнем регистре, остальное без пробелов по краям. По нему же сравнивается, изменилось ли поле.
 * @param name Имя поля.
 * @param value Значение из формы.
 * @returns Нормализованное значение.
 */
function sentValue(name: string, value: string): string {
  if (name === "phone_number") {
    return normalizePhone(value);
  }
  return name === "email" ? value.trim().toLowerCase() : value.trim();
}

/**
 * Форма редактирования профиля под карточкой: контакты, имя, пол, дата рождения, аватарка и рассказ о себе. Отправляет только изменённые поля, кнопка «Изменить» серая, пока менять нечего.
 */
export class ProfileEditor {
  #parent: HTMLElement;
  #config: ProfileEditorConfig;
  #form!: HTMLFormElement;
  #submit!: HTMLButtonElement;
  #error!: HTMLElement;
  #avatar!: HTMLImageElement;
  #fields: Record<string, Input> = {};
  #photo!: FileField;
  #interestsPanel!: HTMLElement;
  #initial: Record<string, string> = {};
  #initialInterests: ProfileInterest[] = [];
  #interests: EditorInterest[] = [];
  #isAddingInterest = false;
  #interestsError = "";
  #avatarUrl = "";
  #previewUrl = "";

  /**
   * @param parent Контейнер, в конец которого добавляется форма.
   * @param config Обработчики отправки и отмены.
   */
  constructor(parent: HTMLElement, config: ProfileEditorConfig) {
    this.#parent = parent;
    this.#config = config;
  }

  /**
   * Открыта ли форма.
   * @returns true, если форма видна.
   */
  get isOpen(): boolean {
    return !this.#form.classList.contains("profile-editor_hidden");
  }

  /**
   * Вставляет скрытую форму и подписывается на ввод и отправку.
   */
  render(): void {
    this.#parent.insertAdjacentHTML("beforeend", template());
    this.#form = this.#parent.lastElementChild as HTMLFormElement;
    this.#submit = this.#form.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement;
    this.#error = this.#form.querySelector(
      ".profile-editor__error",
    ) as HTMLElement;
    this.#avatar = this.#form.querySelector(
      ".profile-editor__avatar",
    ) as HTMLImageElement;
    this.#interestsPanel = this.#form.querySelector(
      ".profile-editor__interests",
    ) as HTMLElement;

    const configs = fieldConfigs((name) => this.#fields[name]?.value ?? "");
    const main = this.#form.querySelector(
      ".profile-editor__fields",
    ) as HTMLElement;
    const side = this.#form.querySelector(
      ".profile-editor__side",
    ) as HTMLElement;
    MAIN_FIELDS.forEach((name) => this.#addField(main, name, configs[name]));
    this.#photo = new FileField(side, {
      name: "avatar",
      hint: "Загрузите новое фото: png или jpeg до 5 МБ",
      accept: "image/png,image/jpeg",
      validate: validateAvatarFile,
      onChange: (file) => this.#showPreview(file),
    });
    this.#photo.render();
    SIDE_FIELDS.forEach((name) => this.#addField(side, name, configs[name]));
    this.#interestsPanel.addEventListener("click", (event) => {
      const remove = (event.target as Element).closest<HTMLButtonElement>("[data-interest-index]");
      if (remove?.dataset.interestIndex) {
        this.#interests.splice(Number(remove.dataset.interestIndex), 1);
        this.#isAddingInterest = false;
        this.#interestsError = "";
        this.#renderInterests();
        this.#updateSubmit();
        return;
      }
      if ((event.target as Element).closest("[data-action='add-interest']")) {
        this.#isAddingInterest = true;
        this.#interestsError = "";
        this.#renderInterests();
        this.#interestsPanel.querySelector<HTMLInputElement>("input")?.focus();
      }
    });
    this.#interestsPanel.addEventListener("keydown", (event) => {
      if (!(event.target instanceof HTMLInputElement)) {
        return;
      }
      if (event.key === "Escape") {
        this.#isAddingInterest = false;
        this.#renderInterests();
      } else if (event.key === "Enter") {
        event.preventDefault();
        this.#appendInterest(event.target.value);
      }
    });

    this.#avatar.addEventListener("error", () => this.#showAvatar(""));
    this.#form.addEventListener("input", () => this.#updateSubmit());
    this.#form.addEventListener("change", () => this.#updateSubmit());
    this.#form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.#send();
    });
    this.#form
      .querySelector('[data-action="cancel"]')
      ?.addEventListener("click", () => this.#config.onCancel());
  }

  /**
   * Открывает форму с текущими данными профиля.
   * @param profile Профиль, с которого начинается правка.
   * @param avatarUrl Адрес текущей аватарки или пустая строка.
   * @param interests Интересы, сохранённые в профиле до открытия формы.
   */
  open(profile: Profile, avatarUrl: string, interests: ProfileInterest[]): void {
    this.#avatarUrl = avatarUrl;
    this.#interestsPanel.hidden = !postRuntime.settingsEnabled;
    this.#initialInterests = interests.map((interest) => ({ ...interest }));
    this.#interests = interests.map((interest) => ({ ...interest, isNew: false }));
    this.#isAddingInterest = false;
    this.#interestsError = "";
    this.reset(profile);
    this.#form.classList.remove("profile-editor_hidden");
    this.#fields[MAIN_FIELDS[0]].focus();
  }

  /**
   * Делает текущие данные профиля исходными: заполняет поля, сбрасывает выбранный файл и ошибки.
   * @param profile Профиль после последнего сохранения.
   */
  reset(profile: Profile): void {
    Object.entries(this.#fields).forEach(([name, field]) => {
      this.#initial[name] = formValue(name, profile);
      field.value = this.#initial[name];
      field.setError("");
    });
    this.#photo.clear();
    this.#showPreview(null);
    this.#renderInterests();
    this.setError("");
    this.#updateSubmit();
  }

  /**
   * Делает сохранённые на бэке значения исходными, не трогая введённое: несохранённые поля остаются изменениями.
   * @param profile Профиль из ответа бэка.
   */
  commit(profile: Profile): void {
    Object.keys(this.#fields).forEach((name) => {
      this.#initial[name] = formValue(name, profile);
    });
    this.#updateSubmit();
  }

  /**
   * Отмечает уже выполненные операции, сохраняя несохранённые изменения формы.
   * @param interests Подтверждённые сервером интересы.
   */
  recordInterests(interests: ProfileInterest[]): void {
    this.#initialInterests = [...interests];
    for (const item of this.#interests) {
      const saved = interests.find(interest => interest.name.toLowerCase() === item.name.toLowerCase());
      if (item.isNew && saved) {Object.assign(item, saved, { isNew: false });}
    }
  }

  /**
   * Делает сохранённый список интересов новой точкой отсчёта формы.
   * @param interests Список интересов, сохранённый на сервере.
   */
  commitInterests(interests: ProfileInterest[]): void {
    this.#initialInterests = interests.map((interest) => ({ ...interest }));
    this.#interests = interests.map((interest) => ({ ...interest, isNew: false }));
    this.#isAddingInterest = false;
    this.#interestsError = "";
    this.#renderInterests();
    this.#updateSubmit();
  }

  /**
   * Запоминает новую аватарку после загрузки и сбрасывает выбранный файл.
   * @param avatarUrl Адрес новой аватарки.
   */
  setAvatar(avatarUrl: string): void {
    this.#avatarUrl = avatarUrl;
    this.#photo.clear();
    this.#showPreview(null);
    this.#updateSubmit();
  }

  /**
   * Прячет форму.
   */
  close(): void {
    this.#form.classList.add("profile-editor_hidden");
    this.#showPreview(null);
  }

  /**
   * Блокирует кнопки на время запроса.
   * @param isBusy Идёт ли запрос.
   */
  setBusy(isBusy: boolean): void {
    this.#form
      .querySelectorAll<HTMLInputElement | HTMLButtonElement>("button, input")
      .forEach((control) => (control.disabled = isBusy));
    if (!isBusy) {
      this.#updateSubmit();
    }
  }

  /**
   * Показывает общую ошибку под формой или убирает её.
   * @param message Текст ошибки или пустая строка.
   */
  setError(message: string): void {
    this.#error.textContent = message;
  }

  /**
   * Показывает ошибку под полем, например ответ сервера о занятом номере.
   * @param name Имя поля, avatar — поле фото.
   * @param message Текст ошибки.
   */
  setFieldError(name: string, message: string): void {
    if (name === "avatar") {
      this.#photo.setError(message);
      return;
    }
    this.#fields[name]?.setError(message);
  }

  /**
   * Подставляет значение в поле, например email, который не удалось подтвердить.
   * @param name Имя поля.
   * @param value Значение.
   */
  setValue(name: string, value: string): void {
    if (this.#fields[name]) {
      this.#fields[name].value = value;
      this.#updateSubmit();
    }
  }

  /**
   * Уничтожает временную ссылку на превью фото.
   */
  destroy(): void {
    this.#showPreview(null);
  }

  /**
   * Добавляет поле. Пустым можно оставить только телефон, «О себе» и поля, которые и раньше были пустыми: бэк не умеет стирать остальные.
   * @param parent Колонка формы.
   * @param name Имя поля.
   * @param config Подсказка, проверка и маска поля.
   */
  #addField(parent: HTMLElement, name: string, config: FieldConfig): void {
    const field = new Input(parent, {
      ...config,
      name,
      validate: (value, validity) => {
        if (value.trim() || validity.badInput) {
          return config.validate(value, validity);
        }
        const canBeEmpty = CLEARABLE_FIELDS.has(name) || !this.#initial[name];
        return canBeEmpty ? "" : config.validate(value, validity) || REQUIRED;
      },
    });
    field.render();
    this.#fields[name] = field;
  }

  /** Рисует редактируемые теги интересов и компактный управляющий плюс. */
  #renderInterests(): void {
    const tags = this.#interests.map((interest, index) => `
      <li class="profile-editor__interest">
        <span>${escapeHtml(interest.name)}</span>
        <button type="button" data-interest-index="${index}" aria-label="Удалить интерес ${escapeHtml(interest.name)}"><img src="${interestCloseIcon}" width="10" height="10" alt=""></button>
      </li>
    `).join("");
    const canAdd = this.#interests.length < 20;
    this.#interestsPanel.innerHTML = `
      <p class="profile-editor__interests-title">Интересы:</p>
      <div class="profile-editor__interest-row">
        <ul class="profile-editor__interest-list">${tags}</ul>
        ${canAdd ? `<button class="profile-editor__interest-add" type="button" data-action="add-interest" aria-label="Добавить интерес"><svg width="21" height="21" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10H17M10 3V17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>` : ""}
        ${this.#isAddingInterest ? '<input class="profile-editor__interest-input" maxlength="32" autocomplete="off" placeholder="Новый интерес" aria-label="Новый интерес">' : ""}
      </div>
      <p class="profile-editor__interest-note">${this.#interests.length >= 20 ? "Можно добавить не более 20 интересов." : ""}</p>
      <p class="profile-editor__interest-error" role="alert">${escapeHtml(this.#interestsError)}</p>
    `;
  }

  /**
   * Добавляет тег в локальную форму. Запрос к API будет только после «Изменить».
   * @param rawName Введённое название интереса.
   */
  #appendInterest(rawName: string): void {
    const name = rawName.trim();
    if (!name) {
      this.#interestsError = "Введите название интереса.";
    } else if ([...name].length > 32) {
      this.#interestsError = "Интерес должен быть не длиннее 32 символов.";
    } else if (this.#interests.some((interest) => interest.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      this.#interestsError = "Такой интерес уже добавлен.";
    } else if (this.#interests.length >= 20) {
      this.#interestsError = "Можно добавить не более 20 интересов.";
    } else {
      this.#interests.push({ uid: "", name, isNew: true });
      this.#isAddingInterest = false;
      this.#interestsError = "";
    }
    this.#renderInterests();
    this.#updateSubmit();
  }

  /**
   * Собирает только изменённые поля. Email уходит отдельно: его меняют через код подтверждения.
   * @returns Поля для PATCH, новый email и новая аватарка.
   */
  #changes(): ProfileChanges {
    const fields: Record<string, string> = {};
    let email: string | null = null;
    Object.entries(this.#fields).forEach(([name, field]) => {
      const value = sentValue(name, field.value);
      if (value === sentValue(name, this.#initial[name] ?? "")) {
        return;
      }
      if (name === "email") {
        email = value;
      } else {
        fields[name] = value;
      }
    });
    const currentUIDs = new Set(this.#interests.map(({ uid }) => uid).filter(Boolean));
    return {
      fields,
      email,
      avatar: this.#photo.file,
      addInterests: this.#interests.filter(({ isNew }) => isNew).map(({ name }) => name),
      deleteInterestUIDs: this.#initialInterests
        .filter(({ uid }) => !currentUIDs.has(uid))
        .map(({ uid }) => uid),
    };
  }

  /**
   * Есть ли что отправлять.
   * @param changes Полный набор изменений формы.
   * @returns true, если изменилось хоть что-то.
   */
  #hasChanges(changes: ProfileChanges): boolean {
    return Object.keys(changes.fields).length > 0 ||
      changes.email !== null ||
      changes.avatar !== null ||
      changes.addInterests.length > 0 ||
      changes.deleteInterestUIDs.length > 0;
  }

  /**
   * Делает кнопку «Изменить» серой, пока менять нечего.
   */
  #updateSubmit(): void {
    const isActive = this.#hasChanges(this.#changes());
    this.#submit.classList.toggle("button_inactive", !isActive);
    this.#submit.setAttribute("aria-disabled", String(!isActive));
  }

  /**
   * Проверяет все поля и аватарку и, если есть изменения, отдаёт их странице.
   */
  #send(): void {
    this.setError("");
    const results = Object.values(this.#fields).map((field) =>
      field.validate(),
    );
    results.push(this.#photo.validate());
    const changes = this.#changes();
    if (results.includes(false) || !this.#hasChanges(changes)) {
      return;
    }
    this.#config.onSubmit(changes);
  }

  /**
   * Показывает превью выбранной аватарки и освобождает адрес предыдущего превью.
   * @param file Выбранный файл или null, чтобы вернуть текущую аватарку.
   */
  #showPreview(file: File | null): void {
    if (this.#previewUrl) {
      URL.revokeObjectURL(this.#previewUrl);
    }
    this.#previewUrl = file ? URL.createObjectURL(file) : "";
    this.#showAvatar(this.#previewUrl || this.#avatarUrl);
  }

  /**
   * Показывает аватарку в круге или заглушку из макета, если её нет.
   * @param url Адрес картинки или пустая строка.
   */
  #showAvatar(url: string): void {
    this.#avatar.src = url || avatarPlaceholder;
    this.#avatar.classList.toggle("profile-editor__avatar_photo", Boolean(url));
  }
}
