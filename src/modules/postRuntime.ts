import { api } from "./api";
import { user } from "./user";
import { MAX_LENGTH } from "./validation";

const MAX_CONFIGURED_LENGTH = 2048;
const REFRESH_INTERVAL = 15_000;
const REQUEST_TIMEOUT = 8_000;
const DEFAULT_RUNTIME = {
  maxTextLength: MAX_LENGTH.post,
  likesEnabled: true,
  settingsEnabled: false,
  snowEnabled: false,
  screen: false,
};
let personalSnow = true;
let runtime = DEFAULT_RUNTIME;
let profileUid: string | undefined;
let pendingRequest: AbortController | undefined;
const listeners = new Set<() => void>();

/**
 * Обновляет снимок настроек публикаций и уведомляет подписчиков при изменении.
 * @param next Новый снимок настроек.
 */
function setRuntime(next: typeof DEFAULT_RUNTIME): void {
  if (
    runtime.maxTextLength === next.maxTextLength &&
    runtime.likesEnabled === next.likesEnabled &&
    runtime.settingsEnabled === next.settingsEnabled &&
    runtime.screen === next.screen &&
    runtime.snowEnabled === next.snowEnabled
  ) {
    return;
  }
  runtime = next;
  listeners.forEach((listener) => listener());
}

/** Настройки публикаций для текущего пользователя. */
export const postRuntime = {
  /** @returns Действующий лимит длины текста. */
  get maxTextLength(): number {
    return runtime.maxTextLength;
  },

  /** @returns Доступно ли текущему пользователю изменение лайков. */
  get likesEnabled(): boolean {
    return runtime.likesEnabled;
  },

  /** @returns Доступен ли тестовый раздел настроек текущему пользователю. */
  get settingsEnabled(): boolean {
    return runtime.settingsEnabled;
  },

  /** @returns Включён ли снег для текущего пользователя. */
  get snowEnabled(): boolean {
    return runtime.snowEnabled && personalSnow;
  },

  get screen(): boolean {
    return runtime.screen;
  },

  get snowAvailable(): boolean {
    return runtime.snowEnabled;
  },

  setPersonalSnow(enabled: boolean): void {
    if (enabled !== personalSnow) {
      personalSnow = enabled;
      listeners.forEach((listener) => listener());
    }
  },

  /** Запоминает отказ сервера для текущей сессии до следующего снимка. */
  markLikesUnavailable(): void {
    setRuntime({ ...runtime, likesEnabled: false });
  },

  /** Обновляет настройки по таймеру и сразу после возвращения на вкладку. */
  watch(): void {
    const refresh = (): void => {
      if (user.isAuthorized && !pendingRequest) {
        void postRuntime.refresh();
      }
    };
    window.setInterval(refresh, REFRESH_INTERVAL);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    });
  },

  /**
   * Загружает настройки публикаций для вошедшего пользователя.
   * При временной ошибке использует последнее успешное значение этой сессии.
   * @returns Запрос завершается после попытки обновления.
   */
  refresh(): Promise<void> {
    if (pendingRefresh && profileUid === user.profile?.uid) {return pendingRefresh;}
    const refresh = loadRuntime().finally(() => {
      if (pendingRefresh === refresh) {pendingRefresh = undefined;}
    });
    pendingRefresh = refresh;
    return refresh;
  },

  /**
   * Сообщает подписчику об изменении настроек постов.
   * @param listener Обработчик изменения.
   * @returns Функция отписки.
   */
  onChange(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

let pendingRefresh: Promise<void> | undefined;

async function loadRuntime(): Promise<void> {
  const uid = user.profile?.uid;
  pendingRequest?.abort();
  pendingRequest = undefined;
  if (uid !== profileUid) {
    profileUid = uid;
    setRuntime(DEFAULT_RUNTIME);
  }
  if (!uid) {
    return;
  }

  const request = new AbortController();
  pendingRequest = request;
  const timeout = window.setTimeout(() => request.abort(), REQUEST_TIMEOUT);
  const { status, data } = await api.postsRuntime(request.signal);
  window.clearTimeout(timeout);
  if (pendingRequest !== request) {
    return;
  }
  pendingRequest = undefined;
  if (status !== 200 || request.signal.aborted || uid !== user.profile?.uid) {
    return;
  }
  const limit = data?.max_text_length;
  const validLimit = typeof limit === "number" && Number.isInteger(limit) &&
    limit >= 1 && limit <= MAX_CONFIGURED_LENGTH;
  const likesEnabled = data?.likes_enabled;
  const settingsEnabled = data?.["frontend.settings"];
  const snowEnabled = data?.["frontend.snow_enabled"];
  const screen = data?.["frontend.demo_feed"];
  if (typeof screen === "boolean") {
    try {
      if (screen) {sessionStorage.setItem("presentation", uid);}
      else {sessionStorage.removeItem("presentation");}
    } catch { /* Хранилище может быть отключено. */ }
  }
  setRuntime({
    maxTextLength: validLimit ? limit : runtime.maxTextLength,
    likesEnabled: typeof likesEnabled === "boolean" ? likesEnabled : runtime.likesEnabled,
    settingsEnabled: settingsEnabled === true,
    screen: screen === true,
    snowEnabled: typeof snowEnabled === "boolean" ? snowEnabled : DEFAULT_RUNTIME.snowEnabled,
  });
}
