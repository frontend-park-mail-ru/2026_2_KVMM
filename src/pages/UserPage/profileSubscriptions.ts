import { api } from "../../modules/api";
import { communityAvatar, communityPath } from "../CommunitiesPage/communityView";
import { escapeHtml } from "@nexly/utils";
import { serverErrorMessage } from "../../modules/errors";

/**
 * Подключает постраничный публичный список сообществ, на которые подписан профиль.
 * @param panel Раскрывающийся блок списка.
 * @param profileUID UUID профиля.
 */
export function bindProfileSubscriptions(panel: HTMLDetailsElement, profileUID: string): void {
  panel.insertAdjacentHTML("beforeend", `
    <p class="profile-subscriptions__status" role="status"></p>
    <ul class="profile-subscriptions__list"></ul>
    <button class="profile-subscriptions__more" type="button" hidden>Показать ещё</button>
  `);
  const status = panel.querySelector<HTMLElement>(".profile-subscriptions__status")!;
  const list = panel.querySelector<HTMLUListElement>(".profile-subscriptions__list")!;
  const more = panel.querySelector<HTMLButtonElement>("button")!;
  let cursor = "";
  const seenCursors = new Set<string>();
  let loaded = false;
  let loading = false;

  const load = async (): Promise<void> => {
    if (loading) {
      return;
    }
    loading = true;
    more.hidden = true;
    status.textContent = "Загружаем сообщества…";
    const response = await api.profileCommunitySubscriptions(profileUID, cursor, 10);
    loading = false;
    if (!panel.isConnected) {
      return;
    }
    if (response.status !== 200 || !response.data) {
      status.textContent = serverErrorMessage(response, "Не удалось загрузить сообщества.");
      more.textContent = "Повторить загрузку";
      more.hidden = false;
      return;
    }
    const { communities, has_more: hasMore, next_cursor: nextCursor } = response.data;
    list.insertAdjacentHTML("beforeend", communities.map((community) => `
      <li>
        <a href="${communityPath(community.uid)}" data-link>
          ${communityAvatar(community)}
          <span>${escapeHtml(community.community_name)}</span>
        </a>
      </li>
    `).join(""));
    seenCursors.add(cursor);
    cursor = hasMore && nextCursor && !seenCursors.has(nextCursor) ? nextCursor : "";
    status.textContent = list.children.length ? "" : "Пользователь пока не подписан на сообщества";
    more.textContent = "Показать ещё";
    more.hidden = !cursor;
  };

  panel.addEventListener("toggle", () => {
    if (panel.open && !loaded) {
      loaded = true;
      void load();
    }
  });
  more.addEventListener("click", () => void load());
}
