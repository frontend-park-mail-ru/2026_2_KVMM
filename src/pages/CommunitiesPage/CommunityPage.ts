import { escapeHtml } from "@nexly/utils";
import type { RouteParams, Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { api } from "../../modules/api";
import type { Community } from "../../modules/api";
import { communityAvatar, returnToLogin } from "./communityView";

const formatCount = new Intl.NumberFormat("ru-RU");

function communityTemplate(community: Community): string {
  const { community_name: name, bio, subscribers_count: count, is_subscribed: subscribed } = community;
  const description = bio.trim()
    ? `<p class="community__description"><strong>О сообществе</strong> ${escapeHtml(bio)}</p>`
    : "";
  return `
    <section class="community__card">
      ${communityAvatar(community)}
      <div class="community__info">
        <h1 class="community__name">${escapeHtml(name)}</h1>
        <p class="community__meta">Подписчики ${formatCount.format(count)}</p>
        <p class="community__meta">${subscribed ? "Вы подписаны" : "Вы не подписаны"}</p>
      </div>
    </section>
    ${description}
  `;
}

/** Страница сообщества и его публикаций. */
export class CommunityPage {
  #parent: HTMLElement;
  #router: Router;
  #uid: string;
  #posts?: PostList;
  #destroyed = false;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер Nexly.
   * @param params UUID из маршрута сообщества.
   */
  constructor(parent: HTMLElement, router: Router, params: RouteParams) {
    this.#parent = parent;
    this.#router = router;
    this.#uid = params.uid;
  }

  /** Загружает карточку и выводит публикации в общей ленте. */
  render(): void {
    const main = new AppLayout(this.#parent, this.#router, "communities").render();
    void this.#load(main);
  }

  /** Снимает подписки ленты после ухода со страницы. */
  destroy(): void {
    this.#destroyed = true;
    this.#posts?.destroy();
  }

  async #load(main: HTMLElement): Promise<void> {
    main.innerHTML = '<p class="communities__status" role="status">Загружаем сообщество…</p>';
    const { status, data } = await api.community(this.#uid);
    if (this.#destroyed) {
      return;
    }
    if (status === 401) {
      returnToLogin(this.#router);
      return;
    }
    if (status === 404 || status === 400) {
      main.innerHTML = `
        <p class="communities__status" role="status">Сообщество не найдено.</p>
        <a class="button button_outline communities__create" href="/communities" data-link>Все сообщества</a>
      `;
      return;
    }
    if (status !== 200 || !data?.uid) {
      main.innerHTML = `
        <p class="communities__status" role="status">Не удалось загрузить сообщество.</p>
        <button class="button button_outline communities__create" type="button">Повторить загрузку</button>
      `;
      main.querySelector("button")?.addEventListener("click", () => void this.#load(main));
      return;
    }

    main.innerHTML = communityTemplate(data);
    this.#posts = new PostList(main, {
      load: (cursor, limit) => api.communityPosts(data.uid, cursor, limit),
      messages: {
        loading: "Загружаем публикации",
        empty: "В сообществе пока нет публикаций",
        end: "Нет более старых постов",
        error: "Не удалось загрузить публикации",
      },
      onUnauthorized: () => returnToLogin(this.#router),
    });
    this.#posts.render();
  }
}
