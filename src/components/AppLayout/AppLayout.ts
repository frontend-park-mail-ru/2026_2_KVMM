import { api } from "../../modules/api";
import type { Router } from "@nexly/router";
import { friendRequests } from "../../modules/friendRequests";
import { readSearch, searchPath } from "../../modules/search";
import { displayName } from "../../modules/profileName";
import { escapeHtml } from "@nexly/utils";
import { avatarTemplate } from "../../modules/avatar";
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
      <div class="app-layout__snow" aria-hidden="true"></div>
      <div class="app-layout__header"></div>
      <div class="app-layout__body">
        <div class="app-layout__aside"></div>
        <main class="app-layout__main"></main>
        <aside class="app-layout__discovery" aria-label="Популярное в Nexly">
          <section class="app-layout__discovery-card">
            <h2>Популярные авторы</h2>
            <p role="status">Загружаем…</p>
          </section>
          <section class="app-layout__discovery-card">
            <h2>Популярные сообщества</h2>
            <p role="status">Загружаем…</p>
          </section>
        </aside>
      </div>
    </div>
  `;
}

/**
 * Каркас страниц после входа: шапка, меню разделов и колонка содержимого.
 */
export class AppLayout {
  #parent: HTMLElement;
  #router: Router;
  #section: SidebarSection | null;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода к результатам поиска.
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
    new Header(
      layout.querySelector(".app-layout__header") as HTMLElement,
      {
        onSearch: (query) => this.#router.navigate(searchPath(
          query,
          window.location.pathname === "/search" ? readSearch().tab : "people",
        )),
      },
    ).render();
    new Sidebar(
      layout.querySelector(".app-layout__aside") as HTMLElement,
      this.#section,
    ).render();
    void this.#loadDiscovery(layout);
    return layout.querySelector(".app-layout__main") as HTMLElement;
  }

  async #loadDiscovery(layout: HTMLElement): Promise<void> {
    const cards = layout.querySelectorAll<HTMLElement>(".app-layout__discovery-card");
    const [profiles, communities] = await Promise.all([
      api.popularProfiles("", 6),
      api.popularCommunities("", 5),
    ]);
    if (!layout.isConnected) {
      return;
    }
    const render = (card: HTMLElement, links: string[] | null): void => {
      const status = card.querySelector("p")!;
      if (!links) {
        status.textContent = "Не удалось загрузить подборку";
      } else if (!links.length) {
        status.textContent = "Пока никого нет";
      } else {
        status.remove();
        card.insertAdjacentHTML("beforeend", `<ul>${links.join("")}</ul>`);
      }
    };
    render(cards[0], profiles.status === 200 && Array.isArray(profiles.data?.profiles)
      ? profiles.data.profiles.map((profile) => `<li><a data-link href="/profile/${encodeURIComponent(profile.uid)}">${avatarTemplate("app-layout", displayName(profile), profile.avatar_url ?? profile.avatar_urls ?? "")}<span>${escapeHtml(displayName(profile))}</span></a></li>`)
      : null);
    render(cards[1], communities.status === 200 && Array.isArray(communities.data?.communities)
      ? communities.data.communities.map((community) => `<li><a data-link href="/communities/${encodeURIComponent(community.uid)}">${avatarTemplate("app-layout", community.community_name, community.avatar_url ?? "")}<span>${escapeHtml(community.community_name)}</span></a></li>`)
      : null);
  }

}
