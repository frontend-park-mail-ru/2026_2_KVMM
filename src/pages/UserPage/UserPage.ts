import { actions } from "../../modules/safety";
import { api } from "../../modules/api";
import type { ApiResult, Profile, ProfileInterest } from "../../modules/api";
import type { Router, RouteParams } from "@nexly/router";
import { user } from "../../modules/user";
import { people } from "../../modules/people";
import { findRelation } from "../../modules/relations";
import { openChat, writeAttributes } from "../../modules/chats";
import { friendRequests } from "../../modules/friendRequests";
import type { RelationStatus } from "../../modules/relations";
import { displayName } from "../../modules/profileName";
import { serverErrorMessage } from "../../modules/errors";
import { escapeHtml } from "@nexly/utils";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { confirmDialog } from "../../components/Dialog/Dialog";
import { replaceProfileCard } from "../../components/ProfileCard/ProfileCard";
import { bindProfileSubscriptions } from "./profileSubscriptions";
import messageIcon from "../../components/ProfileCard/icons/message.svg";

const MESSAGES = {
  loading: "Загружаем страницу пользователя",
  empty: "Этот пользователь еще ничего не написал",
  end: "Нет более старых постов",
  error: "Произошла ошибка, обновите страницу",
};

const UNKNOWN_NAME = "Пользователь";
const MISSING_NAME = "Пользователь не найден";
const RELATION_ERROR = "Не удалось узнать, друзья ли вы";

/**
 * Кнопка-пилюля действия на карточке человека.
 * @param action Значение data-action.
 * @param label Подпись.
 * @param modifier Дополнительный модификатор кнопки с пробелом впереди.
 * @returns Разметка кнопки.
 */
function button(action: string, label: string, modifier: string = ""): string {
  return `<button class="button button_pill${modifier}" type="button" data-action="${action}">${label}</button>`;
}

const ACTIONS: Record<RelationStatus, string> = {
  none: button("add", "Добавить в друзья"),
  sent: button("cancel", "Отменить заявку", " button_alert"),
  incoming:
    button("accept", "Принять заявку", " button_filled") +
    button("decline", "Отклонить заявку", " button_alert"),
  friend: button("remove", "Удалить из друзей", " button_alert"),
};

const NEXT_RELATION: Record<string, RelationStatus> = {
  add: "sent",
  cancel: "none",
  accept: "friend",
  decline: "none",
  remove: "none",
};

/**
 * Страница другого пользователя /profile/:id: профиль, кнопки дружбы и его посты.
 */
export class UserPage {
  #parent: HTMLElement;
  #router: Router;
  #profileUid: string;
  #card!: HTMLElement;
  #list!: PostList;
  #name: string | null = null;
  #avatarPath: string | null = null;
  #interests: ProfileInterest[] = [];
  #details: Partial<Pick<Profile, "bio" | "birthday" | "city" | "education" | "workplace" | "nickname" | "email" | "phone_number">> = {};
  #limited=false;
  #restriction?: Profile["message_restriction"];
  #relation: RelationStatus | null = null;
  #error = "";
  #isPostsLoaded = false;
  #isRelationLoaded = false;
  #isProfileLoaded = false;
  #isMissing = false;
  #isDestroyed = false;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода на /login.
   * @param params Параметры пути, id — UUID профиля пользователя.
   */
  constructor(parent: HTMLElement, router: Router, params: RouteParams) {
    this.#parent = parent;
    this.#router = router;
    this.#profileUid = params.id.toLowerCase();
  }

