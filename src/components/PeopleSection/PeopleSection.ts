import { actions as personMenu } from "../../modules/safety";
import type { ApiResult, ShortProfile } from "../../modules/api";
import { escapeHtml } from "@nexly/utils";
import { displayName } from "../../modules/profileName";
import { writeAttributes } from "../../modules/chats";
import { avatarTemplate } from "../../modules/avatar";
import { people } from "../../modules/people";

/**
 * Кнопка в строке человека: name уходит в data-action, kind задаёт вид.
 */
export interface PersonAction {
  name: string;
  label: string;
  kind: "primary" | "danger";
}

/**
 * Страница людей для секции.
 */
export interface PeoplePage {
  people: ShortProfile[];
  has_more: boolean;
  next_cursor?: string;
}

/**
 * Настройки секции с UUID-курсором: заголовок, кнопки в строках, загрузка и обработчик нажатий.
 */
export interface PeopleSectionConfig {
  title: string;
  actions: PersonAction[];
  canRemoveFriend?: boolean;
  emptyMessage?: string;
  load: (cursor: string) => Promise<ApiResult<PeoplePage>>;
  onAction?: (action: string, person: ShortProfile) => void;
}

const MORE_ERROR = "Не удалось загрузить, попробуйте ещё раз";

/**
 * Разметка пустой секции: заголовок, список, место под ошибку и кнопка «Смотреть еще». Секция скрыта, пока не загружена.
 * @param title Заголовок секции.
 * @returns Разметка секции.
 */
function template(title: string): string {
  return `
    <section class="people people_hidden">
      <h2 class="people__title">${escapeHtml(title)}</h2>
      <ul class="people__list"></ul>
      <p class="people__empty" role="status" hidden></p>
      <p class="people__error" role="alert"></p>
      <button class="people__more people__more_hidden" type="button">Смотреть еще</button>
    </section>
  `;
}

/**
 * Строка человека: ссылка на его страницу с аватаркой и именем и кнопки действий справа.
 * @param person Короткий профиль.
 * @param config Настройки кнопок и меню строки.
 * @returns Разметка строки.
 */
function itemTemplate(person: ShortProfile, config: PeopleSectionConfig): string {
  const name = displayName(person);
  const buttons = config.actions
    .map(
      ({ name: action, label, kind }) =>
        `<button class="people__button people__button_${kind}" type="button" data-action="${action}" ${action === "write" ? writeAttributes(person.message_restriction) : ""}>${escapeHtml(label)}</button>`,
    )
    .join("");
  return `
    <li class="people__item" data-uid="${escapeHtml(person.uid)}">
      <a class="people__person" href="/profile/${encodeURIComponent(person.uid)}" data-link draggable="false">
        ${avatarTemplate("people", name, person.avatar_url ?? person.avatar_urls ?? "")}
        <span class="people__name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
      </a>
      <span class="people__actions">${personMenu(person.uid, config.canRemoveFriend ? "friend" : "profile")}${buttons}</span>
    </li>
  `;
}

/**
 * Секция страницы друзей: заголовок, список людей с кнопками и «Смотреть еще». Пустая секция скрыта.
 */
export class PeopleSection {
  #parent: HTMLElement;
  #config: PeopleSectionConfig;
  #element!: HTMLElement;
  #list!: HTMLElement;
  #error!: HTMLElement;
  #empty!: HTMLElement;
  #more!: HTMLButtonElement;
  #people = new Map<string, ShortProfile>();
  #cursor = "";
  #seenCursors = new Set<string>();
  #hasMore = false;

  /**
   * @param parent Контейнер, в конец которого добавляется секция.
   * @param config Заголовок, кнопки, загрузка и обработчик нажатий.
   */
  constructor(parent: HTMLElement, config: PeopleSectionConfig) {
    this.#parent = parent;
    this.#config = config;
  }

  /**
   * Сколько людей сейчас в секции.
   * @returns Число строк.
   */
  get count(): number {
    return this.#people.size;
  }

  /**
   * Вставляет пустую скрытую секцию и подписывается на кнопки.
   */
  render(): void {
    this.#parent.insertAdjacentHTML("beforeend", template(this.#config.title));
    this.#element = this.#parent.lastElementChild as HTMLElement;
    this.#element.classList.toggle("people_hidden", !this.#config.emptyMessage);
    this.#list = this.#element.querySelector(".people__list") as HTMLElement;
    this.#error = this.#element.querySelector(".people__error") as HTMLElement;
    this.#empty = this.#element.querySelector(".people__empty") as HTMLElement;
    this.#more = this.#element.querySelector(
      ".people__more",
    ) as HTMLButtonElement;

