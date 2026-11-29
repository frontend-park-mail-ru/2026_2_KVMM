import type { RouteParams, Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { Input } from "../../components/Input/Input";
import { api } from "../../modules/api";
import type { Community } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { communityAvatar, communityPath, returnToLogin } from "./communityView";

const SAVE_ERROR = "Не удалось подтвердить сохранение. Проверьте список сообществ перед повторной попыткой.";

/** Общая форма создания и редактирования сообщества. */
export class CommunityFormPage {
  #parent: HTMLElement;
  #router: Router;
  #uid?: string;
  #name!: Input;
  #bio!: Input;
  #fields!: HTMLFieldSetElement;
  #save!: HTMLButtonElement;
  #error!: HTMLElement;
  #destroyed = false;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер Nexly.
   * @param params UUID для редактирования.
   */
  constructor(parent: HTMLElement, router: Router, params: RouteParams) {
    this.#parent = parent;
    this.#router = router;
    this.#uid = params.uid;
  }

  /** Рисует форму и подключает проверку полей. */
  render(): void {
    const main = new AppLayout(this.#parent, this.#router, "communities").render();
    if (this.#uid) {
      void this.#load(main, this.#uid);
    } else {
      this.#renderForm(main);
    }
  }

  async #load(main: HTMLElement, uid: string): Promise<void> {
    main.innerHTML = '<p class="communities__status" role="status">Загружаем сообщество…</p>';
    const { status, data } = await api.community(uid);
    if (this.#destroyed) {
      return;
    }
    if (status === 401) {
      returnToLogin(this.#router);
      return;
    }
    if (status === 200 && data?.can_edit === true) {
      this.#renderForm(main, data);
      return;
    }
    const message = status === 200 || status === 403
      ? "У вас нет прав на редактирование."
      : status === 404 || status === 400
        ? "Сообщество не найдено."
        : "Не удалось загрузить сообщество.";
    main.innerHTML = `
      <p class="communities__status" role="status">${message}</p>
      <a class="button button_outline communities__create" href="${communityPath(uid)}" data-link>Вернуться</a>
    `;
  }

  #renderForm(main: HTMLElement, community?: Community): void {
    const title = community ? "Редактирование сообщества" : "Создание сообщества";
    const saveLabel = community ? "Сохранить" : "Создать";
    main.innerHTML = `
      <section class="community-create">
        <h1 class="communities__title">${title}</h1>
        ${communityAvatar(community)}
        <form class="community-create__form" novalidate>
          <fieldset class="community-create__fields">
            <div data-field="bio"></div>
            <div data-field="name"></div>
            <div class="community-create__actions">
              <button class="button button_neutral" type="button">Отменить</button>
              <button class="button button_primary" type="submit">${saveLabel}</button>
            </div>
          </fieldset>
          <p class="community-create__error" role="alert"></p>
        </form>
      </section>
    `;
    const form = main.querySelector("form") as HTMLFormElement;
    this.#fields = form.querySelector("fieldset") as HTMLFieldSetElement;
    this.#save = form.querySelector('[type="submit"]') as HTMLButtonElement;
    this.#error = form.querySelector(".community-create__error") as HTMLElement;
    this.#bio = new Input(form.querySelector('[data-field="bio"]') as HTMLElement, {
      name: "bio",
      type: "textarea",
      placeholder: "Введите описание",
      attributes: { "aria-label": "Описание сообщества" },
      validate: (value) => [...value.trim()].length > 256 ? "Описание должно быть не длиннее 256 символов." : "",
    });
    this.#name = new Input(form.querySelector('[data-field="name"]') as HTMLElement, {
      name: "community_name",
      type: "text",
      placeholder: "Введите название",
      autocomplete: "off",
      attributes: { "aria-label": "Название сообщества", required: "required" },
      validate: (value) => {
        const length = [...value.trim()].length;
        if (length === 0) {
          return "Введите название сообщества.";
        }
        return length < 2 || length > 128 ? "В названии должно быть от 2 до 128 символов." : "";
      },
    });
    this.#bio.render();
    this.#name.render();
    this.#bio.value = community?.bio ?? "";
    this.#name.value = community?.community_name ?? "";
    form.querySelector('[type="button"]')?.addEventListener("click", () => {
      this.#router.navigate(community ? communityPath(community.uid) : "/communities", Boolean(community));
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#submit(community?.uid, saveLabel);
    });
  }

  /** Игнорирует результат сохранения после ухода со страницы. */
  destroy(): void {
    this.#destroyed = true;
  }

  async #submit(uid: string | undefined, saveLabel: string): Promise<void> {
    if (this.#fields.disabled) {
      return;
    }
    this.#error.textContent = "";
    const validName = this.#name.validate();
    const validBio = this.#bio.validate();
    if (!validName || !validBio) {
      (validName ? this.#bio : this.#name).focus();
      return;
    }

    const name = this.#name.value.trim();
    const bio = this.#bio.value.trim();
    this.#fields.disabled = true;
    this.#save.textContent = "Сохраняем…";
    const response = uid ? await api.updateCommunity(uid, name, bio) : await api.createCommunity(name, bio);
    if (this.#destroyed) {
      return;
    }
    this.#fields.disabled = false;
    this.#save.textContent = saveLabel;
    if (response.status === (uid ? 200 : 201) && response.data?.uid) {
      this.#router.navigate(communityPath(response.data.uid), Boolean(uid));
      return;
    }
    if (response.status === 401) {
      returnToLogin(this.#router);
      return;
    }
    if (response.status === 409) {
      this.#name.setError("Сообщество с таким названием уже существует.");
      this.#name.focus();
      return;
    }
    if (response.status === 403 && response.data?.code === "forbidden") {
      this.#error.textContent = "У вас нет прав на редактирование.";
      return;
    }
    this.#error.textContent = response.status === 0 || response.status >= 500
      ? (uid ? "Не удалось подтвердить сохранение. Проверьте страницу сообщества." : SAVE_ERROR)
      : serverErrorMessage(response, "Не удалось сохранить сообщество. Проверьте поля формы.");
  }
}
