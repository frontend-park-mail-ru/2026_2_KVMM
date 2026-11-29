import { api } from "../../modules/api";
import type { Post as PostData } from "../../modules/api";
import { escapeHtml, formatDate } from "@nexly/utils";
import commentIcon from "./icons/comment.svg";
import shareIcon from "./icons/share.svg";
import editIcon from "./icons/edit.svg";
import { user } from "../../modules/user";
import { postRuntime } from "../../modules/postRuntime";
import { people } from "../../modules/people";
import { avatarTemplate } from "../../modules/avatar";
import { serverErrorMessage } from "../../modules/errors";

/**
 * Обработчики правки своего поста и окончания сессии.
 */
export interface PostOptions {
  onEdit?: (post: PostData) => void;
  canEditAll?: boolean;
  onUnauthorized?: () => void;
}

const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp", "avif"];
const VIDEO_EXTENSIONS = ["mp4", "webm", "ogg", "mov"];
const SHOW_MORE = "Читать еще";
const LIKE_ERROR = "Не удалось изменить лайк. Попробуйте ещё раз";
const LIKES_UNAVAILABLE = "Лайки сейчас недоступны";

/**
 * Имя файла из пути вложения.
 * @param path Путь к файлу на бэке.
 * @returns Последняя часть пути.
 */
function fileName(path: string): string {
  return path.split("/").pop() ?? "";
}

/**
 * Вид вложения по расширению: картинка и видео показываются в посте, остальное — ссылкой на файл.
 * @param path Путь к файлу.
 * @returns image, video или file.
 */
function mediaKind(path: string): "image" | "video" | "file" {
  const extension = (fileName(path).split(".").pop() ?? "").toLowerCase();
  if (IMAGE_EXTENSIONS.includes(extension)) {
    return "image";
  }
  if (VIDEO_EXTENSIONS.includes(extension)) {
    return "video";
  }
  return "file";
}

/**
 * Вложение поста: картинка, видео с управлением или ссылка на файл, которая открывается в новой вкладке.
 * @param path Путь к файлу на бэке.
 * @returns Разметка вложения.
 */
function mediaTemplate(path: string): string {
  const url = escapeHtml(api.mediaUrl(path));
  const kind = mediaKind(path);

  if (kind === "image") {
    return `<img class="post__media" src="${url}" alt="Изображение к посту" loading="lazy">`;
  }
  if (kind === "video") {
    return `<video class="post__media" src="${url}" controls preload="metadata"></video>`;
  }
  const name = escapeHtml(fileName(path));
  return `<a class="post__file" href="${url}" title="${name}" target="_blank" rel="noopener noreferrer"><span class="post__file-name">${name}</span></a>`;
}

/**
 * Адрес страницы сообщества или профиля автора.
 * @param post Пост.
 * @returns Путь или пустая строка.
 */
function authorPath(post: PostData): string {
  const uid = post.author_profile_uid;
  if (!uid) {
    return post.author_community_uid ? `/communities/${encodeURIComponent(post.author_community_uid)}` : "";
  }
  return uid === user.profile?.uid
    ? "/profile"
    : `/profile/${encodeURIComponent(uid)}`;
}

/**
 * Разметка поста: автор со ссылкой на его страницу, дата, карандаш для своих постов, текст, вложения и кнопки реакций. Данные бэка экранируются.
 * @param post Пост.
 * @param canEdit Показывать ли карандаш правки.
 * @returns Разметка поста.
 */
