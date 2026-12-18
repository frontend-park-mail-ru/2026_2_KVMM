import { escapeHtml, nextCursor } from "@nexly/utils";
import type { Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { api } from "../../modules/api";
import type { ApiResult, CommunitiesResponse, Community } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { communityAvatar, communityPath, returnToLogin } from "./communityView";

const PAGE_SIZE = 10;

interface CommunityListConfig {
  title: string;
  empty: string;
  load: (cursor: string, limit: number) => Promise<ApiResult<CommunitiesResponse>>;
  subscriptions?: () => Promise<ApiResult<CommunitiesResponse>>;
}

/**
 * Формирует безопасную строку списка сообществ.
 * @param community Сообщество для отображения.
 * @param showSubscribe Нужно ли показать кнопку подписки.
 * @returns HTML-разметка строки сообщества.
 */
function rowTemplate(community: Community, showSubscribe: boolean): string {
  return `
    <li class="communities__row">
      <a class="communities__link" href="${communityPath(community.uid)}" data-link>
        ${communityAvatar(community)}
        <span class="communities__name">${escapeHtml(community.community_name)}</span>
        <span class="button button_pill communities__open" aria-hidden="true">Перейти</span>
      </a>
      ${showSubscribe && !community.is_subscribed ? `
        <button class="button button_pill button_filled communities__subscribe" type="button"
          data-subscribe="${escapeHtml(community.uid)}" aria-label="Подписаться на ${escapeHtml(community.community_name)}">Подписаться</button>
      ` : ""}
    </li>
  `;
}

/** Список сообществ с подгрузкой по UUID-курсору. */
class CommunityList {
  #config: CommunityListConfig;
  #onUnauthorized: () => void;
  #onSubscribed?: (community: Community) => void;
  #list: HTMLUListElement;
  #status: HTMLElement;
  #more: HTMLButtonElement;
  #cursor = "";
  #seenCursors = new Set<string>();
  #communities = new Map<string, Community>();
  #subscribedUids = new Set<string>();
  #loading = false;
  #destroyed = false;

  constructor(parent: HTMLElement, config: CommunityListConfig, onUnauthorized: () => void, onSubscribed?: (community: Community) => void) {
    this.#config = config;
    this.#onUnauthorized = onUnauthorized;
    this.#onSubscribed = onSubscribed;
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
    this.#list.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("[data-subscribe]");
      if (button?.dataset.subscribe) {
        void this.#subscribe(button, button.dataset.subscribe);
      }
    });
  }

  /** Грузит следующую страницу, сохраняя уже отрисованные строки. */
  async load(): Promise<void> {
    if (this.#loading) {
      return;
    }
    this.#loading = true;
    this.#status.textContent = "Загружаем сообщества…";
    this.#more.disabled = true;
    const [{ status, data }, subscriptions] = await Promise.all([
      this.#config.load(this.#cursor, PAGE_SIZE),
      this.#config.subscriptions?.(),
    ]);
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
    const canCheckSubscription = subscriptions?.status === 200 && subscriptions.data?.has_more === false;
    const subscribedUids = new Set(subscriptions?.data?.communities?.map(({ uid }) => uid));
    for (const community of data.communities) {
      if (!this.#communities.has(community.uid)) {
        this.#communities.set(community.uid, community);
        rows.push(rowTemplate(community, canCheckSubscription && !subscribedUids.has(community.uid) && !this.#subscribedUids.has(community.uid)));
      }
    }
    this.#list.insertAdjacentHTML("beforeend", rows.join(""));
    this.#seenCursors.add(this.#cursor);
    const next = nextCursor(this.#cursor, data, this.#seenCursors);
    this.#cursor = next.cursor;
    this.#status.textContent = this.#communities.size ? "" : this.#config.empty;
    this.#more.textContent = "Смотреть ещё";
    this.#more.hidden = !next.hasMore;
  }

  /** Игнорирует результаты запросов после ухода со страницы. */
  destroy(): void {
    this.#destroyed = true;
  }

  /**
   * Обновляет строку после подписки в любой секции каталога.
   * @param community Сообщество, на которое подписались.
   * @param showInSubscriptions Добавить строку в список подписок.
   */
  markSubscribed(community: Community, showInSubscriptions = false): void {
    this.#subscribedUids.add(community.uid);
    this.#list.querySelector(`[data-subscribe="${CSS.escape(community.uid)}"]`)?.remove();
    if (showInSubscriptions && !this.#communities.has(community.uid)) {
      this.#communities.set(community.uid, community);
      this.#list.insertAdjacentHTML("afterbegin", rowTemplate(community, false));
      this.#status.textContent = "";
    }
  }

  async #subscribe(button: HTMLButtonElement, uid: string): Promise<void> {
    const community = this.#communities.get(uid);
    if (!community || this.#subscribedUids.has(uid)) {
      return;
    }
    button.disabled = true;
    this.#status.textContent = "";
    const response = await api.setCommunitySubscription(uid, true);
    if (this.#destroyed) {
      return;
    }
    button.disabled = false;
    if (response.status === 204) {
      this.#onSubscribed?.(community);
    } else if (response.status === 401) {
      this.#onUnauthorized();
    } else {
      this.#status.textContent = serverErrorMessage(response, "Не удалось подписаться на сообщество.");
    }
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
      <a class="button button_secondary communities__create" href="/communities/create" data-link>Создать сообщество</a>
    `);
    const onUnauthorized = () => returnToLogin(this.#router);
    let firstSubscriptions: Promise<ApiResult<CommunitiesResponse>> | undefined;
    const loadSubscriptions = (cursor = "", limit = PAGE_SIZE) => {
      if (cursor) {
        return api.communitySubscriptions(cursor, limit);
      }
      const request = firstSubscriptions ??= api.communitySubscriptions("", PAGE_SIZE).then((response) => {
        if (response.status !== 200 && firstSubscriptions === request) {
          firstSubscriptions = undefined;
        }
        return response;
      });
      return request;
    };
    const onSubscribed = (community: Community): void => {
      firstSubscriptions = undefined;
      this.#lists.forEach((list, index) => list.markSubscribed(community, index === 0));
    };
    this.#lists = [
      new CommunityList(main, {
        title: "Мои подписки",
        empty: "У вас пока нет подписок на сообщества.",
        load: loadSubscriptions,
      }, onUnauthorized),
      new CommunityList(main, {
        title: "Популярные сообщества",
        empty: "Пока нет популярных сообществ.",
        load: api.popularCommunities,
        subscriptions: loadSubscriptions,
      }, onUnauthorized, onSubscribed),
      new CommunityList(main, {
        title: "Все сообщества",
        empty: "Сообществ пока нет.",
        load: api.communities,
        subscriptions: loadSubscriptions,
      }, onUnauthorized, onSubscribed),
    ];
    this.#lists.forEach((list) => { void list.load(); });
  }

  /** Отключает обработку результатов списков после перехода. */
  destroy(): void {
    this.#lists.forEach((list) => list.destroy());
  }
}
