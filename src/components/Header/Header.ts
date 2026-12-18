import { logoTemplate } from "../Logo/Logo";
import { readSearch } from "../../modules/search";
import { toggleTheme } from "../../modules/theme";

/**
 * Разметка шапки: логотип, поиск и переключатель темы.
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
      <button class="header__theme" type="button" aria-label="Тёмная тема" aria-pressed="${document.documentElement.dataset.theme === "dark"}" title="Переключить тему">
        <span class="header__theme-icon" aria-hidden="true"></span>
      </button>
    </header>
  `;
}

/**
 * Шапка страниц после входа.
 */
export class Header {
  #parent: HTMLElement;
  #onSearch: (query: string) => void;

  /**
   * @param parent Контейнер, в который вставляется шапка.
   * @param handlers Обработчики действий шапки.
   * @param handlers.onSearch Открывает выдачу по введённой строке.
   */
  constructor(parent: HTMLElement, { onSearch }: { onSearch: (query: string) => void }) {
    this.#parent = parent;
    this.#onSearch = onSearch;
  }

  /**
   * Вставляет шапку и подключает поиск и кнопку темы.
   */
  render(): void {
    this.#parent.insertAdjacentHTML("beforeend", template());
    const element = this.#parent.lastElementChild as HTMLElement;
    const themeButton = element.querySelector<HTMLButtonElement>(".header__theme")!;
    const search = element.querySelector(".header__search") as HTMLFormElement;
    const input = search.elements.namedItem("q") as HTMLInputElement;
    if (window.location.pathname === "/search") {
      input.value = readSearch().query;
    }

    themeButton.addEventListener("click", () => {
      themeButton.setAttribute("aria-pressed", String(toggleTheme() === "dark"));
    });
    search.addEventListener("submit", (event) => {
      event.preventDefault();
      this.#onSearch(input.value);
    });
  }

}
