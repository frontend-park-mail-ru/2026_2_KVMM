/**
 * Страница приложения: рисует себя в контейнер и при уходе освобождает подписки.
 */
export interface Page {
  render(restoreScrollY?: number): void;
  destroy?(): void;
}

/**
 * Параметры пути: для маршрута /profile/:id и пути /profile/7 — { id: "7" }.
 */
export type RouteParams = Record<string, string>;

/**
 * Класс страницы: создаётся роутером для каждого перехода.
 */
export type PageClass = new (
  root: HTMLElement,
  router: Router,
  params: RouteParams,
) => Page;

/**
 * Маршрут: класс страницы, нужна ли авторизация и необязательный редирект, который по пути и параметрам возвращает другой путь или null.
 */
export interface Route {
  page: PageClass;
  auth: boolean;
  redirect?: (path: string, params: RouteParams) => string | null;
}

interface Match {
  route: Route;
  params: RouteParams;
}

const PARAM = /^:(\w+)$/;
const ID_PATTERN = /^[1-9]\d{0,15}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/**
 * Возвращает полный внутренний адрес текущей страницы.
 * @returns Путь, query-параметры и hash текущей страницы.
 */
function currentURL(): string {
  const { pathname, search, hash } = window.location;
  return pathname + search + hash;
}

/**
 * Сопоставляет путь с шаблоном маршрута. Параметр :name принимает UUID или положительный числовой ID.
 * @param pattern Шаблон, например /profile/:id.
 * @param path Путь без query и hash.
 * @returns Параметры или null, если путь не подходит.
 */
export function matchPath(pattern: string, path: string): RouteParams | null {
  const expected = pattern.split("/");
  const actual = path.split("/");
  if (expected.length !== actual.length) {
    return null;
  }
  const params: RouteParams = {};
  for (let index = 0; index < expected.length; index++) {
    const name = PARAM.exec(expected[index])?.[1];
    if (!name) {
      if (expected[index] !== actual[index]) {
        return null;
      }
    } else if (ID_PATTERN.test(actual[index]) || UUID_PATTERN.test(actual[index])) {
      params[name] = actual[index];
    } else {
      return null;
    }
  }
  return params;
}

/**
 * Настройки роутера: как узнать, вошёл ли пользователь, и куда отправлять, если страница недоступна.
 */
export interface RouterOptions {
  isAuthorized: () => boolean;
  guestHome: string;
  userHome: string;
}

/**
 * Роутер SPA на History API.
 */
export class Router {
  #root: HTMLElement;
  #routes: Record<string, Route>;
  #options: RouterOptions;
  #page: Page | null = null;
  #entryId = Date.now();
  #nextEntryId = this.#entryId;
  #scrollPositions = new Map<number, number>();

  /**
   * @param root Элемент, в который рендерятся страницы.
   * @param routes Маршруты: путь → класс страницы, нужна ли авторизация и редирект.
   * @param options Проверка входа и домашние страницы гостя и пользователя.
   */
  constructor(
    root: HTMLElement,
    routes: Record<string, Route>,
    options: RouterOptions,
  ) {
    this.#root = root;
    this.#routes = routes;
    this.#options = options;
  }

  /**
   * Подписывается на кнопки браузера и клики по ссылкам с data-link, показывает текущую страницу.
   */
  start(): void {
    window.history.scrollRestoration = "manual";
    window.addEventListener("popstate", (event) => {
      this.#scrollPositions.set(this.#entryId, window.scrollY);
      this.#entryId = event.state?.entryId ?? ++this.#nextEntryId;
      const path = currentURL();
      const target = this.#resolve(path);
      const scrollY = target === path ? this.#scrollPositions.get(this.#entryId) : undefined;
      window.history.replaceState({ entryId: this.#entryId }, "", target);
      this.#render(target, scrollY);
      window.scrollTo({ top: scrollY ?? 0, left: 0, behavior: "instant" });
    });

    document.addEventListener("click", (event) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-link]") : null;
      if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
          event.shiftKey || event.altKey || link.target && link.target !== "_self" ||
          link.hasAttribute("download") || link.origin !== location.origin) {
        return;
      }

      event.preventDefault();
      this.navigate(link.pathname + link.search + link.hash);
    });

    this.navigate(currentURL(), true);
  }

  /**
   * Переходит на путь. Если страница недоступна, гостя уводит на guestHome, вошедшего — на userHome.
   * @param path Запрошенный путь.
   * @param replace Заменить текущую запись истории вместо новой.
   */
  navigate(path: string, replace: boolean = false): void {
    const target = this.#resolve(path);
    const changed = target !== currentURL();

    if (replace || target !== path) {
      if (changed) {
        this.#scrollPositions.delete(this.#entryId);
      }
      window.history.replaceState({ entryId: this.#entryId }, "", target);
    } else if (changed) {
      this.#scrollPositions.set(this.#entryId, window.scrollY);
      this.#entryId = ++this.#nextEntryId;
      window.history.pushState({ entryId: this.#entryId }, "", target);
    }

    this.#render(target);
    if (changed) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }

  /**
   * Ищет маршрут: сначала точный путь, затем шаблоны с параметрами — так /profile/code не примется за /profile/:id.
   * @param path Путь.
   * @returns Маршрут и параметры или null.
   */
  #match(path: string): Match | null {
    const exact = this.#routes[path];
    if (exact) {
      return { route: exact, params: {} };
    }
    for (const [pattern, route] of Object.entries(this.#routes)) {
      const params = pattern.includes(":") ? matchPath(pattern, path) : null;
      if (params) {
        return { route, params };
      }
    }
    return null;
  }

  /**
   * Куда на самом деле перейти: на сам путь, на путь из redirect маршрута или на домашнюю страницу, если путь неизвестен или недоступен гостю либо вошедшему.
   * @param path Запрошенный путь.
   * @returns Итоговый путь.
   */
  #resolve(path: string): string {
    const pathname = path.split(/[?#]/, 1)[0];
    const match = this.#match(pathname);
    const isAuthorized = this.#options.isAuthorized();
    if (match && match.route.auth === isAuthorized) {
      return match.route.redirect?.(pathname, match.params) ?? path;
    }

    return isAuthorized ? this.#options.userHome : this.#options.guestHome;
  }

  /**
   * Закрывает текущую страницу и рисует страницу маршрута с параметрами пути.
   * @param path Итоговый путь.
   * @param restoreScrollY Позиция прокрутки из истории браузера.
   */
  #render(path: string, restoreScrollY?: number): void {
    const { route, params } = this.#match(path.split(/[?#]/, 1)[0]) as Match;
    this.#page?.destroy?.();
    this.#root.innerHTML = "";
    this.#page = new route.page(this.#root, this, params);
    this.#page.render(restoreScrollY);
  }
}
