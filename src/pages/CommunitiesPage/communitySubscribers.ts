import { avatarTemplate } from "../../modules/avatar";
import { api } from "../../modules/api";
import type { ShortProfile } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { displayName } from "../../modules/profileName";
import { escapeHtml } from "@nexly/utils";

/**
 * Подключает постраничный публичный список подписчиков сообщества.
 * @param panel Раскрывающийся блок списка.
 * @param communityUID UUID сообщества.
 */
export function bindCommunitySubscribers(panel: HTMLDetailsElement, communityUID: string): void {
  panel.insertAdjacentHTML("beforeend", `
    <p class="community__subscriber-status" role="status"></p>
    <ul class="community__subscriber-list"></ul>
    <button class="community__subscriber-more" type="button" hidden>Показать ещё</button>
  `);
  const status = panel.querySelector<HTMLElement>(".community__subscriber-status")!;
  const list = panel.querySelector<HTMLUListElement>(".community__subscriber-list")!;
  const more = panel.querySelector<HTMLButtonElement>("button")!;
  let cursor = "";
  const seenCursors = new Set<string>();
  let loaded = false;
  let loading = false;

  const render = (profile: ShortProfile): string => {
    const name = displayName(profile);
    return `<li>
      <a href="/profile/${encodeURIComponent(profile.uid)}" data-link>
        ${avatarTemplate("community-subscriber", name, profile.avatar_url ?? profile.avatar_urls ?? "")}
        <span>${escapeHtml(name)}</span>
      </a>
    </li>`;
  };

  const load = async (): Promise<void> => {
    if (loading) {
      return;
    }
    loading = true;
    more.hidden = true;
    status.textContent = "Загружаем подписчиков…";
    const response = await api.communitySubscribers(communityUID, cursor);
    loading = false;
    if (!panel.isConnected) {
      return;
    }
    if (response.status !== 200 || !response.data) {
      status.textContent = serverErrorMessage(response, "Не удалось загрузить подписчиков.");
      more.textContent = "Повторить загрузку";
      more.hidden = false;
      return;
    }
    const { profiles, has_more: hasMore, next_cursor: nextCursor } = response.data;
    list.insertAdjacentHTML("beforeend", profiles.map(render).join(""));
    seenCursors.add(cursor);
    cursor = hasMore && nextCursor && !seenCursors.has(nextCursor) ? nextCursor : "";
    status.textContent = list.children.length ? "" : "Подписчиков пока нет.";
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
