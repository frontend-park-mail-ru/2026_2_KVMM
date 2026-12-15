import type { Router } from "@nexly/router";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { api } from "../../modules/api";
import { user } from "../../modules/user";
import { postRuntime } from "../../modules/postRuntime";
import { NETWORK_ERROR } from "../../modules/errors";

import { preferences } from "./Preferences";

/** Настройки Nexly и доступность серверных действий. */
export class SettingsPage {
  #parent: HTMLElement;
  #router: Router;
  #stop?: () => void;

  /** Снимает подписку на настройки. */
  destroy(): void {this.#stop?.();}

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
        <div class="settings" data-preferences></div>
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
    const stop = preferences(main.querySelector("[data-preferences]")!);
    const sync = (): void => {
      const path = postRuntime.settingsEnabled ? "/settings" : "/account";
      if (main.isConnected && location.pathname !== path) {this.#router.navigate(path);}
    };
    const off = postRuntime.onChange(sync);
    this.#stop = () => {stop();off();};
    if (!postRuntime.settingsEnabled && location.pathname === "/settings") {
      void postRuntime.refresh().then(sync);
    } else {queueMicrotask(sync); }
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
