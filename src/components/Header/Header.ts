import { logoTemplate } from "../Logo/Logo";
import { readSearch } from "../../modules/search";
import logoutIcon from "./icons/logout.svg";

/**
 * Разметка шапки: логотип, поиск и выход из аккаунта.
 * @returns Разметка шапки.
 */
function template(): string {
  return `
    <header class="header">
      ${logoTemplate("header__logo", "header")}
      <form class="header__search" role="search">
        <input class="header__search-input" type="search" name="q" aria-label="Поиск людей и сообществ" placeholder="Поиск" autocomplete="off">
        <button class="header__search-submit" type="submit">Найти</button>
      </form>
      <p class="header__error" role="alert"></p>
      <button class="header__logout" type="button" aria-label="Выйти">
        <img class="header__logout-icon" draggable="false" src="${logoutIcon}" width="24" height="24" alt="">
      </button>
    </header>
  `;
}

/**
 * Шапка страниц после входа.
 */
export class Header {
  #parent: HTMLElement;
  #onLogout: () => void;
  #onSearch: (query: string) => void;
  #logout!: HTMLButtonElement;
  #error!: HTMLElement;

  /**
   * @param parent Контейнер, в который вставляется шапка.
   * @param handlers Обработчики действий шапки.
   * @param handlers.onLogout Вызывается по нажатию «Выйти».
   * @param handlers.onSearch Открывает выдачу по введённой строке.
   */
  constructor(parent: HTMLElement, { onLogout, onSearch }: { onLogout: () => void; onSearch: (query: string) => void }) {
    this.#parent = parent;
    this.#onLogout = onLogout;
    this.#onSearch = onSearch;
  }

  /**
   * Вставляет шапку и подписывается на нажатие «Выйти».
   */
  render(): void {
    this.#parent.insertAdjacentHTML("beforeend", template());
    const element = this.#parent.lastElementChild as HTMLElement;
    this.#logout = element.querySelector(
      ".header__logout",
    ) as HTMLButtonElement;
    this.#error = element.querySelector(".header__error") as HTMLElement;
    const search = element.querySelector(".header__search") as HTMLFormElement;
    const input = search.elements.namedItem("q") as HTMLInputElement;
    if (window.location.pathname === "/search") {
      input.value = readSearch().query;
    }

    this.#logout.addEventListener("click", () => this.#onLogout());
    search.addEventListener("submit", (event) => {
      event.preventDefault();
      this.#onSearch(input.value);
    });
  }

  /**
   * Блокирует кнопку выхода на время запроса.
   * @param isLoggingOut Идёт ли запрос выхода.
   */
  setLoggingOut(isLoggingOut: boolean): void {
    this.#logout.disabled = isLoggingOut;
  }

  /**
   * Показывает ошибку выхода рядом с кнопкой.
   * @param message Текст ошибки или пустая строка, чтобы скрыть.
   */
  setError(message: string): void {
    this.#error.textContent = message;
  }
}
