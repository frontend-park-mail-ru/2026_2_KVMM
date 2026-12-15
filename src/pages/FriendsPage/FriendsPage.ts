import { mountWeekly } from "../../components/Weekly";
import { api } from "../../modules/api";
import type {
  ApiResult,
  RelationshipsResponse,
  ShortProfile,
} from "../../modules/api";
import type { Router } from "@nexly/router";
import { user } from "../../modules/user";
import { serverErrorMessage } from "../../modules/errors";
import { displayName } from "../../modules/profileName";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PeopleSection } from "../../components/PeopleSection/PeopleSection";
import type { PeoplePage } from "../../components/PeopleSection/PeopleSection";
import { confirmDialog } from "../../components/Dialog/Dialog";
import { friendRequests } from "../../modules/friendRequests";
import { loadIncomingUids } from "../../modules/relations";
import { openChat } from "../../modules/chats";

const MESSAGES = {
  loading: "Загружаем список друзей",
  error: "Не удалось загрузить друзей и заявки",
  noFriends: "У вас пока нет друзей, найдите их среди возможных знакомых",
  alone: "У вас пока нет друзей",
};

const REQUEST_EXISTS = "Заявка этому человеку уже есть";

/**
 * Превращает страницу связей в страницу людей для секции.
 * @param response Ответ бэка со связями.
 * @param keep Условие отбора по UUID второй стороны связи.
 * @returns Ответ со списком людей и курсором.
 */
function relationshipsPage(
  response: ApiResult<RelationshipsResponse>,
  keep: (uid: string) => boolean = () => true,
): ApiResult<PeoplePage> {
  const { status, data } = response;
  if (status !== 200 || !data?.relationships) {
    return { status, data: data as null };
  }
  return {
    status,
    data: {
      people: data.relationships
        .filter(({ profile }) => keep(profile.uid))
        .map((relationship) => relationship.profile),
      has_more: data.has_more,
      next_cursor: data.next_cursor,
    },
  };
}

/**
 * Страница друзей: входящие и отправленные заявки, возможные знакомые и список друзей. Заявку можно принять или отклонить, человека — добавить, друга — удалить.
 */
export class FriendsPage {
  #parent: HTMLElement;
  #stopWeekly?: () => void;
  #router: Router;
  #status!: HTMLElement;
  #incoming!: PeopleSection;
  #sent!: PeopleSection;
  #suggestions!: PeopleSection;
  #friends!: PeopleSection;
  #isLoaded = false;
  #isDestroyed = false;
  #unsubscribeRequests: (() => void) | null = null;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода на /login.
   */
  constructor(parent: HTMLElement, router: Router) {
    this.#parent = parent;
    this.#router = router;
  }

