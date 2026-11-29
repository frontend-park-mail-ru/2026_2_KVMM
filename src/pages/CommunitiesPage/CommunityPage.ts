import { escapeHtml } from "@nexly/utils";
import type { RouteParams, Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { confirmDialog } from "../../components/Dialog/Dialog";
import { api } from "../../modules/api";
import type { CommunityDetails } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { communityAvatar, communityPath, returnToLogin } from "./communityView";

const formatCount = new Intl.NumberFormat("ru-RU");

function communityTemplate(community: CommunityDetails): string {
  const { community_name: name, bio, subscribers_count: count, is_subscribed: subscribed } = community;
  const description = bio.trim()
    ? `<p class="community__description"><strong>О сообществе</strong> ${escapeHtml(bio)}</p>`
    : "";
  const edit = community.can_edit === true
    ? `<a class="button button_outline" href="${communityPath(community.uid)}/edit" data-link>Редактировать</a>`
    : "";
  const remove = community.can_delete === true
    ? '<button class="button button_danger" type="button" data-action="delete-community">Удалить</button>'
    : "";
  return `
    <section class="community__card">
      ${communityAvatar(community)}
      <div class="community__info">
        <h1 class="community__name">${escapeHtml(name)}</h1>
        <p class="community__meta">Подписчики ${formatCount.format(count)}</p>
        <p class="community__meta">${subscribed ? "Вы подписаны" : "Вы не подписаны"}</p>
        ${edit || remove ? `<div class="community__actions">${edit}${remove}</div>` : ""}
      </div>
    </section>
    ${description}
    ${remove ? '<p class="community__action-error" role="alert"></p>' : ""}
  `;
}

/** Страница сообщества и его публикаций. */
export class CommunityPage {
  #parent: HTMLElement;
  #router: Router;
  #uid: string;
  #posts?: PostList;
  #destroyed = false;
  #deleting = false;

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
    const deleteButton = main.querySelector<HTMLButtonElement>('[data-action="delete-community"]');
    const error = main.querySelector<HTMLElement>(".community__action-error");
    if (deleteButton && error) {
      deleteButton.addEventListener("click", () => void this.#delete(data, deleteButton, error));
    }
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

  async #delete(community: CommunityDetails, button: HTMLButtonElement, error: HTMLElement): Promise<void> {
    if (this.#deleting) {
      return;
    }
    this.#deleting = true;
    try {
      const confirmed = await confirmDialog({
        message: `Удалить сообщество «${community.community_name}»?`,
        confirm: "Удалить",
        cancel: "Отменить",
      });
      if (!confirmed || this.#destroyed) {
        return;
      }
      button.disabled = true;
      error.textContent = "";
      const response = await api.deleteCommunity(community.uid);
      if (this.#destroyed) {
        return;
      }
      if (response.status === 204 || response.status === 404) {
        this.#router.navigate("/communities", true);
      } else if (response.status === 401) {
        returnToLogin(this.#router);
      } else if (response.status === 403 && response.data?.code === "forbidden") {
        button.hidden = true;
        error.textContent = "У вас нет прав на удаление сообщества.";
      } else {
        error.textContent = response.status === 0 || response.status >= 500
          ? "Не удалось подтвердить удаление. Проверьте список сообществ."
          : serverErrorMessage(response, "Не удалось удалить сообщество.");
      }
    } finally {
      this.#deleting = false;
      button.disabled = false;
    }
  }
}
