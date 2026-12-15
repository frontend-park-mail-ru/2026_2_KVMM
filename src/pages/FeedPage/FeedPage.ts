import { mountWeekly } from "../../components/Weekly";
import { api } from "../../modules/api";
import type { Router } from "@nexly/router";
import { user } from "../../modules/user";
import { AppLayout } from "../../components/AppLayout/AppLayout";
import { PostList } from "../../components/PostList/PostList";
import { mountSnowbank } from "../../modules/snow";
import { postRuntime } from "../../modules/postRuntime";
import { saveOfflineFeed } from "../../modules/offlineFeed";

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
  #stopRuntimeWatch?: () => void;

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
   */
  render(): void {
    const main = new AppLayout(this.#parent, this.#router, "feed").render();
    const syncSnowbank = (): void => {
      if (postRuntime.snowEnabled) {
        this.#stopSnow ??= mountSnowbank(main);
      } else {
        this.#stopSnow?.();
        this.#stopSnow = undefined;
      }
    };
    this.#list = new PostList(main, {
      load: (cursor, limit) => api.feed(cursor, limit),
      onPageLoaded: (posts, cursor) => {
        const owner = user.profile?.uid;
        if (owner) {saveOfflineFeed(owner, posts, Boolean(cursor));}
      },
      messages: MESSAGES,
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
    syncSnowbank();
    this.#stopRuntimeWatch = postRuntime.onChange(syncSnowbank);
  }

  /**
   * Снимает подгрузку при прокрутке и игнорирует ответы, пришедшие после ухода со страницы.
   */
  destroy(): void {
    this.#stopWeekly?.();
    this.#list?.destroy();
    this.#stopRuntimeWatch?.();
    this.#stopSnow?.();
  }
}
