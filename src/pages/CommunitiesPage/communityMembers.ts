import { api } from "../../modules/api";
import type { CommunityDetails, CommunityMember } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { displayName } from "../../modules/profileName";
import { user } from "../../modules/user";

/**
 * Создаёт ссылку на профиль участника сообщества.
 * @param member Участник сообщества.
 * @returns Ссылка на страницу профиля.
 */
function profileLink(member: CommunityMember): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = member.uid === user.profile?.uid ? "/profile" : `/profile/${encodeURIComponent(member.uid)}`;
  link.setAttribute("data-link", "");
  link.textContent = displayName(member);
  return link;
}

/**
 * Создаёт базовую строку участника для списка управления администраторами.
 * @param member Участник сообщества.
 * @param description Подпись с ролью участника.
 * @returns Элемент строки списка.
 */
function memberRow(member: CommunityMember, description: string): HTMLLIElement {
  const row = document.createElement("li");
  const profile = document.createElement("div");
  const subtitle = document.createElement("p");
  subtitle.textContent = description;
  profile.append(profileLink(member), subtitle);
  row.append(profile);
  return row;
}

/**
 * Подключает управление администраторами. При открытии показывает только
 * назначенных администраторов; поиск кандидата идёт только по nickname.
 * @param panel Раскрывающийся блок управления на странице сообщества.
 * @param community Текущее сообщество, принадлежащее владельцу.
 * @param onUnauthorized Переход на вход при завершившейся сессии.
 */
