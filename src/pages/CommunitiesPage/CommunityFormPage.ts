import type { RouteParams, Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { Input } from "../../components/Input/Input";
import { FileField } from "../../components/FileField/FileField";
import { api } from "../../modules/api";
import type { ApiResult, Community } from "../../modules/api";
import { serverErrorMessage } from "../../modules/errors";
import { validateAvatarFile } from "../../modules/validation";
import { communityAvatar, communityPath, returnToLogin } from "./communityView";

const SAVE_ERROR = "Не удалось подтвердить сохранение. Проверьте список сообществ перед повторной попыткой.";

/** Общая форма создания и редактирования сообщества. */
export class CommunityFormPage {
  #parent: HTMLElement;
  #router: Router;
  #uid?: string;
  #name!: Input;
  #bio!: Input;
  #photo!: FileField;
  #previewUrl = "";
  #savedCommunity?: Community;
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
        <div class="community-create__preview">${communityAvatar(community)}</div>
        <form class="community-create__form" novalidate>
          <fieldset class="community-create__fields">
            <div><label for="community-avatar">Фото сообщества</label><div data-field="avatar"></div></div>
            <div><label for="community-bio">Описание</label><div data-field="bio"></div></div>
            <div><label for="community-name">Название</label><div data-field="name"></div></div>
            <label class="community-create__topic">
              Тематика
              <select disabled aria-describedby="community-topic-note"><option>Выберите тематику</option></select>
              <span id="community-topic-note">Выбор тематики пока недоступен.</span>
            </label>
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
    const preview = main.querySelector(".community-create__preview") as HTMLElement;
    this.#photo = new FileField(form.querySelector('[data-field="avatar"]') as HTMLElement, {
      name: "avatar",
      hint: "PNG, JPEG, WebP или GIF до 5 МБ",
      accept: "image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif",
      validate: (file) => {
        if (file && (/^image\/(webp|gif)$/.test(file.type) || (!file.type && /\.(png|jpe?g|webp|gif)$/i.test(file.name)))) {
          return file.size <= 5 * 1024 * 1024 ? "" : "Фото должно быть не больше 5 МБ.";
        }
        return validateAvatarFile(file) ? "Выберите фото до 5 МБ в формате PNG, JPEG, WebP или GIF." : "";
      },
      onChange: (file) => {
        this.#releasePreview();
        if (!file) {
          preview.innerHTML = communityAvatar(community);
          return;
        }
        this.#previewUrl = URL.createObjectURL(file);
        const image = document.createElement("img");
        image.className = "community-create__photo";
        image.alt = "Предпросмотр фотографии";
        image.src = this.#previewUrl;
        preview.replaceChildren(image);
      },
    });
    this.#photo.render();
    form.querySelector('[name="avatar"]')?.setAttribute("id", "community-avatar");
    this.#bio = new Input(form.querySelector('[data-field="bio"]') as HTMLElement, {
      name: "bio",
      type: "textarea",
      placeholder: "Введите описание",
      attributes: { id: "community-bio" },
      validate: (value) => [...value.trim()].length > 256 ? "Описание должно быть не длиннее 256 символов." : "",
    });
    this.#name = new Input(form.querySelector('[data-field="name"]') as HTMLElement, {
      name: "community_name",
      type: "text",
      placeholder: "Введите название",
      autocomplete: "off",
      attributes: { id: "community-name", required: "required" },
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
      const saved = this.#savedCommunity ?? community;
      this.#router.navigate(saved ? communityPath(saved.uid) : "/communities", Boolean(saved));
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#submit(community?.uid, saveLabel);
    });
  }

  /** Игнорирует результат сохранения после ухода со страницы. */
  destroy(): void {
    this.#destroyed = true;
    this.#releasePreview();
  }

  #releasePreview(): void {
    if (this.#previewUrl) {
      URL.revokeObjectURL(this.#previewUrl);
      this.#previewUrl = "";
    }
  }

  async #submit(uid: string | undefined, saveLabel: string): Promise<void> {
    if (this.#fields.disabled) {
      return;
    }
    this.#error.textContent = "";
    const validName = this.#name.validate();
    const validBio = this.#bio.validate();
    const validPhoto = this.#photo.validate();
    if (!validName || !validBio) {
      (validName ? this.#bio : this.#name).focus();
      return;
    }
    if (!validPhoto) {
      return;
    }

    const name = this.#name.value.trim();
    const bio = this.#bio.value.trim();
    const photo = this.#photo.file;
    const saved = this.#savedCommunity;
    uid = saved?.uid ?? uid;
    this.#fields.disabled = true;
    this.#save.textContent = "Сохраняем…";
    const response: ApiResult<Community> = saved?.community_name === name && saved.bio === bio
      ? { status: 200, data: saved }
      : uid ? await api.updateCommunity(uid, name, bio) : await api.createCommunity(name, bio);
    if (this.#destroyed) {
      return;
    }
    if (response.status === (uid ? 200 : 201) && response.data?.uid) {
      this.#savedCommunity = response.data;
      if (photo) {
        const upload = await api.uploadCommunityAvatar(response.data.uid, photo);
        if (this.#destroyed) {
          return;
        }
        if (upload.status === 401) {
          returnToLogin(this.#router);
          return;
        }
        if (upload.status !== 201) {
          this.#fields.disabled = false;
          this.#save.textContent = "Сохранить";
          this.#error.textContent = "Название и описание сохранены. Фото загрузить не удалось.";
          this.#photo.setError(serverErrorMessage(upload, "Выберите другое фото или повторите загрузку."));
          return;
        }
      }
      this.#router.navigate(communityPath(response.data.uid), Boolean(uid));
      return;
    }
    this.#fields.disabled = false;
    this.#save.textContent = saved ? "Сохранить" : saveLabel;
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