  /**
   * Рисует карточку с известным из ленты, списков или чатов именем, затем загружает профиль, посты и связь с пользователем.
   */
  render(): void {
    const known = people.get(this.#profileUid);
    this.#name = known?.name ?? null;
    this.#avatarPath = known?.avatarUrl || null;

    const main = new AppLayout(this.#parent, this.#router, null).render();
    main.insertAdjacentHTML("beforeend", "<section></section>");
    this.#card = main.lastElementChild as HTMLElement;
    this.#renderCard();
    main.insertAdjacentHTML("beforeend", '<details class="profile-subscriptions"><summary>Сообщества пользователя</summary></details>');
    bindProfileSubscriptions(
      main.querySelector(".profile-subscriptions") as HTMLDetailsElement,
      this.#profileUid,
    );
    main.addEventListener("click", (event) => {
      const target = (event.target as Element).closest<HTMLElement>(
        ".profile-card [data-action]",
      );
      if (target?.dataset.action) {
        this.#act(target.dataset.action);
      }
    });

    this.#list = new PostList(main, {
      load: async (cursor, limit) => {
        const response = await api.userPosts(this.#profileUid, cursor, limit);
        const author = response.data?.posts?.[0]?.author;
        this.#isPostsLoaded = true;
        this.#learn(
          author?.name ?? "",
          author ? (author.avatar_urls ?? "") : null,
        );
        return response;
      },
      messages: MESSAGES,
      onUnauthorized: () => this.#goToLogin(),
    });
    this.#list.render();
    this.#loadProfile();
    this.#loadRelation();
    this.#loadInterests();
  }

  /**
   * Останавливает подгрузку и игнорирует ответы, пришедшие после ухода со страницы.
   */
  destroy(): void {
    this.#isDestroyed = true;
    this.#list?.destroy();
  }