export function bindCommunityMembers(
  panel: HTMLDetailsElement,
  community: CommunityDetails,
  onUnauthorized: () => void,
): void {
  panel.insertAdjacentHTML("beforeend", `
    <p class="community__admin-title">Текущие администраторы</p>
    <p class="community__admin-status" role="status"></p>
    <ul class="community__admin-list"></ul>
    <button class="button button_outline community__admin-more" type="button" hidden>Показать ещё</button>
    <form class="community__member-search" role="search" aria-label="Поиск нового администратора">
      <label>Никнейм подписчика<input type="search" maxlength="128" name="q" autocomplete="off" required></label>
      <button class="button button_outline" type="submit">Найти</button>
    </form>
    <p class="community__candidate-status" role="status"></p>
    <ul class="community__candidate-list"></ul>
  `);
  const adminStatus = panel.querySelector<HTMLElement>(".community__admin-status")!;
  const admins = panel.querySelector<HTMLUListElement>(".community__admin-list")!;
  const more = panel.querySelector<HTMLButtonElement>(".community__admin-more")!;
  const form = panel.querySelector<HTMLFormElement>(".community__member-search")!;
  const field = form.querySelector<HTMLInputElement>("input")!;
  const candidateStatus = panel.querySelector<HTMLElement>(".community__candidate-status")!;
  const candidates = panel.querySelector<HTMLUListElement>(".community__candidate-list")!;
  let adminCursor = "";
  const seenAdminCursors = new Set<string>();
  let adminLoaded = false;
  let requestID = 0;

  /**
   * Отзывает у участника права администратора.
   * @param member Администратор, у которого отзываются права.
   * @param button Кнопка запуска действия.
   * @returns Завершается после обработки ответа сервера.
   */
  async function revoke(member: CommunityMember, button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    const response = await api.setCommunityAdmin(community.uid, member.uid, false);
    if (!panel.isConnected) {
      return;
    }
    button.disabled = false;
    if (response.status === 401) {
      onUnauthorized();
      return;
    }
    if (response.status !== 204) {
      adminStatus.textContent = serverErrorMessage(response, "Не удалось снять права администратора.");
      return;
    }
    button.closest("li")?.remove();
    adminStatus.textContent = "";
  }

  /**
   * Отрисовывает администратора сообщества с кнопкой отзыва прав.
   * @param member Администратор сообщества.
   * @returns Элемент строки списка.
   */
  function renderAdmin(member: CommunityMember): HTMLLIElement {
    const row = memberRow(member, `@${member.nickname} · Администратор`);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button_danger community__admin-revoke";
    button.textContent = "Снять права";
    button.addEventListener("click", () => void revoke(member, button));
    row.append(button);
    return row;
  }

  /**
   * Загружает очередную страницу назначенных администраторов.
   * @param reset Нужно ли очистить уже загруженный список.
   * @returns Завершается после обработки ответа сервера.
   */
  async function loadAdmins(reset: boolean = false): Promise<void> {
    if (reset) {
      adminCursor = "";
      seenAdminCursors.clear();
      admins.replaceChildren();
    }
    more.hidden = true;
    adminStatus.textContent = "Загружаем администраторов…";
    const response = await api.communityAdmins(community.uid, adminCursor);
    if (!panel.isConnected) {
      return;
    }
    if (response.status === 401) {
      onUnauthorized();
      return;
    }
    if (response.status !== 200 || !response.data) {
      adminStatus.textContent = serverErrorMessage(response, "Не удалось загрузить администраторов.");
      return;
    }
    const { admins: items, has_more: hasMore, next_cursor: nextCursor } = response.data;
    admins.append(...items.map(renderAdmin));
    seenAdminCursors.add(adminCursor);
    adminCursor = hasMore && nextCursor && !seenAdminCursors.has(nextCursor) ? nextCursor : "";
    adminStatus.textContent = admins.children.length ? "" : "Назначенных администраторов пока нет.";
    more.hidden = !adminCursor;
  }

  /**
   * Назначает подписчика администратором сообщества.
   * @param member Подписчик-кандидат.
   * @param button Кнопка запуска действия.
   * @returns Завершается после обработки ответа сервера.
   */
  async function grant(member: CommunityMember, button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    const response = await api.setCommunityAdmin(community.uid, member.uid, true);
    if (!panel.isConnected) {
      return;
    }
    button.disabled = false;
    if (response.status === 401) {
      onUnauthorized();
      return;
    }
    if (response.status !== 204) {
      candidateStatus.textContent = serverErrorMessage(response, "Не удалось назначить администратора.");
      return;
    }
    candidateStatus.textContent = "Администратор назначен.";
    await loadAdmins(true);
  }

  /**
   * Отрисовывает найденного по никнейму подписчика.
   * @param member Найденный участник сообщества.
   * @returns Элемент строки списка кандидатов.
   */
  function renderCandidate(member: CommunityMember): HTMLLIElement {
    const role = member.role === "owner" ? "Владелец" : member.role === "admin" ? "Уже администратор" : "Подписчик";
    const row = memberRow(member, `@${member.nickname} · ${role}`);
    if (member.role === "member") {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button_outline";
      button.textContent = "Назначить админом";
      button.addEventListener("click", () => void grant(member, button));
      row.append(button);
    }
    return row;
  }

  /**
   * Ищет подписчиков по никнейму для назначения администратором.
   * @returns Завершается после отображения результатов поиска.
   */
  async function searchCandidates(): Promise<void> {
    const nickname = field.value.trim();
    candidates.replaceChildren();
    if (!nickname) {
      candidateStatus.textContent = "Введите никнейм подписчика.";
      return;
    }
    const id = ++requestID;
    candidateStatus.textContent = "Ищем подписчика…";
    const response = await api.communityMembers(community.uid, nickname);
    if (id !== requestID || !panel.isConnected) {
      return;
    }
    if (response.status === 401) {
      onUnauthorized();
      return;
    }
    if (response.status !== 200 || !response.data) {
      candidateStatus.textContent = serverErrorMessage(response, "Не удалось найти подписчика.");
      return;
    }
    candidates.append(...response.data.members.map(renderCandidate));
    candidateStatus.textContent = response.data.members.length ? "" : "Подписчики с таким никнеймом не найдены.";
  }

  panel.addEventListener("toggle", () => {
    if (panel.open && !adminLoaded) {
      adminLoaded = true;
      void loadAdmins();
    }
  });
  more.addEventListener("click", () => void loadAdmins());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void searchCandidates();
  });
}