function template(post: PostData, canEdit: boolean): string {
  const { author, post_text: text, media_urls: media = [] } = post;
  const authorName = author.name;
  const likesId = `post-likes-${escapeHtml(post.uid)}`;
  const visual = media.filter((path) => mediaKind(path) !== "file");
  const files = media.filter((path) => mediaKind(path) === "file");
  const path = authorPath(post);
  const authorBlock = `
    ${avatarTemplate("post", author.name, author.avatar_urls ?? "")}
    <div class="post__author">
      <p class="post__name" title="${escapeHtml(authorName)}">${escapeHtml(authorName)}</p>
      <time class="post__date" datetime="${escapeHtml(post.created_at)}">${formatDate(post.created_at)}</time>
    </div>
  `;
  const profile = path
    ? `<a class="post__profile" href="${path}" data-link draggable="false">${authorBlock}</a>`
    : `<div class="post__profile">${authorBlock}</div>`;

  return `
    <article class="post">
      <header class="post__header">
        ${profile}
        ${canEdit ? `<button class="post__edit" type="button" aria-label="Редактировать пост"><img class="post__edit-icon" draggable="false" src="${editIcon}" width="20" height="48" alt=""></button>` : ""}
      </header>
      ${text ? `<p class="post__text post__text_collapsed">${escapeHtml(text)}</p>` : ""}
      ${visual.map(mediaTemplate).join("")}
      ${files.length ? `<div class="post__files">${files.map(mediaTemplate).join("")}</div>` : ""}
      <footer class="post__actions">
        <button class="post__action post__like" type="button" aria-label="Нравится" aria-pressed="${Boolean(post.is_liked_by_me)}" aria-describedby="${likesId}">
          <span class="post__action-icon post__like-icon" aria-hidden="true"></span>
          <span class="post__like-count" id="${likesId}">${escapeHtml(post.likes_count)}</span>
        </button>
        <button class="post__action" type="button" disabled title="Комментарии пока недоступны" aria-label="Комментарии пока недоступны">
          <img class="post__action-icon" draggable="false" src="${commentIcon}" width="20" height="20" alt="">
          <span>${escapeHtml(post.comments_count)}</span>
        </button>
        <button class="post__action" type="button" disabled title="Репосты пока недоступны" aria-label="Репосты пока недоступны">
          <img class="post__action-icon" draggable="false" src="${shareIcon}" width="20" height="20" alt="">
          <span>${escapeHtml(post.reposts_count)}</span>
        </button>
        <p class="post__like-error" role="alert"></p>
      </footer>
    </article>
  `;
}

/**
 * Карточка поста. Все данные с бэкенда экранируются.
 */
export class Post {
  #parent: HTMLElement;
  #post: PostData;
  #options: PostOptions;
  #element: HTMLElement | null = null;
  #isUpdatingLike = false;

  /**
   * @param parent Список постов.
   * @param post Пост из ответа бэка.
   * @param options Обработчики правки постов и окончания сессии.
   */
  constructor(parent: HTMLElement, post: PostData, options: PostOptions = {}) {
    this.#parent = parent;
    this.#post = post;
    this.#options = options;
    if (post.author_profile_uid) {
      people.remember(post.author_profile_uid, {
        name: post.author.name,
        avatarUrl: post.author.avatar_urls ?? "",
      });
    }
  }

  /**
   * Добавляет карточку в список и сворачивает длинный текст.
   * @param position Куда вставить: в конец или в начало списка.
   */
  render(position: "beforeend" | "afterbegin" = "beforeend"): void {
    this.#parent.insertAdjacentHTML(position, this.#markup());
    const element = (
      position === "beforeend"
        ? this.#parent.lastElementChild
        : this.#parent.firstElementChild
    ) as HTMLElement;
    this.#bind(element);
  }

  /**
   * Перерисовывает карточку на месте после изменения поста.
   * @param post Пост из ответа бэка.
   */
  update(post: PostData): void {
    this.#post = post;
    if (!this.#element) {
      return;
    }
    this.#element.insertAdjacentHTML("afterend", this.#markup());
    const element = this.#element.nextElementSibling as HTMLElement;
    this.#element.remove();
    this.#bind(element);
  }

