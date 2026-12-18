import { actions } from "../../modules/safety";
import { filePicker, bindFilePicker, clearFiles } from "../../modules/filePicker";
import { attachmentsTemplate, uploadAttachments } from "../../modules/attachments";
import { api } from "../../modules/api";
import type { Post as PostData, PostComment, RepostResponse } from "../../modules/api";
import { escapeHtml, formatDate } from "@nexly/utils";
import commentIcon from "./icons/comment.svg";
import editIcon from "./icons/edit.svg";
import { user } from "../../modules/user";
import { postRuntime } from "../../modules/postRuntime";
import { people } from "../../modules/people";
import { avatarTemplate } from "../../modules/avatar";
import { displayName } from "../../modules/profileName";
import { serverErrorMessage } from "../../modules/errors";
import { confirmDialog } from "../Dialog/Dialog";

/**
 * Обработчики правки своего поста и окончания сессии.
 */
export interface PostOptions {
  onEdit?: (post: PostData) => void;
  canEdit?: (post: PostData) => boolean;
  repostSource?: (uid: string) => PostData | undefined;
  onRepost?: (response: RepostResponse) => void;
  onRemoveRepost?: (repostUid: string) => void;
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
    return `<video class="post__media" src="${url.split("#", 1)[0]}#t=0.001" controls preload="metadata" playsinline></video>`;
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
 * Формирует шапку публикации с автором, аватаром и временем создания.
 * @param post Публикация, для которой строится шапка.
 * @returns Безопасная HTML-разметка автора.
 */
function authorTemplate(post: PostData): string {
  const { author } = post;
  const authorName = author.name;
  const path = authorPath(post);
  const authorBlock = `
    ${avatarTemplate("post", author.name, author.avatar_urls ?? "")}
    <div class="post__author">
      <p class="post__name" title="${escapeHtml(authorName)}">${escapeHtml(authorName)}</p>
      <time class="post__date" datetime="${escapeHtml(post.created_at)}">${formatDate(post.created_at)}</time>
    </div>
  `;
  return path
    ? `<a class="post__profile" href="${path}" data-link draggable="false">${authorBlock}</a>`
    : `<div class="post__profile">${authorBlock}</div>`;
}

/**
 * Формирует экранированный текст и вложения публикации.
 * @param post Данные публикации.
 * @param post.post_text Текст публикации.
 * @param post.media_urls Адреса вложений публикации.
 * @param post.attachments Загруженные файлы.
 * @returns HTML-разметка содержимого публикации.
 */
function bodyTemplate({ post_text: text, media_urls: media = [], attachments = [] }: PostData): string {
  const visual = media.filter((path) => mediaKind(path) !== "file");
  const files = media.filter((path) => mediaKind(path) === "file");
  return `
    ${text ? `<p class="post__text post__text_collapsed">${escapeHtml(text)}</p>` : ""}
    ${attachmentsTemplate(attachments)}
    ${visual.map(mediaTemplate).join("")}
    ${files.length ? `<div class="post__files">${files.map(mediaTemplate).join("")}</div>` : ""}
  `;
}

/**
 * Строит вложенную цепочку исходных публикаций репоста без зацикливания.
 * @param repostFrom UUID исходной публикации.
 * @param repostSource Функция получения публикации по UUID.
 * @param visited Уже обработанные UUID публикаций.
 * @returns HTML-разметка цепочки репостов.
 */
function repostPreviewTemplate(
  repostFrom: string,
  repostSource: ((uid: string) => PostData | undefined) | undefined,
  visited = new Set<string>(),
): string {
  const original = repostSource?.(repostFrom);
  if (!original || visited.has(original.uid)) {
    return `<p class="post__date">Исходная публикация недоступна</p>`;
  }
  visited.add(original.uid);
  const parent = original.repost_from
    ? `<section class="post__repost-preview post__repost-preview_nested">${repostPreviewTemplate(original.repost_from, repostSource, visited)}</section>`
    : "";
  return `${authorTemplate(original)}${bodyTemplate(original)}${parent}`;
}

/**
 * Формирует карточку публикации с действиями пользователя.
 * @param post Публикация для отображения.
 * @param canEdit Может ли текущий пользователь редактировать публикацию.
 * @param repostSource Функция получения исходных публикаций репоста.
 * @returns Безопасная HTML-разметка карточки.
 */
function template(
  post: PostData,
  canEdit: boolean,
  repostSource?: (uid: string) => PostData | undefined,
): string {
  const likesId = `post-likes-${escapeHtml(post.uid)}`;
  const reposted = Boolean(post.is_reposted_by_me);
  return `
    <article class="post">
      <header class="post__header">
        ${authorTemplate(post)}
        ${canEdit ? `<button class="post__edit" type="button" aria-label="Редактировать пост"><img class="post__edit-icon" draggable="false" src="${editIcon}" width="20" height="48" alt=""></button>` : ""}
        ${actions(post.author_profile_uid, "post", post.uid)}
      </header>
      ${bodyTemplate(post)}
      ${post.repost_from ? `
        <section class="post__repost-preview" aria-label="Исходная публикация">
          ${repostPreviewTemplate(post.repost_from, repostSource)}
        </section>
      ` : ""}
      <footer class="post__actions">
        <button class="post__action post__like" type="button" aria-label="Нравится" aria-pressed="${Boolean(post.is_liked_by_me)}" aria-describedby="${likesId}">
          <span class="post__action-icon post__like-icon" aria-hidden="true"></span>
          <span class="post__like-count" id="${likesId}">${escapeHtml(post.likes_count)}</span>
        </button>
        <button class="post__action post__comments-toggle" type="button" aria-label="Комментарии" aria-expanded="false">
          <img class="post__action-icon" draggable="false" src="${commentIcon}" width="20" height="20" alt="">
          <span class="post__comments-count">${escapeHtml(post.comments_count)}</span>
        </button>
        <button class="post__action post__repost" type="button" title="${reposted ? "Убрать репост со своей страницы" : "Поделиться на своей странице"}" aria-label="${reposted ? "Убрать репост" : "Сделать репост"}" aria-pressed="${reposted}">
          <span class="post__action-icon post__repost-icon" aria-hidden="true"></span>
          <span class="post__repost-count">${escapeHtml(post.reposts_count)}</span>
        </button>
        <p class="post__like-error" role="alert"></p>
        <p class="post__repost-status" role="status"></p>
      </footer>
      <section class="post__comments" hidden aria-labelledby="post-comments-${escapeHtml(post.uid)}">
        <h2 class="post__comments-title" id="post-comments-${escapeHtml(post.uid)}">Комментарии</h2>
        <p class="post__comments-status" role="status"></p>
        <div class="post__comments-list"></div>
        <button class="post__more post__comments-more" type="button" hidden>Показать ещё</button>
        <form class="post__comments-form">
          <label class="post__comments-label">Комментарий
            <textarea name="comment" maxlength="256" placeholder="Напишите комментарий"></textarea>
          </label>
          ${filePicker}
          <button class="button button_pill button_filled" type="submit">Отправить</button>
        </form>
      </section>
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
  #isReposting = false;
  #comments: PostComment[] = [];
  #commentsOpen = false;
  #commentsLoaded = false;
  #commentsLoading = false;
  #commentsReloadPending = false;
  #commentsSending = false;
  #commentsCursor = "";
  #commentsSeenCursors = new Set<string>();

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
    this.#post = { ...post, repost_from: post.repost_from ?? this.#post.repost_from };
    if (!this.#element) {
      return;
    }
    this.#element.insertAdjacentHTML("afterend", this.#markup());
    const element = this.#element.nextElementSibling as HTMLElement;
    this.#element.remove();
    this.#bind(element);
  }

  /**
   * Перерисовывает карточку репоста, чтобы получить актуальные данные родителей.
   * Обычные публикации не затрагиваются.
   */
  refreshRepostPreview(): void {
    if (this.#post.repost_from) {
      this.update(this.#post);
    }
  }

  /**
   * Обновляет фото, сохраняя состояние публикации.
   * @param url Путь к фотографии автора.
   * @param communityUid Если задан, обновляет фото только у постов от имени этого сообщества.
   */
  setAuthorAvatar(url: string, communityUid?: string): void {
    if (!communityUid || this.#post.author_community_uid === communityUid) {
      this.update({ ...this.#post, author: { ...this.#post.author, avatar_urls: url } });
    }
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
    const canEdit = Boolean(this.#options.onEdit) &&
      (this.#options.canEdit?.(this.#post) ?? isOwn);
    return template(this.#post, canEdit, this.#options.repostSource);
  }

  /**
   * Подключает лайк, карандаш и раскрытие длинного текста.
   * @param element Элемент поста.
   */
  #bind(element: HTMLElement): void {
    this.#element = element;
    const author = this.#post.author_profile_uid;
    if ((!author || author === user.profile?.uid) && !element.querySelector(".attachment-link[download]")) {
      element.querySelector(".post__header .more-social")?.remove();
    }
    element
      .querySelector(".post__edit")
      ?.addEventListener("click", () => this.#options.onEdit?.(this.#post));
    element
      .querySelector(".post__like")
      ?.addEventListener("click", () => this.#toggleLike());
    element
      .querySelector(".post__repost")
      ?.addEventListener("click", () => void this.#repost());
    element.querySelector(".post__comments-toggle")?.addEventListener("click", () => {
      this.#commentsOpen = !this.#commentsOpen;
      this.#renderComments();
      if (this.#commentsOpen && !this.#commentsLoaded) {void this.#loadComments();}
    });
    element.querySelector(".post__comments-more")?.addEventListener("click", () => void this.#loadComments(true));
    bindFilePicker(element);
    element.querySelector<HTMLFormElement>(".post__comments-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#submitComment();
    });
    this.#renderComments();
    this.refreshLikeState();
    this.#refreshRepostState();

    element.querySelectorAll<HTMLElement>(".post__text").forEach((text) => {
      if (text.scrollHeight > text.clientHeight) {
        this.#addShowMore(text);
      }
    });
  }

  #renderComments(): void {
    const section = this.#element?.querySelector<HTMLElement>(".post__comments");
    if (!section) {return;}
    section.hidden = !this.#commentsOpen;
    this.#element?.querySelector(".post__comments-toggle")?.setAttribute("aria-expanded", String(this.#commentsOpen));
    const list = section.querySelector<HTMLElement>(".post__comments-list")!;
    list.innerHTML = this.#comments.map((comment) => {
      const author = comment.author;
      const name = displayName(author);
      const link = author.uid ? `/profile/${encodeURIComponent(author.uid)}` : "";
      const authorText = escapeHtml(name);
      return `<article class="post__comment"><p class="post__comment-author">${link ? `<a href="${link}" data-link>${authorText}</a>` : authorText}${actions(author.uid)}</p><p class="post__comment-text">${escapeHtml(comment.text)}</p>${attachmentsTemplate(comment.attachments)}<time class="post__date" datetime="${escapeHtml(comment.created_at)}">${formatDate(comment.created_at)}</time></article>`;
    }).join("");
    section.querySelector<HTMLButtonElement>(".post__comments-more")!.hidden = !this.#commentsCursor;
    this.#element!.querySelector<HTMLElement>(".post__comments-count")!.textContent = String(this.#post.comments_count);
  }

  async #loadComments(more = false): Promise<void> {
    if (more && !this.#commentsCursor) {return;}
    if (this.#commentsLoading) {
      if (!more) {
        this.#commentsReloadPending = true;
      }
      return;
    }
    this.#commentsLoading = true;
    const status = this.#element?.querySelector<HTMLElement>(".post__comments-status");
    if (status) {status.textContent = "Загрузка комментариев…";}
    const cursor = more ? this.#commentsCursor : "";
    const response = await api.postComments(this.#post.uid, cursor);
    this.#commentsLoading = false;
    if (this.#commentsReloadPending) {
      this.#commentsReloadPending = false;
      await this.#loadComments();
      return;
    }
    if (!this.#element?.isConnected) {return;}
    const currentStatus = this.#element.querySelector<HTMLElement>(".post__comments-status")!;
    if (response.status !== 200 || !response.data || !("comments" in response.data)) {
      currentStatus.textContent = serverErrorMessage(response, "Не удалось загрузить комментарии.");
      return;
    }
    if (!more) {this.#commentsSeenCursors.clear();}
    this.#commentsSeenCursors.add(cursor);
    const next = response.data.has_more ? response.data.next_cursor ?? "" : "";
    if (!more || !next || !this.#commentsSeenCursors.has(next)) {
      this.#comments = more ? [...this.#comments, ...response.data.comments] : response.data.comments;
    }
    this.#commentsCursor = next && !this.#commentsSeenCursors.has(next) ? next : "";
    this.#commentsLoaded = true;
    this.#renderComments();
    currentStatus.textContent = this.#comments.length ? "" : "Пока нет комментариев.";
  }

  async #submitComment(): Promise<void> {
    if (this.#commentsSending || !this.#element) {return;}
    const form = this.#element.querySelector<HTMLFormElement>(".post__comments-form")!;
    const input = form.elements.namedItem("comment") as HTMLTextAreaElement;
    const text = input.value.trim();
    const filesInput = form.elements.namedItem("files") as HTMLInputElement;
    const files = Array.from(filesInput.files ?? []);
    if (!text && !files.length) {return;}
    if (!user.profile) {
      this.#options.onUnauthorized?.();
      return;
    }
    this.#commentsSending = true;
    const button = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    button.disabled = true;
    form.querySelector("fieldset")!.disabled = true;
    let attachments: string[];
    try { attachments = await uploadAttachments(files); }
    catch (error) {
      this.#commentsSending = false;
      button.disabled = false;
      form.querySelector("fieldset")!.disabled = false;
      this.#element.querySelector<HTMLElement>(".post__comments-status")!.textContent = error instanceof Error ? error.message : "Не удалось загрузить файлы.";
      return;
    }
    const response = await api.createPostComment(this.#post.uid, text, attachments);
    this.#commentsSending = false;
    button.disabled = false;
    form.querySelector("fieldset")!.disabled = false;
    if (!this.#element?.isConnected) {return;}
    if (response.status === 401) { this.#options.onUnauthorized?.(); return; }
    if (response.status !== 201) {
      this.#element.querySelector<HTMLElement>(".post__comments-status")!.textContent = serverErrorMessage(response, "Не удалось отправить комментарий.");
      return;
    }
    input.value = "";
    clearFiles(form);
    this.#post = { ...this.#post, comments_count: this.#post.comments_count + 1 };
    this.#renderComments();
    await this.#loadComments();
  }

  async #repost(): Promise<void> {
    if (this.#isReposting) {
      return;
    }
    this.#isReposting = true;
    this.#refreshRepostState();
    const uid = user.profile?.uid;
    const removing = Boolean(this.#post.is_reposted_by_me);
    try {
      const confirmed = await confirmDialog({
        message: removing
          ? "Убрать репост с вашей страницы?"
          : "Поделиться публикацией на своей странице?",
        confirm: removing ? "Убрать" : "Поделиться",
        cancel: "Отменить",
      });
      if (!confirmed || !this.#element?.isConnected || uid !== user.profile?.uid) {
        return;
      }
      if (removing) {
        const response = await api.removeRepost(this.#post.uid);
        if (!this.#element?.isConnected || uid !== user.profile?.uid) {
          return;
        }
        if (response.status === 401) {
          this.#options.onUnauthorized?.();
          return;
        }
        const status = this.#element.querySelector<HTMLElement>(".post__repost-status")!;
        if (response.status !== 200 || !response.data?.repost_uid) {
          status.textContent = serverErrorMessage(response, "Не удалось удалить репост.");
          status.classList.add("post__repost-status_error");
          return;
        }
        this.#post = {
          ...this.#post,
          reposts_count: Math.max(0, this.#post.reposts_count - 1),
          is_reposted_by_me: false,
        };
        status.textContent = "Репост удалён с вашей страницы.";
        status.classList.remove("post__repost-status_error");
        this.#options.onRemoveRepost?.(response.data.repost_uid);
        return;
      }

      const response = await api.repost(this.#post.uid);
      if (!this.#element?.isConnected || uid !== user.profile?.uid) {
        return;
      }
      if (response.status === 401) {
        this.#options.onUnauthorized?.();
        return;
      }
      const status = this.#element.querySelector<HTMLElement>(".post__repost-status")!;
      if (response.status !== 201 || !response.data?.post?.uid) {
        status.textContent = serverErrorMessage(response, "Не удалось сделать репост.");
        status.classList.add("post__repost-status_error");
        return;
      }
      this.#post = {
        ...this.#post,
        reposts_count: this.#post.reposts_count + 1,
        is_reposted_by_me: true,
      };
      status.textContent = "Репост опубликован на вашей странице.";
      status.classList.remove("post__repost-status_error");
      this.#options.onRepost?.(response.data);
    } finally {
      this.#isReposting = false;
      this.#refreshRepostState();
    }
  }

  #refreshRepostState(): void {
    const button = this.#element?.querySelector<HTMLButtonElement>(".post__repost");
    if (button) {
      button.disabled = this.#isReposting;
      const reposted = Boolean(this.#post.is_reposted_by_me);
      button.setAttribute("aria-pressed", String(reposted));
      button.setAttribute("aria-label", reposted ? "Убрать репост" : "Сделать репост");
      button.title = reposted ? "Убрать репост со своей страницы" : "Поделиться на своей странице";
      button.querySelector(".post__repost-count")!.textContent = String(this.#post.reposts_count);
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
