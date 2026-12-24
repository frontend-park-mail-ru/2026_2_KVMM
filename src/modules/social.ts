import { weeklyApi } from "./weekly";
import type { Weekly, Match, WeeklyAction } from "./weekly";
import { request } from "./api";
import { postRuntime } from "./postRuntime";
import { chatSocket } from "./chatSocket";
import { user } from "./user";
import { initTheme } from "./theme";

export type Fields = Record<string, string | boolean>;
export interface Settings {
  general: Fields;
  privacy: Fields;
  matching: Fields;
  notifications: Fields;
  catalog?: string[];
  blocks: {uid: string; avatar_url?: string; nickname: string}[];
}
const listeners = new Set<() => void>();
let settings: Settings | undefined;
let weekly: Weekly | undefined;
let version = 0;
let revision = 0;
const scheme = matchMedia("(prefers-color-scheme: dark)");
const emit = (): void => listeners.forEach((f) => f());

function setWeekly(data: Weekly): void {
  const previous = weekly?.match?.chat;
  weekly = data;
  if (data.match?.chat && data.match.chat !== previous) {
    chatSocket.refresh([data.match.chat]);
    document.dispatchEvent(new Event("weekly-room"));
  }
  emit();
}

function apply(): void {
  const root = document.documentElement;
  const theme = settings?.general.theme;
  if (theme) {
    root.dataset.theme = theme === "system" ? (scheme.matches ? "dark" : "light") : String(theme);
  } else {
    initTheme();
  }
  document.querySelector(".header__theme")?.setAttribute("aria-pressed", String(root.dataset.theme === "dark"));
  root.classList.toggle("no-motion", settings?.general.animations_enabled === false);
  postRuntime.setPersonalSnow(settings?.general.seasonal_effects !== false);
  emit();
}

async function load(): Promise<void> {
  const id = user.profile?.uid;
  if (!id || !postRuntime.settingsEnabled) {return;}
  const token = ++revision;
  const {status, data} = await request<Settings>("GET", "/profile/settings", {cache: "no-store"});
  if (token === revision && id === user.profile?.uid && status === 200 && data) {
    settings = data;
    apply();
  }
}

export const social = {
  get settings() {return settings;},
  get match() {return weekly?.match;},
  get history() {return weekly?.history ?? [];},
  get enabled() {return postRuntime.settingsEnabled;},
  get ready() {return weekly !== undefined;},
  load,
  reset(): void {
    version++;
    revision++;
    weekly = undefined;
    settings = undefined;
    apply();
    void load();
    void social.refresh();
  },
  watch(): void {
    const notice = document.createElement("a");
    notice.className = "weekly-notice";
    notice.href = "/friends";
    notice.dataset.link = "";
    notice.setAttribute("role", "status");
    notice.hidden = true;
    document.body.append(notice);
    let timer = 0;
    let last = "";
    const announce = (key: string, text: string, href: string): void => {
      if (key === last) {return;}
      last = key;
      notice.href = href;
      notice.textContent = text;
      notice.hidden = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {notice.hidden = true;}, 6000);
    };
    notice.onclick = () => {notice.hidden = true;};
    social.subscribe(() => {
      const m = weekly?.match;
      const prefs = settings?.notifications;
      if (!prefs || !m) {notice.hidden = true;return;}
      const key = m.id + m.status + m.day;
      if (m.status === "pending" && !m.accepted && prefs.matching) {
        announce(key, "Знакомство недели · Новое предложение", "/friends");
      } else if (m.status === "final" && prefs.final && m.game?.stage === "start") {
        announce(key,"Открыт финал «Угадай меня»","/chats/"+m.chat);
      } else if (m.status === "active" && location.pathname!=="/chats/"+m.chat && prefs.reminders && m.daily?.stage==="self") {
        announce(key,"Вопрос дня","/chats/"+m.chat);
      }
    });
    chatSocket.onEvent((e) => {
      if (e.type !== "message") {return;}
      if (e.chat_uid === weekly?.match?.chat) {void social.refresh();}
      const href = "/chats/" + e.chat_uid;
      if (settings?.notifications.messages && e.message.author_uid !== user.profile?.uid && location.pathname !== href) {
        announce(e.message.uid, "Новое сообщение", href);
      }
    });
    let active = postRuntime.settingsEnabled;
    postRuntime.onChange(() => {
      if (active !== postRuntime.settingsEnabled) {
        active = postRuntime.settingsEnabled;
        if (active) {void load();} else {revision++; settings = undefined; apply();}
      }
      emit();
      void social.refresh();
    });
    scheme.addEventListener("change", () => {
      if (settings?.general.theme === "system") {apply();}
    });
    document.addEventListener("theme-changed", (event) => {
      if (user.isAuthorized && postRuntime.settingsEnabled) {
        void social.save("general", {theme: (event as CustomEvent).detail});
      }
    });
    window.setInterval(() => {
      if (!document.hidden && user.isAuthorized && (social.enabled || weekly?.match)) {
        void social.refresh();
      }
    }, 15000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && user.isAuthorized) {
        void load();
        void social.refresh();
      }
    });
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    listener();
    return () => listeners.delete(listener);
  },
  async refresh(): Promise<void> {
    if (!user.isAuthorized) {return;}
    const token = ++version;
    const {status, data} = await weeklyApi.read();
    if (token !== version || status !== 200 || !data) {return;}
    if (JSON.stringify(weekly) !== JSON.stringify(data)) {
      setWeekly(data);
    }
  },
  async save(group: string, body: Fields): Promise<string> {
    const token = ++revision;
    const {status, data} = await request<Settings>("PATCH", "/profile/settings/" + group, {body});
    if (status !== 200 || !data) {return data?.message || "Не удалось сохранить настройки";}
    if (token === revision) {
      settings = data;
      apply();
      void social.refresh();
    }
    return "";
  },
  async act(action: WeeklyAction): Promise<string> {
    const id = user.profile?.uid;
    const {status, data} = await weeklyApi.act(action);
    if (id !== user.profile?.uid) {return "";}
    if (status !== 200 || !data) {
      void social.refresh();
      return data?.message || "Не удалось выполнить действие";
    }
    version++;
    setWeekly(data);
    if (action.action === "unblock" || action.action === "decline") {void load();}
    return "";
  },
  async past(id: string): Promise<Match | undefined> {
    const {status, data} = await weeklyApi.read(id);
    return status === 200 ? data?.match : undefined;
  },
};