  /**
   * Забывает пользователя и ведёт на вход: сессия кончилась.
   */
  #goToLogin(): void {
    user.clear();
    this.#router.navigate("/login");
  }

  /**
   * Перерисовывает карточку человека: имя, аватар, «О себе», дату рождения, кнопки по связи, «Написать» и ошибку. У несуществующего профиля кнопок нет.
   */
  #renderCard(): void {
    const write = this.#isProfileLoaded ? writeAttributes(this.#restriction) : "disabled";
    const buttons = `<button class="button button_pill" type="button" data-action="write" ${write}><i class="profile-symbol" style="--symbol:url(${messageIcon})" aria-hidden="true"></i>Написать сообщение</button>`
      + (this.#relation ? ACTIONS[this.#relation] : "");
    const error = this.#error ? `<p class="profile-card__error" role="alert">${escapeHtml(this.#error)}</p>` : "";
    this.#card = replaceProfileCard(this.#card, {
      name: this.#name,
      avatarPath: this.#avatarPath,
      interests: this.#interests,
      ...this.#details,
      headerActions: this.#isMissing ? "" : actions(this.#profileUid),
      actions: this.#isMissing ? "" : (this.#limited ? "" : buttons) + error,
    });
  }

  /**
   * Учитывает имя и аватарку из очередного источника. Точный источник (профиль, связи) заменяет имя из постов; аватарку меняет только профиль, остальные лишь заполняют неизвестную. «Пользователь» и буква вместо аватарки ставятся, только когда проверены все источники.
   * @param name Имя или пустая строка.
   * @param avatarPath Путь к аватарке, пустая строка — её нет, null — источник о ней не знает.
   * @param isExact Источник с именем в правильном порядке.
   * @param isProfile Источник — сам профиль человека.
   */
  #learn(
    name: string,
    avatarPath: string | null,
    isExact: boolean = false,
    isProfile: boolean = false,
  ): void {
    if (this.#isDestroyed || this.#isMissing) {
      return;
    }
    if (name && (isExact || !this.#name || this.#name === UNKNOWN_NAME)) {
      this.#name = name;
    }
    if (avatarPath !== null && (isProfile || this.#avatarPath === null)) {
      this.#avatarPath = avatarPath;
    }
    if (
      this.#isPostsLoaded &&
      this.#isRelationLoaded &&
      this.#isProfileLoaded
    ) {
      this.#name ??= UNKNOWN_NAME;
      this.#avatarPath ??= "";
    }
    if (this.#name && this.#name !== UNKNOWN_NAME) {
      people.remember(this.#profileUid, {
        name: this.#name,
        avatarUrl: this.#avatarPath ?? "",
      });
    }
    this.#renderCard();
  }

  /**
   * Загружает профиль: имя, аватарку, «О себе» и дату рождения. Аватарки приходят списком, новые сначала. 404 — такого пользователя нет.
   */
  async #loadProfile(): Promise<void> {
    const { status, data } = await api.profileByUid(this.#profileUid);
    if (this.#isDestroyed) {
      return;
    }
    if (status === 401) {
      this.#goToLogin();
      return;
    }
    this.#isProfileLoaded = true;
    if (status === 404) {
      this.#isMissing = true;
      this.#name = MISSING_NAME;
      this.#avatarPath = "";
      this.#renderCard();
      return;
    }
    const profile = status === 200 ? data : null;
    this.#limited=Boolean(profile?.interaction_disabled);
    this.#restriction = profile?.message_restriction;
    this.#details = {
      bio: profile?.bio,
      birthday: profile?.birthday,
      city: profile?.city,
      education: profile?.education,
      workplace: profile?.workplace,
      nickname: profile?.nickname,
      email: profile?.email,
      phone_number: profile?.phone_number,
    };
    this.#learn(
      profile ? displayName(profile) : "",
      profile ? (profile.avatar_urls?.[0] ?? "") : null,
      true,
      true,
    );
  }

  /** Загружает публичный список интересов владельца страницы. */
  async #loadInterests(): Promise<void> {
    const response = await api.profileInterests(this.#profileUid);
    if (this.#isDestroyed) {
      return;
    }
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    if (response.status === 200 && Array.isArray(response.data?.interests)) {
      this.#interests = response.data.interests;
      this.#renderCard();
    }
  }

  /**
   * Узнаёт, кто вы друг другу, и берёт имя из списка связей.
   */
  async #loadRelation(): Promise<void> {
    const result = await findRelation(this.#profileUid);
    if (this.#isDestroyed) {
      return;
    }
    if (result.status === 401) {
      this.#goToLogin();
      return;
    }
    this.#isRelationLoaded = true;
    this.#relation = result.status === 200 ? result.relation : null;
    this.#error = result.status === 200 ? "" : RELATION_ERROR;
    const profile = result.profile;
    this.#learn(
      profile ? displayName(profile) : "",
      profile ? (profile.avatar_urls ?? "") : null,
      true,
    );
  }

  /**
   * Запрос к бэку для кнопки дружбы. Отклонение, отмена и удаление — один и тот же запрос.
   * @param action Действие кнопки.
   * @returns Ответ бэка.
   */
  #send(action: string): Promise<ApiResult<unknown>> {
    if (action === "add") {
      return api.addFriend(this.#profileUid);
    }
    if (action === "accept") {
      return api.acceptFriend(this.#profileUid);
    }
    return api.removeFriend(this.#profileUid);
  }

  /**
   * Открывает чат с человеком и переходит в диалог.
   */
  async #write(): Promise<void> {
    this.#setButtonsDisabled(true);
    const response = await openChat(this.#profileUid);
    if (this.#isDestroyed) {
      return;
    }
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    if (response.data?.uid) {
      this.#router.navigate(`/chats/${encodeURIComponent(response.data.uid)}`);
      return;
    }
    this.#error = serverErrorMessage(response);
    this.#renderCard();
  }

  /**
   * Блокирует кнопки карточки, пока идёт запрос.
   * @param isDisabled Заблокировать ли.
   */
  #setButtonsDisabled(isDisabled: boolean): void {
    this.#card
      .querySelectorAll("button")
      .forEach((element) => (element.disabled = isDisabled));
  }

  /**
   * Нажатие кнопки на карточке. Удаление из друзей — после подтверждения. 409 и 404 значат, что связь уже поменялась, — тогда она загружается заново.
   * @param action Действие кнопки.
   */
  async #act(action: string): Promise<void> {
    if (action === "write") {
      this.#write();
      return;
    }
    if (!(action in NEXT_RELATION)) {
      return;
    }
    if (action === "remove") {
      const isConfirmed = await confirmDialog({
        message: `Удалить ${this.#name ?? UNKNOWN_NAME} из друзей?`,
        confirm: "Да",
        cancel: "Нет",
      });
      if (!isConfirmed || this.#isDestroyed) {
        return;
      }
    }
    this.#setButtonsDisabled(true);
    const response = await this.#send(action);
    if (this.#isDestroyed) {
      return;
    }
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    if (action === "accept" || action === "decline") {
      friendRequests.refresh();
    }
    if (response.status === 409 || response.status === 404) {
      await this.#loadRelation();
      return;
    }
    const isDone = response.status === 200 || response.status === 201;
    this.#error = isDone ? "" : serverErrorMessage(response);
    if (isDone) {
      this.#relation = NEXT_RELATION[action];
      if (action === "accept" || action === "remove") {
        this.#isProfileLoaded = false;
        void this.#loadProfile();
      }
    }
    this.#renderCard();
  }
}
