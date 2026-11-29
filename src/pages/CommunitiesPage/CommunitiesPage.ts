import { escapeHtml, nextOffset } from "@nexly/utils";
import type { Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { api } from "../../modules/api";
import type { ApiResult, CommunitiesResponse, Community } from "../../modules/api";
import { communityAvatar, communityPath, returnToLogin } from "./communityView";

const PAGE_SIZE = 10;

interface CommunityListConfig {
  title: string;
  empty: string;
  load: (offset: number, limit: number) => Promise<ApiResult<CommunitiesResponse>>;
}

function rowTemplate(community: Community): string {
  return `
    <li class="communities__row">
      <a class="communities__link" href="${communityPath(community.uid)}" data-link>
        ${communityAvatar(community)}
        <span class="communities__name">${escapeHtml(community.community_name)}</span>
        <span class="button button_pill communities__open" aria-hidden="true">Перейти</span>
      </a>
    </li>
  `;
}

/** Список сообществ с подгрузкой по смещению. */
class CommunityList {
  #config: CommunityListConfig;
  #onUnauthorized: () => void;
  #list: HTMLUListElement;
  #status: HTMLElement;
  #more: HTMLButtonElement;
  #offset = 0;
  #loadedUids = new Set<string>();
  #loading = false;
  #destroyed = false;

  constructor(parent: HTMLElement, config: CommunityListConfig, onUnauthorized: () => void) {
    this.#config = config;
    this.#onUnauthorized = onUnauthorized;
    parent.insertAdjacentHTML("beforeend", `
      <section class="communities__section">
        <h2 class="communities__title">${config.title}</h2>
        <ul class="communities__list"></ul>
        <p class="communities__status" role="status"></p>
        <button class="communities__more" type="button" hidden>Смотреть ещё</button>
      </section>
    `);
    const section = parent.lastElementChild as HTMLElement;
    this.#list = section.querySelector(".communities__list") as HTMLUListElement;
    this.#status = section.querySelector(".communities__status") as HTMLElement;
    this.#more = section.querySelector(".communities__more") as HTMLButtonElement;
    this.#more.addEventListener("click", () => void this.load());
  }

  /** Грузит следующую страницу, сохраняя уже отрисованные строки. */
  async load(): Promise<void> {
    if (this.#loading) {
      return;
    }
    this.#loading = true;
    this.#status.textContent = "Загружаем сообщества…";
    this.#more.disabled = true;
    const { status, data } = await this.#config.load(this.#offset, PAGE_SIZE);
    this.#loading = false;
    if (this.#destroyed) {
      return;
    }
    this.#more.disabled = false;
    if (status === 401) {
      this.#onUnauthorized();
      return;
    }
    if (status !== 200 || !Array.isArray(data?.communities)) {
      this.#status.textContent = "Не удалось загрузить сообщества.";
      this.#more.textContent = "Повторить загрузку";
      this.#more.hidden = false;
      return;
    }

    const rows: string[] = [];
    for (const community of data.communities) {
      if (!this.#loadedUids.has(community.uid)) {
        this.#loadedUids.add(community.uid);
        rows.push(rowTemplate(community));
      }
    }
    this.#list.insertAdjacentHTML("beforeend", rows.join(""));
    const next = nextOffset(this.#offset, {
      has_more: data.has_more,
      next_cursor: data.offset + data.limit,
    });
    this.#offset = next.cursor;
    this.#status.textContent = this.#loadedUids.size ? "" : this.#config.empty;
    this.#more.textContent = "Смотреть ещё";
    this.#more.hidden = !next.hasMore;
  }

  /** Игнорирует результаты запросов после ухода со страницы. */
  destroy(): void {
    this.#destroyed = true;
  }
}

/** Каталог сообществ и подписки текущего пользователя. */
export class CommunitiesPage {
  #parent: HTMLElement;
  #router: Router;
  #lists: CommunityList[] = [];

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер Nexly.
   */
  constructor(parent: HTMLElement, router: Router) {
    this.#parent = parent;
    this.#router = router;
  }

  /** Рисует каталог и загружает обе секции. */
  render(): void {
    const main = new AppLayout(this.#parent, this.#router, "communities").render();
    main.insertAdjacentHTML("beforeend", `
      <a class="button button_outline communities__create" href="/communities/create" data-link>Создать сообщество</a>
    `);
    const onUnauthorized = () => returnToLogin(this.#router);
    this.#lists = [
      new CommunityList(main, {
        title: "Мои подписки",
        empty: "У вас пока нет подписок на сообщества.",
        load: api.communitySubscriptions,
      }, onUnauthorized),
      new CommunityList(main, {
        title: "Все сообщества",
        empty: "Сообществ пока нет.",
        load: api.communities,
      }, onUnauthorized),
    ];
    this.#lists.forEach((list) => { void list.load(); });
  }

  /** Отключает обработку результатов списков после перехода. */
  destroy(): void {
    this.#lists.forEach((list) => list.destroy());
  }
}
