import { updateOfflinePost } from "../../modules/offlineFeed";
import { uploadAttachments } from "../../modules/attachments";
import { api, isSession } from "../../modules/api";
import type {
  ApiResult,
  Avatar,
  Post as PostData,
  Profile,
  ProfileInterest,
} from "../../modules/api";
import type { Router } from "@nexly/router";
import { user } from "../../modules/user";
import { postRuntime } from "../../modules/postRuntime";
import { registerFieldError, serverErrorMessage } from "../../modules/errors";
import { displayName } from "../../modules/profileName";
import { signupDraft } from "../../modules/signupDraft";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { PostEditor } from "../../components/PostEditor/PostEditor";
import { ProfileEditor } from "../../components/ProfileEditor/ProfileEditor";
import type { ProfileChanges } from "../../components/ProfileEditor/ProfileEditor";
import type { ProfileCardData } from "../../components/ProfileCard/ProfileCard";
import { confirmDialog } from "../../components/Dialog/Dialog";
import {
  profileCardTemplate,
  replaceProfileCard,
} from "../../components/ProfileCard/ProfileCard";
import editIcon from "../../components/ProfileCard/icons/edit.svg";

const MESSAGES = {
  loading: "Загружаем вашу страницу",
  empty: "Напишите свой первый пост",
  end: "Нет более старых постов",
  error: "Произошла ошибка, обновите страницу",
};

const PROFILE_PATH = "/profile";
const EMAIL_CODE_PATH = "/profile/code";
const PHONE_TAKEN = "Этот номер уже используется";
const EMAIL_TAKEN = "Этот email уже занят";

const EDIT_BUTTON =
  `<button class="profile-card__edit" type="button" data-action="edit-profile" aria-label="Изменить данные профиля" title="Изменить данные профиля"><i class="profile-symbol" style="--symbol:url(${editIcon})" aria-hidden="true"></i></button>`;

/**
 * Данные карточки своего профиля с кнопкой «Редактировать профиль».
 * @param profile Профиль.
 * @param avatarPath Путь к аватарке, пустая строка — её нет, null — ещё не загружена.
 * @param interests Текущий список интересов владельца профиля.
 * @returns Данные для карточки.
 */
function cardData(
  profile: Profile,
  avatarPath: string | null,
  interests: ProfileInterest[],
): ProfileCardData {
  return {
    name: displayName(profile),
    nickname: profile.nickname,
    email: profile.email,
    phone_number: profile.phone_number,
    avatarPath,
    bio: profile.bio,
    birthday: profile.birthday,
    city: profile.city,
    education: profile.education,
    workplace: profile.workplace,
    interests,
    headerActions: EDIT_BUTTON,
  };
}

/**
 * Страница своего профиля: карточка с именем, аватаром и рассказом о себе, редактирование профиля, создание поста и свои посты с правкой и удалением.
 */
export class ProfilePage {
  #parent: HTMLElement;
  #router: Router;
  #card!: HTMLElement;
  #profileEditor!: ProfileEditor;
  #editor!: PostEditor;
  #list!: PostList;
  #avatarPath: string | null = null;
  #interests: ProfileInterest[] = [];
  #isDestroyed = false;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода на /login и на экран кода email.
   */
  constructor(parent: HTMLElement, router: Router) {
    this.#parent = parent;
    this.#router = router;
  }

  /**
   * Рисует профиль из текущей сессии, обновляет его с бэка и загружает свои посты. Если вернулись с экрана кода из-за занятого email, сразу открывает форму с ошибкой.
   */
  render(): void {
    const profile = user.profile as Profile;
    const main = new AppLayout(this.#parent, this.#router, "profile").render();
    main.insertAdjacentHTML(
      "beforeend",
      profileCardTemplate(cardData(profile, this.#avatarPath, this.#interests)),
    );
    this.#card = main.lastElementChild as HTMLElement;
    main.addEventListener("click", (event) => {
      const target = (event.target as Element).closest<HTMLElement>("[data-action]");
      if (target?.dataset.action === "edit-profile") {
        this.#openProfileEditor();
      }
    });

    this.#profileEditor = new ProfileEditor(main, {
      onSubmit: (changes) => this.#saveProfile(changes),
      onCancel: () => this.#closeProfileEditor(),
    });
    this.#profileEditor.render();

    this.#editor = new PostEditor(main, {
      onSubmit: (text, post, files) => this.#save(text, post, files),
      onDelete: (post) => this.#delete(post),
    });
    this.#editor.render();