  /**
   * Обновляет фото, сохраняя состояние публикации.
   * @param url Путь к фотографии автора.
   */
  setAuthorAvatar(url: string): void {
    this.update({ ...this.#post, author: { ...this.#post.author, avatar_urls: url } });
  }

  /**
   * Убирает карточку из списка.
   */
  remove(): void {
    this.#element?.remove();
    this.#element = null;
  }

  /**
   * Разметка этого поста. Карандаш есть только у своих постов и только там, где правка разрешена.
   * @returns Разметка поста.
   */
  #markup(): string {
    const isOwn =
      user.profile !== null && this.#post.author_profile_uid === user.profile.uid;
    return template(this.#post, Boolean(this.#options.onEdit) && (isOwn || this.#options.canEditAll === true));
  }

  /**
   * Подключает лайк, карандаш и раскрытие длинного текста.
   * @param element Элемент поста.
   */
  #bind(element: HTMLElement): void {
    this.#element = element;
    element
      .querySelector(".post__edit")
      ?.addEventListener("click", () => this.#options.onEdit?.(this.#post));
    element
      .querySelector(".post__like")
      ?.addEventListener("click", () => this.#toggleLike());
    this.refreshLikeState();

    const text = element.querySelector<HTMLElement>(".post__text");
    if (text && text.scrollHeight > text.clientHeight) {
      this.#addShowMore(text);
    }
  }

  /**
   * Переключает лайк. Состояние меняется после подтверждения сервера.
   */
  async #toggleLike(): Promise<void> {
    if (this.#isUpdatingLike || !postRuntime.likesEnabled) {
      return;
    }
    const profileUid = user.profile?.uid;
    this.#isUpdatingLike = true;
    this.refreshLikeState();
    this.#setLikeError("");

    const shouldLike = !this.#post.is_liked_by_me;
    const response = shouldLike
      ? await api.likePost(this.#post.uid)
      : await api.unlikePost(this.#post.uid);
    this.#isUpdatingLike = false;

    if (profileUid !== user.profile?.uid) {
      this.refreshLikeState();
      return;
    }

    if (response.status === 204) {
      if (Boolean(this.#post.is_liked_by_me) !== shouldLike) {
        this.#post = {
          ...this.#post,
          is_liked_by_me: shouldLike,
          likes_count: Math.max(
            0,
            this.#post.likes_count + (shouldLike ? 1 : -1),
          ),
        };
      }
      this.refreshLikeState();
      return;
    }

    if (response.status === 403 && response.data?.code === "feature_disabled") {
      postRuntime.markLikesUnavailable();
      this.refreshLikeState();
      this.#setLikeError(LIKES_UNAVAILABLE);
      void postRuntime.refresh();
      return;
    }

    this.refreshLikeState();
    if (
      response.status === 401 &&
      this.#options.onUnauthorized &&
      this.#element?.isConnected
    ) {
      this.#options.onUnauthorized();
      return;
    }
    this.#setLikeError(serverErrorMessage(response, LIKE_ERROR));
  }

  /**
   * Обновляет кнопку и счётчик, сохраняя остальное содержимое поста.
   */
  refreshLikeState(): void {
    const button = this.#element?.querySelector<HTMLButtonElement>(".post__like");
    if (!button) {
      return;
    }
    button.setAttribute("aria-pressed", String(Boolean(this.#post.is_liked_by_me)));
    button.disabled = !postRuntime.likesEnabled;
    button.setAttribute("aria-disabled", String(button.disabled || this.#isUpdatingLike));
    button.setAttribute("aria-label", button.disabled ? LIKES_UNAVAILABLE : "Нравится");
    button.title = button.disabled ? LIKES_UNAVAILABLE : "";
    const count = button.querySelector(".post__like-count") as HTMLElement;
    count.textContent = String(this.#post.likes_count);
    if (!button.disabled && this.#element?.querySelector(".post__like-error")?.textContent === LIKES_UNAVAILABLE) {
      this.#setLikeError("");
    }
  }

  /**
   * Показывает ошибку рядом с действиями поста.
   * @param message Текст ошибки или пустая строка.
   */
  #setLikeError(message: string): void {
    const error = this.#element?.querySelector(".post__like-error");
    if (error) {
      error.textContent = message;
    }
  }

  /**
   * Добавляет под обрезанный текст кнопку «Читать еще», которая раскрывает его целиком.
   * @param text Элемент текста поста.
   */
  #addShowMore(text: HTMLElement): void {
    text.insertAdjacentHTML(
      "afterend",
      `<button class="post__more" type="button">${SHOW_MORE}</button>`,
    );
    const button = text.nextElementSibling as HTMLElement;
    button.addEventListener("click", () => {
      text.classList.remove("post__text_collapsed");
      button.remove();
    });
  }
}
