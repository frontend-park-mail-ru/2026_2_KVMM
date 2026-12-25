import { mountWeekly } from "../../components/Weekly";
import { api } from "../../modules/api";
import type { Router } from "@nexly/router";
import { user } from "../../modules/user";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { mountSnowbank } from "../../modules/snow";
import { postRuntime } from "../../modules/postRuntime";
import { social } from "../../modules/social";
import { clearOfflineFeed, offlineFeedTemplate, saveOfflineFeed } from "../../modules/offlineFeed";

const MESSAGES = {
  loading: "Загружаем ленту",
  empty: "Здесь пока нет постов",
  end: "Нет более старых постов",
  error: "Произошла ошибка, обновите страницу",
};

/**
 * Страница ленты: меню разделов, посты всех пользователей и подгрузка при прокрутке.
 */
export class FeedPage {
  #parent: HTMLElement;
  #stopWeekly?: () => void;
  #router: Router;
  #list: PostList | null = null;
  #stopSnow?: () => void;
  #stopSnowWatch?: () => void;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода на /login.
   */
  constructor(parent: HTMLElement, router: Router) {
    this.#parent = parent;
    this.#router = router;
  }

  /**
   * Рисует страницу и загружает первую порцию постов.
   * @param restoreScrollY Позиция прокрутки при возврате через историю браузера.
   */
  render(restoreScrollY?: number): void {
    const main = new AppLayout(this.#parent, this.#router, "feed").render();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const { deviceMemory, connection } = navigator as Navigator & {
      deviceMemory?: number;
      connection?: EventTarget & { readonly saveData?: boolean };
    };
    const enoughResources = (navigator.hardwareConcurrency || 2) >= 4 && (deviceMemory ?? 4) >= 4;
    const syncSnowbank = (): void => {
      if (postRuntime.snowEnabled && social.settings?.general.animations_enabled !== false &&
          enoughResources && !reducedMotion.matches && !connection?.saveData) {
        this.#stopSnow ??= mountSnowbank(main);
      } else {
        this.#stopSnow?.();
        this.#stopSnow = undefined;
      }
    };
    let screen = postRuntime.screen;
    try {
      screen ||= sessionStorage.getItem("presentation") === user.profile?.uid;
    } catch { /* Хранилище может быть отключено. */ }
    if (screen) {clearOfflineFeed();}
    const stopScreenWatch = postRuntime.onChange(() => {
      if (postRuntime.screen && !screen) {
        clearOfflineFeed();
        window.location.reload();
      }
    });
    this.#list = new PostList(main, {
      load: async (cursor, limit) => {
        const response = await api.feed(cursor, limit, screen);
        if (response.data?.session !== undefined) {
          if (!screen && cursor) {window.location.reload();}
          screen = true;
          try {
            if (user.profile) {sessionStorage.setItem("presentation", user.profile.uid);}
          } catch { /* Фильтр остаётся на сервере. */ }
          clearOfflineFeed();
        }
        return response;
      },
      offlineTemplate: () => !screen && user.profile ? offlineFeedTemplate(user.profile.uid) : "",
      onPageLoaded: (posts, cursor) => {
        const owner = user.profile?.uid;
        if (!screen && owner) {saveOfflineFeed(owner, posts, Boolean(cursor));}
      },
      messages: MESSAGES,
      restoreScrollY,
      fill: true,
      watchNew: true,
      showNewReposts: true,
      onUnauthorized: () => {
        user.clear();
        this.#router.navigate("/login");
      },
    });
    this.#list.render();
    this.#stopWeekly = mountWeekly(this.#parent.querySelector(".app-layout__discovery")!, "feed");
    const stopSettingsWatch = social.subscribe(syncSnowbank);
    reducedMotion.addEventListener("change", syncSnowbank);
    connection?.addEventListener("change", syncSnowbank);
    this.#stopSnowWatch = () => {
      stopScreenWatch();
      stopSettingsWatch();
      reducedMotion.removeEventListener("change", syncSnowbank);
      connection?.removeEventListener("change", syncSnowbank);
    };
  }

  /**
   * Снимает подгрузку при прокрутке и игнорирует ответы, пришедшие после ухода со страницы.
   */
  destroy(): void {
    this.#stopWeekly?.();
    this.#list?.destroy();
    this.#stopSnowWatch?.();
    this.#stopSnow?.();
  }
}
