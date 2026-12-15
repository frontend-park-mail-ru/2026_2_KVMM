import type { Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { api } from "../../modules/api";
import { user } from "../../modules/user";
import { postRuntime } from "../../modules/postRuntime";
import { NETWORK_ERROR } from "../../modules/errors";

const PRIVACY_FIELDS = [
  "Кто видит посты на моей странице",
  "Кто видит моё описание профиля",
  "Кто видит мою почту",
  "Кто видит номер моего телефона",
  "Кто видит мои интересы",
  "Кто видит мой город",
  "Кто видит моё образование",
  "Кто видит дату моего рождения",
  "Кто может мне писать",
];

/** Настройки Nexly и доступность серверных действий. */
export class SettingsPage {
  #parent: HTMLElement;
  #router: Router;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер Nexly.
   */
  constructor(parent: HTMLElement, router: Router) {
    this.#parent = parent;
    this.#router = router;
  }

  /** Рисует разделы настроек. */
  render(): void {
    const layout = new AppLayout(this.#parent, this.#router, "settings");
    const main = layout.render();
    main.innerHTML = `
      <div class="settings">
        <h1>${postRuntime.settingsEnabled ? "Настройки" : "Аккаунт"}</h1>
        ${postRuntime.settingsEnabled ? `
        <section class="settings__card">
          <h2>Конфиденциальность</h2>
          <p class="settings__note">Изменение видимости данных пока недоступно.</p>
          <fieldset class="settings__fields" disabled>
            <legend class="settings__legend">Видимость данных</legend>
            ${PRIVACY_FIELDS.map((label) => `
              <label class="settings__privacy-row">
                <span>${label}</span>
                <select><option>Недоступно</option></select>
              </label>
            `).join("")}
          </fieldset>
        </section>
        <section class="settings__card">
          <h2>Изменить пароль</h2>
          <p class="settings__note">Смена пароля пока недоступна.</p>
          <fieldset class="settings__fields" disabled>
            <legend class="settings__legend">Пароль</legend>
            <label>Текущий пароль<input type="password" autocomplete="current-password"></label>
            <label>Новый пароль<input type="password" autocomplete="new-password"></label>
            <label>Повторите новый пароль<input type="password" autocomplete="new-password"></label>
            <button class="button button_primary" type="button">Сохранить</button>
          </fieldset>
        </section>
        ` : ""}
        <section class="settings__card">
          <h2>Устройства</h2>
          ${postRuntime.settingsEnabled ? '<p class="settings__note">Список устройств и выход на всех устройствах пока недоступны.</p>' : ""}
          <div class="settings__actions">
            <button class="button button_outline" type="button" data-action="logout-current">Выйти на этом устройстве</button>
            ${postRuntime.settingsEnabled ? '<button class="button button_danger" type="button" disabled>Выйти на всех устройствах</button>' : ""}
          </div>
          <p class="settings__error" role="alert"></p>
        </section>
      </div>
    `;
    const button = main.querySelector<HTMLButtonElement>('[data-action="logout-current"]')!;
    const error = main.querySelector<HTMLElement>(".settings__error")!;
    button.addEventListener("click", async () => {
      error.textContent = "";
      button.disabled = true;
      const { status } = await api.logout();
      if (status === 204 || status === 401) {
        user.clear();
        this.#router.navigate("/login");
        return;
      }

      button.disabled = false;
      error.textContent = NETWORK_ERROR;
    });
  }
}
