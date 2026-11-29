import { escapeHtml } from "@nexly/utils";
import type { RouteParams, Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { PostEditor } from "../../components/PostEditor/PostEditor";
import { confirmDialog } from "../../components/Dialog/Dialog";
import { api } from "../../modules/api";
import type { CommunityDetails, Post } from "../../modules/api";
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
  const subscription = community.can_delete ? "" : `
    <button class="button button_pill" type="button" data-action="subscription">
      ${subscribed ? "Отписаться" : "Подписаться"}
    </button>
  `;
  const admins = community.can_delete ? `
    <details class="community__admins">
      <summary>Назначить администратора</summary>
      <form>
        <label>UUID подписчика<input type="text" name="profile_uid" required
          pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" autocomplete="off"></label>
        <button class="button button_outline" type="submit">Назначить</button>
        <p role="status"></p>
      </form>
    </details>
  ` : "";
  return `
    <section class="community__card">
      ${communityAvatar(community)}
      <div class="community__info">
        <h1 class="community__name">${escapeHtml(name)}</h1>
        <p class="community__meta" data-community-count>Подписчики ${formatCount.format(count)}</p>
        <p class="community__meta" data-community-membership>${subscribed ? "Вы подписаны" : "Вы не подписаны"}</p>
        <div class="community__actions">${subscription}${edit}${remove}</div>
      </div>
    </section>
    ${description}
    <p class="community__action-error" role="alert"></p>
    ${admins}
  `;
}

/** Страница сообщества и его публикаций. */
export class CommunityPage {
  #parent: HTMLElement;
  #router: Router;
  #uid: string;
  #posts?: PostList;
  #editor?: PostEditor;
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
    this.#editor?.destroy();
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
    const error = main.querySelector<HTMLElement>(".community__action-error") as HTMLElement;
    if (deleteButton) {
      deleteButton.addEventListener("click", () => void this.#delete(data, deleteButton, error));
    }
    const subscription = main.querySelector<HTMLButtonElement>('[data-action="subscription"]');
    subscription?.addEventListener("click", () => void this.#subscribe(main, data, subscription, error));
    const adminForm = main.querySelector<HTMLFormElement>(".community__admins form");
    adminForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#assignAdmin(adminForm);
    });
    if (data.can_edit) {
      this.#editor = new PostEditor(main, {
        maxTextLength: 2048,
        onSubmit: (text, post) => void this.#savePost(text, post),
        onDelete: (post) => void this.#deletePost(post),
      });
      this.#editor.render();
    }
    this.#posts = new PostList(main, {
      load: (cursor, limit) => api.communityPosts(data.uid, cursor, limit),
      canEditAll: data.can_edit,
      onEdit: data.can_edit ? (post) => this.#editor?.edit(post) : undefined,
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

  async #subscribe(main: HTMLElement, community: CommunityDetails, button: HTMLButtonElement, error: HTMLElement): Promise<void> {
    const subscribe = !community.is_subscribed;
    button.disabled = true;
    error.textContent = "";
    const response = await api.setCommunitySubscription(community.uid, subscribe);
    if (this.#destroyed) {
      return;
    }
    button.disabled = false;
    if (response.status === 401) {
      returnToLogin(this.#router);
      return;
    }
    if (response.status !== 204) {
      error.textContent = serverErrorMessage(response, "Не удалось изменить подписку.");
      return;
    }
    if (!subscribe && community.can_edit) {
      this.#router.navigate(communityPath(community.uid), true);
      return;
    }
    community.is_subscribed = subscribe;
    community.subscribers_count = Math.max(0, community.subscribers_count + (subscribe ? 1 : -1));
    button.textContent = subscribe ? "Отписаться" : "Подписаться";
    const count = main.querySelector("[data-community-count]") as HTMLElement;
    const membership = main.querySelector("[data-community-membership]") as HTMLElement;
    count.textContent = `Подписчики ${formatCount.format(community.subscribers_count)}`;
    membership.textContent = subscribe ? "Вы подписаны" : "Вы не подписаны";
  }

  async #assignAdmin(form: HTMLFormElement): Promise<void> {
    const input = form.elements.namedItem("profile_uid") as HTMLInputElement;
    const button = form.querySelector("button") as HTMLButtonElement;
    const status = form.querySelector("p") as HTMLElement;
    if (button.disabled) {
      return;
    }
    button.disabled = true;
    status.textContent = "Назначаем администратора…";
    const response = await api.assignCommunityAdmin(this.#uid, input.value.trim());
    if (this.#destroyed) {
      return;
    }
    button.disabled = false;
    if (response.status === 401) {
      returnToLogin(this.#router);
      return;
    }
    if (response.status === 204) {
      status.textContent = "Администратор назначен.";
      form.reset();
      return;
    }
    status.textContent = response.status === 404 || response.data?.code === "forbidden"
      ? "Нужен UUID пользователя, подписанного на сообщество."
      : serverErrorMessage(response, "Не удалось назначить администратора.");
  }

  async #savePost(text: string, post: Post | null): Promise<void> {
    this.#editor?.setBusy(true);
    const response = await api.saveCommunityPost(this.#uid, text, post?.uid);
    if (this.#destroyed) {
      return;
    }
    this.#editor?.setBusy(false);
    if (response.status === 401) {
      returnToLogin(this.#router);
    } else if (response.status !== (post ? 200 : 201) || !response.data?.uid) {
      this.#editor?.setError(serverErrorMessage(response, "Не удалось сохранить публикацию."));
    } else {
      if (post) {
        this.#posts?.replace(response.data);
      } else {
        this.#posts?.prepend(response.data);
      }
      this.#editor?.close();
    }
  }

  async #deletePost(post: Post): Promise<void> {
    this.#editor?.setBusy(true);
    const confirmed = await confirmDialog({
      message: "Удалить публикацию сообщества?",
      confirm: "Удалить",
      cancel: "Отменить",
    });
    if (this.#destroyed) {
      return;
    }
    if (!confirmed) {
      this.#editor?.setBusy(false);
      return;
    }
    const response = await api.deleteCommunityPost(this.#uid, post.uid);
    if (this.#destroyed) {
      return;
    }
    this.#editor?.setBusy(false);
    if (response.status === 401) {
      returnToLogin(this.#router);
    } else if (response.status === 204) {
      this.#posts?.remove(post.uid);
      this.#editor?.close();
    } else {
      this.#editor?.setError(serverErrorMessage(response, "Не удалось удалить публикацию."));
    }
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