  /**
   * Рисует пустые секции и загружает первые страницы всех списков.
   */
  render(): void {
    const main = new AppLayout(this.#parent, this.#router, "friends").render();
    main.insertAdjacentHTML(
      "beforeend",
      `<p class="friends-status friends-status_loading" role="status">${MESSAGES.loading}</p>
      <button class="button button_outline friends-retry" type="button" hidden>Повторить загрузку</button>`,
    );
    this.#stopWeekly = mountWeekly(main, "friends");
    this.#status = main.querySelector(".friends-status") as HTMLElement;
    const retry = main.querySelector<HTMLButtonElement>(".friends-retry") as HTMLButtonElement;
    retry.addEventListener("click", () => this.#router.navigate("/friends", true));
    const incomingUids = loadIncomingUids();
    const onAction = (action: string, person: ShortProfile) =>
      this.#act(action, person);

    this.#incoming = new PeopleSection(main, {
      title: "Заявки в друзья",
      actions: [
        { name: "decline", label: "Отклонить", kind: "danger" },
        { name: "accept", label: "Принять", kind: "primary" },
      ],
      load: async (cursor) =>
        relationshipsPage(await api.incomingRequests(cursor)),
      onAction,
    });
    this.#sent = new PeopleSection(main, {
      title: "Отправленные заявки",
      actions: [{ name: "cancel", label: "Отменить", kind: "danger" }],
      load: async (cursor) => {
        const incoming = await incomingUids;
        if (incoming.status !== 200) {
          return { status: incoming.status, data: null };
        }
        return relationshipsPage(
          await api.pendingRelationships(cursor),
          (uid) => !incoming.uids.has(uid),
        );
      },
      onAction,
    });
    this.#suggestions = new PeopleSection(main, {
      title: "Возможно вы их знаете",
      actions: [{ name: "add", label: "Добавить", kind: "primary" }],
      load: async (cursor) => {
        const { status, data } = await api.suggestions(cursor);
        if (status !== 200 || !data?.profiles) {
          return { status, data: data as null };
        }
        return {
          status,
          data: {
            people: data.profiles.map(({ profile }) => profile),
            has_more: data.has_more,
            next_cursor: data.next_cursor,
          },
        };
      },
      onAction,
    });
    this.#friends = new PeopleSection(main, {
      title: "Ваши друзья",
      actions: [
        { name: "write", label: "Написать", kind: "primary" },
        { name: "remove", label: "Удалить", kind: "danger" },
      ],
      load: async (cursor) => relationshipsPage(await api.friends(cursor)),
      onAction,
    });
    [this.#incoming, this.#sent, this.#suggestions, this.#friends].forEach(
      (section) => section.render(),
    );
    const popular = new PeopleSection(main, {
      title: "Популярные пользователи",
      actions: [],
      emptyMessage: "Пока нет популярных пользователей.",
      load: async (cursor) => {
        const { status, data } = await api.popularProfiles(cursor, 10);
        return {
          status,
          data: data && Array.isArray(data.profiles) ? {
            people: data.profiles,
            has_more: data.has_more,
            next_cursor: data.next_cursor,
          } : null,
        };
      },
    });
    popular.render();
    void popular.load();
    this.#unsubscribeRequests = friendRequests.onRefresh(
      ({ profiles, pageSize, hasMore }) =>
        this.#incoming.sync(profiles, pageSize, hasMore),
    );
    void this.#loadAll(retry);
  }

  /**
   * Отписывается от проверки заявок и игнорирует ответы после ухода со страницы.
   */
  destroy(): void {
    this.#stopWeekly?.();
    this.#isDestroyed = true;
    this.#unsubscribeRequests?.();
  }

  /**
   * Забывает пользователя и ведёт на вход: сессия кончилась.
   */
  #goToLogin(): void {
    user.clear();
    this.#router.navigate("/login");
  }

  /**
   * Загружает все четыре секции параллельно. Отправленные заявки — целиком: бэк отдаёт их вперемешку с входящими.
   * @param retry Кнопка повторной загрузки.
   */
  async #loadAll(retry: HTMLButtonElement): Promise<void> {
    const statuses = await Promise.all([
      this.#incoming.load(),
      this.#sent.loadAll(),
      this.#suggestions.load(),
      this.#friends.load(),
    ]);
    if (this.#isDestroyed) {
      return;
    }
    this.#status.classList.remove("friends-status_loading");
    if (statuses.includes(401)) {
      this.#goToLogin();
      return;
    }
    if (statuses.some((status) => status !== 200)) {
      this.#status.textContent = MESSAGES.error;
      retry.hidden = false;
      return;
    }
    this.#isLoaded = true;
    this.#updateStatus();
  }

  /**
   * Текст под секциями, если друзей нет: с подсказкой про возможных знакомых или без, если и их нет.
   */
  #updateStatus(): void {
    if (!this.#isLoaded) {
      return;
    }
    let message = "";
    if (this.#friends.count === 0) {
      message =
        this.#suggestions.count > 0 ? MESSAGES.noFriends : MESSAGES.alone;
    }
    this.#status.textContent = message;
  }

  /**
   * Выполняет действие из строки человека и переносит его в нужную секцию.
   * @param action Действие в строке пользователя.
   * @param person Короткий профиль.
   */
  #act(action: string, person: ShortProfile): void {
    if (action === "accept") {
      this.#run(
        this.#incoming,
        person,
        () => api.acceptFriend(person.uid),
        () => this.#friends.prepend(person),
      );
    } else if (action === "decline") {
      this.#run(this.#incoming, person, () => api.removeFriend(person.uid));
    } else if (action === "cancel") {
      this.#run(this.#sent, person, () => api.removeFriend(person.uid));
    } else if (action === "add") {
      this.#run(
        this.#suggestions,
        person,
        () => api.addFriend(person.uid),
        () => this.#sent.prepend(person),
      );
    } else if (action === "write") {
      void this.#writeToFriend(person);
    } else if (action === "remove") {
      this.#removeFriend(person);
    }
  }

  async #writeToFriend(person: ShortProfile): Promise<void> {
    this.#friends.setError("");
    this.#friends.setBusy(person.uid, true);
    const response = await openChat(person.uid);
    if (this.#isDestroyed) {
      return;
    }
    this.#friends.setBusy(person.uid, false);
    if (response.status === 401) {
      this.#goToLogin();
    } else if (response.data?.uid) {
      this.#router.navigate(`/chats/${encodeURIComponent(response.data.uid)}`);
    } else {
      this.#friends.setError(serverErrorMessage(response, "Не удалось открыть чат"));
    }
  }

  /**
   * Спрашивает подтверждение и удаляет из друзей.
   * @param person Друг.
   */
  async #removeFriend(person: ShortProfile): Promise<void> {
    const isConfirmed = await confirmDialog({
      message: `Удалить ${displayName(person)} из друзей?`,
      confirm: "Да",
      cancel: "Нет",
    });
    if (isConfirmed && !this.#isDestroyed) {
      this.#run(this.#friends, person, () => api.removeFriend(person.uid));
    }
  }

  /**
   * Общий ход действия: блокирует строку, отправляет запрос, при успехе убирает человека из секции и обновляет значок заявок. 409 — заявка уже есть.
   * @param section Секция, где нажали кнопку.
   * @param person Короткий профиль.
   * @param send Запрос к бэку.
   * @param onDone Что сделать после успеха, например добавить человека в другую секцию.
   */
  async #run(
    section: PeopleSection,
    person: ShortProfile,
    send: () => Promise<ApiResult<unknown>>,
    onDone?: () => void,
  ): Promise<void> {
    section.setError("");
    section.setBusy(person.uid, true);
    const response = await send();
    if (this.#isDestroyed) {
      return;
    }
    section.setBusy(person.uid, false);
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    if (response.status !== 200 && response.status !== 201) {
      section.setError(
        response.status === 409 ? REQUEST_EXISTS : serverErrorMessage(response),
      );
      return;
    }
    section.remove(person.uid);
    if (section === this.#incoming) {
      friendRequests.refresh();
    }
    onDone?.();
    this.#updateStatus();
  }
}
