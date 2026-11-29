import { api } from "../../modules/api";
import type { Router } from "@nexly/router";
import { user } from "../../modules/user";
import { NETWORK_ERROR } from "../../modules/errors";
import { friendRequests } from "../../modules/friendRequests";
import { readSearch, searchPath } from "../../modules/search";
import { Header } from "../Header/Header";
import { Sidebar } from "../Sidebar/Sidebar";
import type { SidebarSection } from "../Sidebar/Sidebar";

/**
 * Разметка каркаса: место под шапку, меню и основную колонку.
 * @returns Разметка каркаса.
 */
function template(): string {
  return `
    <div class="app-layout">
      <div class="app-layout__header"></div>
      <div class="app-layout__body">
        <div class="app-layout__aside"></div>
        <main class="app-layout__main"></main>
        <aside class="app-layout__discovery" aria-label="Популярное в Nexly">
          <section class="app-layout__discovery-card">
            <h2>Популярные авторы</h2>
            <p>Подборка пока недоступна</p>
          </section>
          <section class="app-layout__discovery-card">
            <h2>Популярные сообщества</h2>
            <p>Подборка пока недоступна</p>
          </section>
        </aside>
      </div>
    </div>
  `;
}

/**
 * Каркас страниц после входа: шапка с выходом, меню разделов и колонка содержимого.
 */
export class AppLayout {
  #parent: HTMLElement;
  #router: Router;
  #section: SidebarSection | null;
  #header!: Header;
  #loggingOut = false;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода на /login после выхода.
   * @param section Активный раздел меню или null, если страница вне меню (чужой профиль).
   */
  constructor(
    parent: HTMLElement,
    router: Router,
    section: SidebarSection | null,
  ) {
    this.#parent = parent;
    this.#router = router;
    this.#section = section;
  }

  /**
   * Рисует каркас.
   * @returns Колонка, в которую страница выводит своё содержимое.
   */
  render(): HTMLElement {
    friendRequests.refresh();
    this.#parent.insertAdjacentHTML("beforeend", template());
    const layout = this.#parent.lastElementChild as HTMLElement;
    this.#header = new Header(
      layout.querySelector(".app-layout__header") as HTMLElement,
      {
        onLogout: () => this.logout(),
        onSearch: (query) => this.#router.navigate(searchPath(
          query,
          window.location.pathname === "/search" ? readSearch().tab : "people",
        )),
      },
    );
    this.#header.render();
    new Sidebar(
      layout.querySelector(".app-layout__aside") as HTMLElement,
      this.#section,
    ).render();
    return layout.querySelector(".app-layout__main") as HTMLElement;
  }

  /**
   * Выходит из аккаунта. 204 и 401 одинаково ведут на /login (во втором случае сессия уже кончилась), при ошибке сети кнопка снова доступна и в шапке видна ошибка.
   */
  async logout(): Promise<void> {
    if (this.#loggingOut) {
      return;
    }
    this.#loggingOut = true;
    this.#header.setError("");
    this.#header.setLoggingOut(true);
    const { status } = await api.logout();
    this.#loggingOut = false;

    if (status === 204 || status === 401) {
      user.clear();
      this.#router.navigate("/login");
      return;
    }

    this.#header.setLoggingOut(false);
    this.#header.setError(NETWORK_ERROR);
  }
}