    this.#list = new PostList(main, {
      load: (cursor, limit) => api.userPosts(profile.uid, cursor, limit),
      messages: MESSAGES,
      onEdit: (post) => this.#editPost(post),
      showNewReposts: true,
      onUnauthorized: () => this.#goToLogin(),
    });
    this.#list.render();

    this.#showEmailError();
    this.#refreshProfile();
    this.#loadAvatar();
    this.#loadInterests();
  }

  /**
   * Останавливает подгрузку и игнорирует ответы, пришедшие после ухода со страницы.
   */
  destroy(): void {
    this.#isDestroyed = true;
    this.#list?.destroy();
    this.#profileEditor?.destroy();
    this.#editor?.destroy();
  }

  /**
   * Забывает пользователя и ведёт на вход: сессия кончилась.
   */
  #goToLogin(): void {
    user.clear();
    this.#router.navigate("/login");
  }

  /**
   * Перерисовывает карточку профиля на месте старой.
   * @param profile Профиль.
   */
  #renderCard(profile: Profile): void {
    this.#card = replaceProfileCard(
      this.#card,
      cardData(profile, this.#avatarPath, this.#interests),
    );
  }

  /**
   * Запоминает новый профиль в сессии и показывает его в карточке.
   * @param profile Профиль от бэка.
   */
  #applyProfile(profile: Profile): void {
    user.setProfile(profile);
    this.#renderCard(profile);
  }

  /** Загружает теги из публичного API профиля. */
  async #loadInterests(): Promise<void> {
    const response = await api.profileInterests((user.profile as Profile).uid);
    if (this.#isDestroyed) {
      return;
    }
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    if (response.status === 200 && Array.isArray(response.data?.interests)) {
      this.#interests = response.data.interests;
      this.#renderCard(user.profile as Profile);
    }
  }


  /**
   * Перезапрашивает профиль: страница сначала рисуется из сессии, а данные могли поменяться в другой вкладке. Открытая форма получает свежие значения.
   */
  async #refreshProfile(): Promise<void> {
    const { status, data } = await api.me();
    if (this.#isDestroyed) {
      return;
    }
    if (status === 401) {
      this.#goToLogin();
      return;
    }
    if (status === 200 && isSession(data)) {
      this.#applyProfile(data.profile);
      if (this.#profileEditor.isOpen) {
        this.#profileEditor.commit(data.profile);
      }
    }
  }

  /**
   * Загружает текущую аватарку: /auth/me её не отдаёт, берём первую из списка аватарок. До ответа круг пустой, без буквы, чтобы буква не сменялась картинкой.
   */
  async #loadAvatar(): Promise<void> {
    const { status, data } = await api.avatars();
    if (this.#isDestroyed) {
      return;
    }
    this.#avatarPath = status === 200 ? (data?.avatars?.[0]?.url ?? "") : "";
    if (status === 200) {
      this.#list.setAuthorAvatar(this.#avatarPath);
    }
    this.#renderCard(user.profile as Profile);
  }

  /**
   * Открывает форму профиля и прячет редактор постов, чтобы не было двух форм сразу.
   */
  #openProfileEditor(): void {
    if (this.#profileEditor.isOpen) {
      return;
    }
    this.#editor.close();
    this.#editor.hide(true);
    this.#profileEditor.open(
      user.profile as Profile,
      this.#avatarPath ? api.mediaUrl(this.#avatarPath) : "",
      this.#interests,
    );
  }

  /**
   * Закрывает форму профиля и возвращает кнопку «Создать пост».
   */
  #closeProfileEditor(): void {
    this.#profileEditor.close();
    this.#editor.hide(false);
  }

  /**
   * Если вернулись с экрана кода из-за занятого email, открывает форму с этим email и ошибкой под полем.
   */
  #showEmailError(): void {
    const email = signupDraft.pendingEmail();
    if (email?.back !== PROFILE_PATH) {
      return;
    }
    const error = signupDraft.takeFieldError();
    signupDraft.clearPendingEmail();
    if (!error) {
      return;
    }
    this.#openProfileEditor();
    this.#profileEditor.setValue("email", email.email);
    this.#profileEditor.setFieldError(error.field, error.message);
  }

  /**
   * Открывает правку поста, закрыв форму профиля.
   * @param post Пост.
   */
  #editPost(post: PostData): void {
    if (this.#profileEditor.isOpen) {
      this.#closeProfileEditor();
    }
    this.#editor.edit(post);
  }

  /**
   * Показывает ошибку сохранения профиля: под полем, если бэк назвал поле или ответил 409 о занятом значении, иначе — общей строкой. 401 ведёт на вход.
   * @param response Ответ бэка.
   * @param field Поле, к которому относится 409: email или phone_number.
   */
  #showProfileError(response: ApiResult<unknown>, field?: string): void {
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    const fieldError = response.status === 400 && registerFieldError(response);
    if (fieldError) {
      this.#profileEditor.setFieldError(fieldError.field, fieldError.message);
      return;
    }
    if (field && response.status === 409) {
      this.#profileEditor.setFieldError(
        field,
        field === "email" ? EMAIL_TAKEN : PHONE_TAKEN,
      );
      return;
    }
    this.#profileEditor.setError(serverErrorMessage(response));
  }

  /**
   * Сохраняет форму по шагам: поля, аватарка, затем код на новый email. Следующий шаг идёт, только если удался предыдущий. Без смены email форма закрывается сразу.
   * @param changes Изменения из формы.
   */
  async #saveProfile(changes: ProfileChanges): Promise<void> {
    this.#profileEditor.setBusy(true);
    const isSaved =
      (await this.#saveFields(changes)) &&
      (await this.#saveAvatar(changes)) &&
      (await this.#saveInterests(changes)) &&
      (await this.#sendEmailCode(changes));
    if (this.#isDestroyed) {
      return;
    }
    this.#profileEditor.setBusy(false);
    if (isSaved && changes.email === null) {
      this.#closeProfileEditor();
    }
  }

  /**
   * Отправляет изменённые поля одним PATCH.
   * @param changes Изменения из формы.
   * @param changes.fields Поля для PATCH.
   * @returns true, если сохранено или отправлять нечего.
   */
  async #saveFields({ fields }: ProfileChanges): Promise<boolean> {
    if (Object.keys(fields).length === 0) {
      return true;
    }
    const response = await api.updateProfile(fields);
    if (this.#isDestroyed) {
      return false;
    }
    if (response.status === 200 && response.data?.uid) {
      this.#applyProfile(response.data);
      this.#profileEditor.commit(response.data);
      return true;
    }
    this.#showProfileError(response, "phone_number");
    return false;
  }

  /**
   * Загружает аватарку. При лимите в 10 аватарок с подтверждением удаляет самую старую и пробует ещё раз.
   * @param file Файл картинки.
   * @returns Ответ бэка на загрузку.
   */
  async #uploadAvatar(file: File): Promise<ApiResult<Avatar>> {
    const response = await api.uploadAvatar(file);
    if (response.status !== 409 || response.data?.code !== "avatar_limit") {
      return response;
    }
    const { data } = await api.avatars();
    const oldest = data?.avatars?.at(-1);
    if (!oldest || this.#isDestroyed) {return response;}
    const confirmed = await confirmDialog({
      message: "Достигнут лимит аватарок. Удалить самую старую? Если загрузка новой не удастся, вернуть удалённую фотографию не получится.",
      confirm: "Удалить и загрузить",
      cancel: "Отмена",
    });
    if (!confirmed || this.#isDestroyed || (await api.deleteAvatar(oldest.uid)).status !== 204) {
      return response;
    }
    return api.uploadAvatar(file);
  }

  /**
   * Загружает новую аватарку и показывает её в карточке и форме.
   * @param changes Изменения из формы.
   * @param changes.avatar Новая аватарка или null.
   * @returns true, если загружена или загружать нечего.
   */
  async #saveAvatar({ avatar }: ProfileChanges): Promise<boolean> {
    if (!avatar) {
      return true;
    }
    const response = await this.#uploadAvatar(avatar);
    if (this.#isDestroyed) {
      return false;
    }
    if (response.status === 201 && response.data?.url) {
      this.#avatarPath = response.data.url;
      this.#list.setAuthorAvatar(this.#avatarPath);
      this.#renderCard(user.profile as Profile);
      this.#profileEditor.setAvatar(api.mediaUrl(this.#avatarPath));
      return true;
    }
    if (response.status === 400 || response.status === 409) {
      this.#profileEditor.setFieldError("avatar", serverErrorMessage(response));
      return false;
    }
    this.#showProfileError(response);
    return false;
  }

  /**
   * Применяет добавления и удаления интересов только после подтверждения формы кнопкой «Изменить».
   * @param changes Изменения формы профиля.
   * @returns true, если все изменения интересов применены.
   */
  async #saveInterests(changes: ProfileChanges): Promise<boolean> {
    const { addInterests, deleteInterestUIDs } = changes;
    if (!addInterests.length && !deleteInterestUIDs.length) {
      return true;
    }
    for (const uid of deleteInterestUIDs) {
      const response = await api.deleteProfileInterest(uid);
      if (this.#isDestroyed) {
        return false;
      }
      if (response.status === 401) {
        this.#goToLogin();
        return false;
      }
      if (response.status !== 204) {
        this.#profileEditor.setError(serverErrorMessage(response, "Не удалось удалить интерес."));
        return false;
      }
      this.#interests = this.#interests.filter(item => item.uid !== uid);
      this.#profileEditor.recordInterests(this.#interests);
    }
    for (const name of addInterests) {
      const response = await api.addProfileInterest(name);
      if (this.#isDestroyed) {
        return false;
      }
      if (response.status === 401) {
        this.#goToLogin();
        return false;
      }
      if ((response.status !== 200 && response.status !== 201) || !response.data?.uid) {
        this.#profileEditor.setError(serverErrorMessage(response, "Не удалось добавить интерес."));
        return false;
      }
      this.#interests.push(response.data);
      this.#profileEditor.recordInterests(this.#interests);
    }
    this.#profileEditor.commitInterests(this.#interests);
    this.#renderCard(user.profile as Profile);
    return true;
  }

  /**
   * Отправляет код на новый email и открывает экран кода, с которого вернутся в профиль.
   * @param changes Изменения из формы.
   * @param changes.email Новый email или null.
   * @returns true, если код отправлен или email не менялся.
   */
  async #sendEmailCode({ email }: ProfileChanges): Promise<boolean> {
    if (email === null) {
      return true;
    }
    const response = await api.requestEmailChange(email);
    if (this.#isDestroyed) {
      return false;
    }
    if (response.status === 200) {
      signupDraft.setPendingEmail(email, {
        purpose: "change",
        next: PROFILE_PATH,
        back: PROFILE_PATH,
        skip: "Отменить",
      });
      this.#router.navigate(EMAIL_CODE_PATH);
      return true;
    }
    this.#showProfileError(response, "email");
    return false;
  }

  /**
   * Показывает ошибку сохранения или удаления поста. 401 ведёт на вход.
   * @param response Ответ бэка.
   */
  #showError(response: ApiResult<unknown>): void {
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    if (response.status === 400 && registerFieldError(response)) {
      this.#editor.setFieldError("Сервер не принял этот текст, проверьте его");
      return;
    }
    this.#editor.setError(serverErrorMessage(response));
  }

  /**
   * Создаёт пост или сохраняет правку и сразу показывает результат в списке.
   * @param text Текст поста.
   * @param post Изменяемый пост или null для нового.
   * @param files Выбранные файлы.
   */
  async #save(text: string, post: PostData | null, files: File[]): Promise<void> {
    this.#editor.setBusy(true);
    let attachments: string[];
    try { attachments = await uploadAttachments(files); }
    catch (error) { this.#editor.setBusy(false); this.#editor.setError(error instanceof Error ? error.message : "Не удалось загрузить файлы."); return; }
    const response = post
      ? await api.updatePost(post.uid, text, attachments)
      : await api.createPost(text, attachments);
    if (this.#isDestroyed) {
      return;
    }
    const exceededLimit = response.status === 400 && response.data?.code === "post_text_too_long";
    if (exceededLimit) {
      await postRuntime.refresh();
      if (this.#isDestroyed) {
        return;
      }
    }
    this.#editor.setBusy(false);

    if (exceededLimit) {
      this.#editor.showLimitError();
      return;
    }

    const saved = response.data;
    const isSaved = post ? response.status === 200 : response.status === 201;
    if (!isSaved || !saved?.uid) {
      this.#showError(response);
      return;
    }
    if (post) {
      updateOfflinePost(user.profile?.uid, post.uid, saved);
      this.#list.replace(saved);
    } else {
      this.#list.prepend(saved);
    }
    this.#editor.close();
  }

  /**
   * Спрашивает подтверждение и удаляет пост.
   * @param post Пост.
   */
  async #delete(post: PostData): Promise<void> {
    const isConfirmed = await confirmDialog({
      message: "Вы действительно хотите удалить пост?",
      confirm: "Да",
      cancel: "Нет",
    });
    if (!isConfirmed || this.#isDestroyed) {
      return;
    }
    this.#editor.setBusy(true);
    const response = await api.deletePost(post.uid);
    if (this.#isDestroyed) {
      return;
    }
    this.#editor.setBusy(false);
    if (response.status !== 204) {
      this.#showError(response);
      return;
    }
    updateOfflinePost(user.profile?.uid, post.uid);
    this.#list.remove(post.uid);
    this.#editor.close();
  }
}
