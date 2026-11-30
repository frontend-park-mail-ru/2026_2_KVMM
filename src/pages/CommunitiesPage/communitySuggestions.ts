import { escapeHtml, formatDate, nextCursor } from "@nexly/utils";
import { confirmDialog } from "../../components/Dialog/Dialog";
import { api } from "../../modules/api";
import type { Post } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";

/**
 * Подключает очередь предложенных постов на странице сообщества.
 * @param panel Раздел модерации.
 * @param communityUid UUID сообщества.
 * @param onApproved Добавляет опубликованный пост в список сообщества.
 * @param onUnauthorized Обработчик истёкшей сессии.
 */
export function bindCommunitySuggestions(
  panel: HTMLDetailsElement,
  communityUid: string,
  onApproved: (post: Post) => void,
  onUnauthorized: () => void,
): void {
  panel.insertAdjacentHTML("beforeend", `
    <p class="community__meta" role="status"></p>
    <ul class="community__suggestion-list"></ul>
    <div class="community__actions">
      <button class="button button_outline" type="button" data-suggestions-refresh>Обновить</button>
      <button class="button button_outline" type="button" data-suggestions-more hidden>Показать ещё</button>
    </div>
  `);
  const status = panel.querySelector("p")!;
  const list = panel.querySelector("ul")!;
  const refresh = panel.querySelector<HTMLButtonElement>("[data-suggestions-refresh]")!;
  const more = panel.querySelector<HTMLButtonElement>("[data-suggestions-more]")!;
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor = "";
  let loading = false;
  let moderating = false;

  /**
   * Загружает страницу предложенных публикаций.
   * @param reset Нужно ли начать список с первой страницы.
   * @returns Завершается после обработки ответа сервера.
   */
  async function load(reset = false): Promise<void> {
    if (loading || moderating) {
      return;
    }
    loading = true;
    refresh.disabled = more.disabled = true;
    status.textContent = "Загружаем предложения…";
    const response = await api.communitySuggestions(communityUid, reset ? "" : cursor, 10);
    if (!panel.isConnected) {
      return;
    }
    loading = false;
    refresh.disabled = more.disabled = false;
    if (response.status === 401) {
      onUnauthorized();
      return;
    }
    if (response.status !== 200 || !Array.isArray(response.data?.posts)) {
      status.textContent = serverErrorMessage(response, "Не удалось загрузить предложения.");
      return;
    }
    if (reset) {
      seen.clear();
      cursors.clear();
      cursor = "";
      list.replaceChildren();
    }
    for (const post of response.data.posts) {
      if (!seen.has(post.uid)) {
        seen.add(post.uid);
        list.insertAdjacentHTML("beforeend", `
          <li data-post-uid="${escapeHtml(post.uid)}">
            <div class="community__suggestion-author">
              <strong>${escapeHtml(post.author.name)}</strong>
              <time datetime="${escapeHtml(post.created_at)}">${formatDate(post.created_at)}</time>
            </div>
            <p class="community__suggestion-text">${escapeHtml(post.post_text ?? "")}</p>
            <div class="community__actions">
              <button class="button button_primary" type="button" data-moderate="approve">Одобрить</button>
              <button class="button button_outline" type="button" data-moderate="reject">Отклонить</button>
            </div>
          </li>
        `);
      }
    }
    cursors.add(cursor);
    const next = nextCursor(cursor, response.data, cursors);
    cursor = next.cursor;
    more.hidden = !next.hasMore;
    status.textContent = list.children.length ? "" : "Предложений пока нет.";
  }

  /**
   * Одобряет или отклоняет предложенную публикацию.
   * @param row Строка публикации в очереди.
   * @param uid UUID предложенной публикации.
   * @param approve Нужно ли опубликовать предложение.
   * @returns Завершается после обработки решения модератора.
   */
  async function moderate(row: HTMLElement, uid: string, approve: boolean): Promise<void> {
    if (moderating || loading) {
      return;
    }
    moderating = true;
    const buttons = row.querySelectorAll("button");
    buttons.forEach((button) => { button.disabled = true; });
    try {
      if (!approve && !await confirmDialog({
        message: "Отклонить предложенный пост?",
        confirm: "Отклонить",
        cancel: "Отменить",
      })) {
        return;
      }
      if (!panel.isConnected) {
        return;
      }
      const approved = approve ? await api.approveCommunitySuggestion(communityUid, uid) : undefined;
      const response = approved ?? await api.rejectCommunitySuggestion(communityUid, uid);
      if (!panel.isConnected) {
        return;
      }
      if (response.status === 401) {
        onUnauthorized();
      } else if (approved?.status === 200 && approved.data?.uid) {
        onApproved(approved.data);
        row.remove();
        status.textContent = "Пост опубликован в сообществе.";
      } else if (!approve && response.status === 204) {
        row.remove();
        status.textContent = "Пост отклонён.";
      } else {
        status.textContent = serverErrorMessage(response, "Не удалось обработать предложение.");
      }
    } finally {
      moderating = false;
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  panel.addEventListener("toggle", () => {
    if (panel.open) {
      void load(true);
    }
  });
  refresh.addEventListener("click", () => void load(true));
  more.addEventListener("click", () => void load());
  list.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("[data-moderate]");
    const row = button?.closest<HTMLElement>("[data-post-uid]");
    if (button && row?.dataset.postUid) {
      void moderate(row, row.dataset.postUid, button.dataset.moderate === "approve");
    }
  });
}