    this.#more.addEventListener("click", () => this.load());
    this.#list.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        "[data-action]",
      );
      const uid = button?.closest<HTMLElement>("[data-uid]")?.dataset.uid;
      const person = uid ? this.#people.get(uid) : undefined;
      if (button && person) {
        this.#config.onAction?.(button.dataset.action ?? "", person);
      }
    });
    this.#list.addEventListener("remove-friend", (event) => {
      const uid = (event.target as Element).closest<HTMLElement>("[data-uid]")?.dataset.uid;
      const person = uid ? this.#people.get(uid) : undefined;
      if (person && this.#config.canRemoveFriend) {
        this.#config.onAction?.("remove", person);
      }
    });
  }

  /**
   * Загружает следующую страницу и дописывает людей в конец.
   * @returns HTTP-статус ответа, 0 — сервер недоступен.
   */
  async load(): Promise<number> {
    this.#more.disabled = true;
    this.#empty.hidden = !this.#config.emptyMessage || this.count > 0;
    this.#empty.textContent = "Загружаем список…";
    this.setError("");
    const response = await this.#config.load(this.#cursor);
    this.#more.disabled = false;
    this.#empty.hidden = true;
    const { status, data } = response;
    if (status !== 200 || !data?.people) {
      if (this.count > 0 || this.#config.emptyMessage) {
        this.setError(MORE_ERROR);
      }
      if (this.#config.emptyMessage) {
        this.#more.textContent = "Повторить загрузку";
        this.#more.classList.remove("people__more_hidden");
      }
      return status;
    }
    data.people
      .filter((person) => !this.#people.has(person.uid))
      .forEach((person) => this.#append(person, "beforeend"));
    const nextCursor = data.next_cursor ?? "";
    this.#hasMore = data.has_more && nextCursor !== "" && !this.#seenCursors.has(nextCursor);
    if (this.#hasMore) {
      this.#seenCursors.add(nextCursor);
      this.#cursor = nextCursor;
    }
    this.#update();
    this.#more.textContent = "Смотреть ещё";
    if (this.#config.emptyMessage && this.count === 0) {
      this.#empty.textContent = this.#config.emptyMessage;
      this.#empty.hidden = false;
    }
    return status;
  }

  /**
   * Загружает все страницы подряд, для коротких списков без «Смотреть еще».
   * @param maxPages Сколько страниц загрузить самое большее.
   * @returns HTTP-статус последнего ответа.
   */
  async loadAll(maxPages: number = 10): Promise<number> {
    let status = await this.load();
    for (
      let page = 1;
      page < maxPages && status === 200 && this.#hasMore;
      page++
    ) {
      status = await this.load();
    }
    this.#hasMore = false;
    this.#update();
    return status;
  }

  /**
   * Обновляет уже открытые страницы списка по результату фоновой проверки.
   * @param people Люди из ответа бэка в порядке выдачи.
   * @param pageSize Размер первой страницы.
   * @param hasMore Есть ли люди за пределами полученного списка.
   */
  sync(people: ShortProfile[], pageSize: number, hasMore: boolean): void {
    if (this.#more.disabled || this.#list.querySelector("button:disabled:not([data-restricted])")) {
      return;
    }
    const visible = people.slice(0, pageSize);
    const previous = [...this.#people.keys()];
    if (
      previous.length !== visible.length ||
      visible.some(({ uid, message_restriction }, index) =>
        uid !== previous[index] || message_restriction !== this.#people.get(uid)?.message_restriction)
    ) {
      this.#people.clear();
      this.#list.replaceChildren();
      visible.forEach((person) => this.#append(person, "beforeend"));
    }
    const nextCursor = hasMore && visible.length > 0
      ? visible[visible.length - 1].uid
      : "";
    this.#cursor = nextCursor;
    this.#seenCursors = new Set(nextCursor ? [nextCursor] : []);
    this.#hasMore = nextCursor !== "";
    this.#update();
  }

  /**
   * Добавляет человека в начало, например после принятой заявки.
   * @param person Краткий профиль.
   */
  prepend(person: ShortProfile): void {
    if (this.#people.has(person.uid)) {
      return;
    }
    this.#append(person, "afterbegin");
    this.#update();
  }

  /**
   * Убирает человека из списка и при необходимости сдвигает курсор к последней видимой строке.
   * @param uid UUID профиля.
   */
  remove(uid: string): void {
    if (!this.#people.delete(uid)) {
      return;
    }
    this.#list.querySelector(`[data-uid="${CSS.escape(uid)}"]`)?.remove();
    if (this.#hasMore) {
      this.#cursor = [...this.#people.values()].at(-1)?.uid ?? "";
      this.#seenCursors = new Set(this.#cursor ? [this.#cursor] : []);
    }
    this.#update();
  }

  /**
   * Блокирует кнопки строки на время запроса.
   * @param uid UUID профиля.
   * @param isBusy Идёт ли запрос.
   */
  setBusy(uid: string, isBusy: boolean): void {
    this.#list
      .querySelectorAll<HTMLButtonElement>(`[data-uid="${CSS.escape(uid)}"] button:not([data-restricted])`)
      .forEach((button) => (button.disabled = isBusy));
  }

  /**
   * Показывает ошибку под списком или убирает её.
   * @param message Текст ошибки или пустая строка.
   */
  setError(message: string): void {
    this.#error.textContent = message;
  }

  /**
   * Добавляет строку человека и запоминает его в кеше людей, чтобы его страница сразу знала имя.
   * @param person Короткий профиль.
   * @param position В начало или в конец списка.
   */
  #append(person: ShortProfile, position: InsertPosition): void {
    this.#people.set(person.uid, person);
    people.remember(person.uid, {
      name: displayName(person),
      avatarUrl: person.avatar_url ?? person.avatar_urls ?? "",
    });
    this.#list.insertAdjacentHTML(
      position,
      itemTemplate(person, this.#config),
    );
  }

  /**
   * Прячет пустую секцию, которой нечего подгружать, и кнопку «Смотреть еще», когда страниц больше нет.
   */
  #update(): void {
    this.#element.classList.toggle(
      "people_hidden",
      this.count === 0 && !this.#hasMore && !this.#config.emptyMessage,
    );
    this.#more.classList.toggle("people__more_hidden", !this.#hasMore);
  }
}
