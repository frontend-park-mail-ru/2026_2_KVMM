import { actions } from "../../modules/safety";
import type { Router } from "@nexly/router";
import { escapeHtml, nextCursor } from "@nexly/utils";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { api } from "../../modules/api";
import type { Community, ShortProfile } from "../../modules/api";
import { avatarTemplate } from "../../modules/avatar";
import { displayName } from "../../modules/profileName";
import { readSearch, searchPath } from "../../modules/search";
import { user } from "../../modules/user";
import { communityAvatar, communityPath, returnToLogin } from "../CommunitiesPage/communityView";

/**
 * Формирует безопасную строку выдачи поиска.
 * @param href Адрес страницы результата.
 * @param avatar HTML-разметка аватара.
 * @param title Основной текст результата.
 * @param description Дополнительное описание.
 * @returns HTML-разметка строки выдачи.
 */
function resultRow(href: string, avatar: string, title: string, description: string): string {
  return `
    <li class="search-results__item">
      <a class="search-results__link" href="${escapeHtml(href)}" data-link>
        ${avatar}
        <span class="search-results__details">
          <span class="search-results__name">${escapeHtml(title)}</span>
          ${description ? `<span class="search-results__description">${escapeHtml(description)}</span>` : ""}
        </span>
      </a>${href.startsWith("/profile/") ? actions(href.slice(9)) : ""}
    </li>
  `;
}

/**
 * Формирует строку выдачи для профиля пользователя.
 * @param person Краткие данные профиля.
 * @returns HTML-разметка результата поиска.
 */
function personRow(person: ShortProfile): string {
  const name = displayName(person);
  return resultRow(
    person.uid === user.profile?.uid ? "/profile" : `/profile/${encodeURIComponent(person.uid)}`,
    avatarTemplate("search-results", name, person.avatar_url ?? person.avatar_urls ?? ""),
    name,
    `@${person.nickname}`,
  );
}

/**
 * Формирует строку выдачи для сообщества.
 * @param community Данные сообщества.
 * @returns HTML-разметка результата поиска.
 */
function communityRow(community: Community): string {
  return resultRow(
    communityPath(community.uid),
    communityAvatar(community),
    community.community_name,
    community.bio,
  );
}

/** Выдача поиска людей и сообществ по адресу страницы. */
export class SearchPage {
  #parent: HTMLElement;
  #router: Router;
  #search = readSearch();
  #controller = new AbortController();
  #cursor = "";
  #seenCursors = new Set<string>();
  #seenUids = new Set<string>();
  #list!: HTMLUListElement;
  #status!: HTMLElement;
  #more!: HTMLButtonElement;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер продукта.
   */
  constructor(parent: HTMLElement, router: Router) {
    this.#parent = parent;
    this.#router = router;
  }

  /** Рисует вкладки и загружает первую страницу для допустимого запроса. */
  render(): void {
    const { query, tab } = this.#search;
    const main = new AppLayout(this.#parent, this.#router, null).render();
    main.insertAdjacentHTML("beforeend", `
      <section class="search-results">
        <h1 class="search-results__title">Результаты поиска</h1>
        <nav class="search-results__tabs" aria-label="Категория поиска">
          <a href="${escapeHtml(searchPath(query, "people"))}" ${tab === "people" ? 'aria-current="page"' : ""} data-link>Люди</a>
          <a href="${escapeHtml(searchPath(query, "communities"))}" ${tab === "communities" ? 'aria-current="page"' : ""} data-link>Сообщества</a>
        </nav>
        <ul class="search-results__list"></ul>
        <p class="search-results__status" role="status"></p>
        <button class="search-results__more" type="button" hidden>Показать ещё</button>
      </section>
    `);
    this.#list = main.querySelector(".search-results__list") as HTMLUListElement;
    this.#status = main.querySelector(".search-results__status") as HTMLElement;
    this.#more = main.querySelector(".search-results__more") as HTMLButtonElement;
    this.#more.addEventListener("click", () => void this.#load());

    const length = Array.from(query).length;
    if (length < 2 || length > 128) {
      this.#status.textContent = length < 2
        ? "Введите хотя бы 2 символа."
        : "Сократите запрос до 128 символов.";
      return;
    }
    void this.#markOtherTab(main);
    void this.#load();
  }

  async #markOtherTab(main: HTMLElement): Promise<void> {
    const { query, tab } = this.#search;
    const { signal } = this.#controller;
    const other = tab === "people" ? "communities" : "people";
    const response = await (other === "people" ? api.searchProfiles : api.searchCommunities)(query, "", signal, 1);
    if (signal.aborted || response.status !== 200 || !response.data) {
      return;
    }
    const { data } = response;
    const results = "profiles" in data ? data.profiles : data.communities;
    if (results?.length) {
      const link = main.querySelector<HTMLAnchorElement>(".search-results__tabs a:not([aria-current])");
      link?.append(" · Есть результаты");
    }
  }

  /** Отменяет запрос при смене страницы или вкладки. */
  destroy(): void {
    this.#controller.abort();
  }

  async #load(): Promise<void> {
    this.#status.textContent = "Ищем…";
    this.#more.disabled = true;
    this.#list.setAttribute("aria-busy", "true");
    const { query, tab } = this.#search;
    const { signal } = this.#controller;
    const { status, data } = tab === "people"
      ? await api.searchProfiles(query, this.#cursor, signal)
      : await api.searchCommunities(query, this.#cursor, signal);

    if (signal.aborted) {
      return;
    }
    this.#more.disabled = false;
    this.#list.removeAttribute("aria-busy");
    if (status === 401) {
      returnToLogin(this.#router);
      return;
    }
    const profiles = data && "profiles" in data ? data.profiles : undefined;
    const communities = data && "communities" in data ? data.communities : undefined;
    if (status !== 200 || !data || !(Array.isArray(profiles) || Array.isArray(communities))) {
      this.#status.textContent = "Не удалось загрузить результаты поиска.";
      this.#more.textContent = "Повторить";
      this.#more.hidden = false;
      return;
    }

    const rows = Array.isArray(profiles)
      ? this.#newRows(profiles, personRow)
      : this.#newRows(communities ?? [], communityRow);
    this.#list.insertAdjacentHTML("beforeend", rows.join(""));
    this.#seenCursors.add(this.#cursor);
    const next = nextCursor(this.#cursor, data, this.#seenCursors);
    this.#cursor = next.cursor;
    this.#more.textContent = "Показать ещё";
    this.#more.hidden = !next.hasMore;
    this.#status.textContent = this.#seenUids.size > 0
      ? ""
      : tab === "people" ? "Люди не найдены." : "Сообщества не найдены.";
  }

  #newRows<T extends { uid: string }>(items: T[], renderRow: (item: T) => string): string[] {
    const rows: string[] = [];
    for (const item of items) {
      if (!this.#seenUids.has(item.uid)) {
        this.#seenUids.add(item.uid);
        rows.push(renderRow(item));
      }
    }
    return rows;
  }
}
