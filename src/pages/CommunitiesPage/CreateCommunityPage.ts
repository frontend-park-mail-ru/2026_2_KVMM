import type { Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { Input } from "../../components/Input/Input";
import { api } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { communityAvatar, communityPath, returnToLogin } from "./communityView";

const SAVE_ERROR = "Не удалось подтвердить сохранение. Проверьте список сообществ перед повторной попыткой.";

/** Форма создания сообщества. */
export class CreateCommunityPage {
  #parent: HTMLElement;
  #router: Router;
  #name!: Input;
  #bio!: Input;
  #fields!: HTMLFieldSetElement;
  #save!: HTMLButtonElement;
  #error!: HTMLElement;
  #destroyed = false;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер Nexly.
   */
  constructor(parent: HTMLElement, router: Router) {
    this.#parent = parent;
    this.#router = router;
  }

  /** Рисует форму и подключает проверку полей. */
  render(): void {
    const main = new AppLayout(this.#parent, this.#router, "communities").render();
    main.innerHTML = `
      <section class="community-create">
        <h1 class="communities__title">Создание сообщества</h1>
        ${communityAvatar()}
        <form class="community-create__form" novalidate>
          <fieldset class="community-create__fields">
            <div data-field="bio"></div>
            <div data-field="name"></div>
            <div class="community-create__actions">
              <button class="button button_neutral" type="button">Отменить</button>
              <button class="button button_primary" type="submit">Создать</button>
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
    form.querySelector('[type="button"]')?.addEventListener("click", () => {
      this.#router.navigate("/communities");
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#submit();
    });
  }

  /** Игнорирует результат сохранения после ухода со страницы. */
  destroy(): void {
    this.#destroyed = true;
  }

  async #submit(): Promise<void> {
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
    this.#save.textContent = "Создаём…";
    const response = await api.createCommunity(name, bio);
    if (this.#destroyed) {
      return;
    }
    this.#fields.disabled = false;
    this.#save.textContent = "Создать";
    if (response.status === 201 && response.data?.uid) {
      this.#router.navigate(communityPath(response.data.uid));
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
    this.#error.textContent = response.status === 0 || response.status >= 500
      ? SAVE_ERROR
      : serverErrorMessage(response, "Не удалось создать сообщество. Проверьте поля формы.");
  }
}
