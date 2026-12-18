import { updateOfflinePost } from "../../modules/offlineFeed";
import { user } from "../../modules/user";
import { uploadAttachments } from "../../modules/attachments";
import { escapeHtml } from "@nexly/utils";
import type { RouteParams, Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { PostEditor } from "../../components/PostEditor/PostEditor";
import { confirmDialog } from "../../components/Dialog/Dialog";
import { api } from "../../modules/api";
import type { CommunityDetails, Post } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { postRuntime } from "../../modules/postRuntime";
import { postTextLength } from "../../modules/validation";
import { communityAvatar, communityPath, returnToLogin } from "./communityView";
import { bindCommunitySubscribers } from "./communitySubscribers";
import { bindCommunitySuggestions } from "./communitySuggestions";
import { bindCommunityMembers } from "./communityMembers";

const formatCount = new Intl.NumberFormat("ru-RU");

/**
 * Формирует безопасную карточку сообщества и доступные текущему пользователю действия.
 * @param community Подробные данные сообщества.
 * @returns HTML-разметка страницы сообщества.
 */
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
    <button class="button button_outline" type="button" data-action="subscription">
      ${subscribed ? "Отписаться" : "Подписаться"}
    </button>
  `;
  return `
    <section class="community__card">
      <div class="community__heading">
        ${communityAvatar(community)}
        <div class="community__info">
          <h1 class="community__name">${escapeHtml(name)}</h1>
          <p class="community__meta">Подписчики <span data-subscriber-count>${formatCount.format(count)}</span></p>
          <p class="community__meta" data-subscription-status>${subscribed ? "Вы подписаны" : "Вы не подписаны"}</p>
          <div class="community__actions">${subscription}${edit}${remove}</div>
        </div>
      </div>
      ${description}
    </section>
    <div class="community__topics" hidden><span>Тематики:</span><ul></ul></div>
    <p class="community__action-error" role="alert"></p>
    <details class="community__subscribers"><summary>Подписчики</summary></details>
    ${community.can_delete ? '<details class="community__members"><summary>Управление администраторами</summary></details>' : ""}
    ${community.can_moderate_posts ? '<details class="community__suggestions"><summary>Предложенные посты</summary></details>' : ""}
    ${!community.can_moderate_posts ? '<p class="community__meta community__suggestion-status" role="status"></p>' : ""}
  `;
}

/** Страница сообщества и его публикаций. */
export class CommunityPage {
  #parent: HTMLElement;
  #router: Router;
  #uid: string;
  #posts?: PostList;
  #editor?: PostEditor;
  #suggestionStatus?: HTMLElement;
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
    const subscribers = main.querySelector<HTMLDetailsElement>(".community__subscribers")!;
    const refreshSubscribers = bindCommunitySubscribers(subscribers, data.uid);
    subscription?.addEventListener("click", async () => {
      if (!await this.#subscribe(data, subscription, error)) {
        return;
      }
      subscription.textContent = data.is_subscribed ? "Отписаться" : "Подписаться";
      main.querySelector("[data-subscription-status]")!.textContent = data.is_subscribed ? "Вы подписаны" : "Вы не подписаны";
      main.querySelector("[data-subscriber-count]")!.textContent = formatCount.format(data.subscribers_count);
      if (!data.can_moderate_posts) {
        this.#editor?.hide(!data.is_subscribed);
        if (!data.is_subscribed && this.#suggestionStatus) {
          this.#suggestionStatus.textContent = "";
        }
      }
      refreshSubscribers();
    });
    const members = main.querySelector<HTMLDetailsElement>(".community__members");
    if (members) {
      bindCommunityMembers(members, data, () => returnToLogin(this.#router));
    }
    void this.#loadTopics(main, data.uid);
    const suggestions = main.querySelector<HTMLDetailsElement>(".community__suggestions");
    if (suggestions) {
      bindCommunitySuggestions(suggestions, data.uid, (post) => this.#posts?.prepend(post), () => returnToLogin(this.#router));
    }
    const canModeratePosts = data.can_moderate_posts === true;
    const canSuggest = !canModeratePosts;
    if (canModeratePosts || subscription) {
      this.#suggestionStatus = main.querySelector<HTMLElement>(".community__suggestion-status") ?? undefined;
      this.#editor = new PostEditor(main, {
        onSubmit: (text, post, files) => void this.#savePost(text, post, canSuggest, files),
        onDelete: canModeratePosts ? (post) => void this.#deletePost(post) : undefined,
        createLabel: canSuggest ? "Предложить пост" : undefined,
        submitLabel: canSuggest ? "Отправить на модерацию" : undefined,
      });
      this.#editor.render();
      this.#editor.hide(canSuggest && !data.is_subscribed);
    }
    this.#posts = new PostList(main, {
      load: (cursor, limit) => api.communityPosts(data.uid, cursor, limit),
      canEdit: (post) => Boolean(canModeratePosts && post.author_community_uid === data.uid),
      onEdit: canModeratePosts ? (post) => this.#editor?.edit(post) : undefined,
      messages: {
        loading: "Загружаем публикации",
        empty: "В сообществе пока нет публикаций",
        end: "Нет более старых постов",
        error: "Не удалось загрузить публикации",
      },
      onUnauthorized: () => returnToLogin(this.#router),
    });
    this.#posts.setAuthorAvatar(data.avatar_url ?? "", data.uid);
    this.#posts.render();
  }

  /**
   * Загружает и отображает публичные тематики сообщества.
   * @param main Контейнер страницы.
   * @param uid UUID сообщества.
   */
  async #loadTopics(main: HTMLElement, uid: string): Promise<void> {
    const response = await api.communityTopics(uid);
    if (this.#destroyed || response.status !== 200 || !response.data?.topics.length) {
      return;
    }
    const panel = main.querySelector<HTMLElement>(".community__topics");
    const list = panel?.querySelector<HTMLUListElement>("ul");
    if (!panel || !list) {
      return;
    }
    list.innerHTML = response.data.topics.map((topic) => `<li>${escapeHtml(topic.name)}</li>`).join("");
    panel.hidden = false;
  }

  async #subscribe(community: CommunityDetails, button: HTMLButtonElement, error: HTMLElement): Promise<boolean> {
    const subscribe = !community.is_subscribed;
    button.disabled = true;
    error.textContent = "";
    const response = await api.setCommunitySubscription(community.uid, subscribe);
    if (this.#destroyed) {
      return false;
    }
    button.disabled = false;
    if (response.status === 401) {
      returnToLogin(this.#router);
      return false;
    }
    if (response.status !== 204) {
      error.textContent = serverErrorMessage(response, "Не удалось изменить подписку.");
      return false;
    }
    community.is_subscribed = subscribe;
    community.subscribers_count = Math.max(0, community.subscribers_count + (subscribe ? 1 : -1));
    return true;
  }

  async #savePost(text: string, post: Post | null, suggest: boolean, files: File[]): Promise<void> {
    this.#editor?.setBusy(true);
    if (this.#suggestionStatus) {
      this.#suggestionStatus.textContent = "";
    }
    let attachments: string[];
    try { attachments = await uploadAttachments(files); }
    catch (error) { this.#editor?.setBusy(false); this.#editor?.setError(error instanceof Error ? error.message : "Не удалось загрузить файлы."); return; }
    const response = suggest
      ? await api.suggestCommunityPost(this.#uid, text, attachments)
      : await api.saveCommunityPost(this.#uid, text, post?.uid, attachments);
    if (this.#destroyed) {
      return;
    }
    let exceededLimit = response.status === 400 && response.data?.code === "post_text_too_long";
    if (exceededLimit || (suggest && response.status === 400 && response.data?.code === "validation_error")) {
      await postRuntime.refresh();
      if (this.#destroyed) {
        return;
      }
      exceededLimit ||= postTextLength(text) > postRuntime.maxTextLength;
    }
    this.#editor?.setBusy(false);
    if (exceededLimit) {
      this.#editor?.showLimitError();
    } else if (response.status === 401) {
      returnToLogin(this.#router);
    } else if (response.status !== (post ? 200 : 201) || !response.data?.uid) {
      this.#editor?.setError(serverErrorMessage(response, suggest ? "Не удалось отправить предложенный пост." : "Не удалось сохранить публикацию."));
    } else if (suggest) {
      if (this.#suggestionStatus) {
        this.#suggestionStatus.textContent = "Пост отправлен на модерацию.";
      }
      this.#editor?.close();
    } else {
      if (post) {
        updateOfflinePost(user.profile?.uid, post.uid, response.data);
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
      updateOfflinePost(user.profile?.uid, post.uid);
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
