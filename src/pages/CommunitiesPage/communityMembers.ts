import { api } from "../../modules/api";
import type { CommunityDetails, CommunityMember } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { displayName } from "../../modules/profileName";
import { user } from "../../modules/user";

const roleLabels: Record<CommunityMember["role"], string> = {
  owner: "Владелец",
  admin: "Администратор",
  moderator: "Модератор",
  member: "Участник",
};

/**
 * Подключает загрузку участников и действия с ролями владельца.
 * @param panel Раздел участников на странице.
 * @param community Текущее сообщество.
 * @param onUnauthorized Обработчик истёкшей сессии.
 */
export function bindCommunityMembers(
  panel: HTMLDetailsElement,
  community: CommunityDetails,
  onUnauthorized: () => void,
): void {
  panel.insertAdjacentHTML("beforeend", `
    <form class="community__member-search" role="search" aria-label="Поиск участников">
      <label>Имя или логин<input type="search" maxlength="128" name="q" autocomplete="off"></label>
      <button class="button button_outline" type="submit">Найти</button>
    </form>
    <p role="status"></p>
    <ul class="community__member-list"></ul>
    <button class="button button_outline" type="button" hidden>Показать ещё</button>
  `);
  const form = panel.querySelector("form")!;
  const field = panel.querySelector("input")!;
  const status = panel.querySelector("p")!;
  const list = panel.querySelector("ul")!;
  const more = panel.querySelector<HTMLButtonElement>("button[type=button]")!;
  let requestID = 0;
  let offset = 0;
  let query = "";

  function renderMember(member: CommunityMember): HTMLLIElement {
    const row = document.createElement("li");
    const profile = document.createElement("div");
    const name = document.createElement("a");
    name.href = member.uid === user.profile?.uid ? "/profile" : `/profile/${encodeURIComponent(member.uid)}`;
    name.setAttribute("data-link", "");
    name.textContent = displayName(member);
    const role = document.createElement("p");
    role.textContent = `@${member.nickname} · ${roleLabels[member.role]}`;
    profile.append(name, role);
    row.append(profile);
    if (community.can_delete && (member.role === "member" || member.role === "admin")) {
      const action = document.createElement("button");
      action.type = "button";
      action.className = "button button_outline";
      const updateAction = () => {
        action.textContent = member.role === "admin" ? "Снять права" : "Назначить админом";
        action.setAttribute("aria-label", `${action.textContent} — ${name.textContent}`);
      };
      updateAction();
      action.addEventListener("click", async () => {
        const grant = member.role === "member";
        action.disabled = true;
        const response = await api.setCommunityAdmin(community.uid, member.uid, grant);
        if (!panel.isConnected) {
          return;
        }
        action.disabled = false;
        if (response.status === 401) {
          onUnauthorized();
          return;
        }
        if (response.status !== 204) {
          status.textContent = serverErrorMessage(response, "Не удалось изменить роль участника.");
          return;
        }
        member.role = grant ? "admin" : "member";
        role.textContent = `@${member.nickname} · ${roleLabels[member.role]}`;
        updateAction();
        status.textContent = grant ? "Администратор назначен." : "Права администратора сняты.";
      });
      row.append(action);
    }
    return row;
  }

  async function load(): Promise<void> {
    const id = ++requestID;
    more.hidden = true;
    status.textContent = "Загружаем участников…";
    const response = await api.communityMembers(community.uid, query, offset);
    if (id !== requestID || !panel.isConnected) {
      return;
    }
    if (response.status === 401) {
      onUnauthorized();
      return;
    }
    if (response.status !== 200 || !response.data) {
      status.textContent = serverErrorMessage(response, "Не удалось загрузить участников.");
      more.textContent = "Повторить загрузку";
      more.hidden = false;
      return;
    }
    const { members, has_more: hasMore } = response.data;
    list.append(...members.map(renderMember));
    offset += members.length;
    status.textContent = offset ? "" : "Участники не найдены.";
    more.textContent = "Показать ещё";
    more.hidden = !hasMore;
  }

  panel.addEventListener("toggle", () => {
    if (panel.open && requestID === 0) {
      void load();
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    query = field.value.trim();
    offset = 0;
    list.replaceChildren();
    void load();
  });
  more.addEventListener("click", () => void load());
}
