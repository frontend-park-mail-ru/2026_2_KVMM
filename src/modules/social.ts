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
export interface Game {
  stage: "start" | "self" | "guess" | "wait_self" | "wait_results" | "results";
  round: number;
  questions: {prompt: string; choices: string[]; reveal?: number[]}[];
  hits: number;
  total: number;
}
export interface Summary {
  id: string;
  status: string;
  created_at: string;
  nickname: string;
}
export interface Match {
  id: string;
  status: string;
  chat: string;
  accepted: boolean;
  voted: boolean;
  friends: boolean;
  blocked: boolean;
  expires: string;
  final_until: string;
  day: number;
  duration: number;
  streak: number;
  best: number;
  xp: number;
  tasks: number;
  days: number[];
  peer: {uid: string; nickname: string; avatar_url: string; common: string[]};
  daily?: {stage: string; question: {prompt:string;format:string;choices:string[]}; mine?:string;peer?:string;xp?:number};
  game?: Game;
}
interface Weekly {
  match?: Match;
  history: Summary[];
}
const listeners = new Set<() => void>();
let settings: Settings | undefined;
let weekly: Weekly | undefined;
let version = 0;
let revision = 0;
const scheme = matchMedia("(prefers-color-scheme: dark)");
const emit = (): void => listeners.forEach((f) => f());

function setWeekly(data: Weekly): void {
  if (data.match?.chat && data.match.chat !== weekly?.match?.chat) {
    chatSocket.refresh([data.match.chat]);
    document.dispatchEvent(new Event("weekly-room"));
  }
  weekly = data;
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
    const {status, data} = await request<Weekly>("GET", "/profile/weekly", {cache: "no-store"});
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
  async act(action: string, extra: object = {}): Promise<string> {
    const id = user.profile?.uid;
    const {status, data} = await request<Weekly>("POST", "/profile/weekly", {
      body: {id: weekly?.match?.id, action, ...extra},
    });
    if (id !== user.profile?.uid) {return "";}
    if (status !== 200 || !data) {
      void social.refresh();
      return data?.message || "Не удалось выполнить действие";
    }
    version++;
    setWeekly(data);
    if (["request", "unblock", "block", "decline"].includes(action)) {void load();}
    return "";
  },
  async past(id: string): Promise<Match | undefined> {
    const {status, data} = await request<Weekly>("GET", "/profile/weekly?id=" + encodeURIComponent(id), {cache: "no-store"});
    return status === 200 ? data?.match : undefined;
  },
  date(value: string): string {
    return new Date(value).toLocaleString("ru", {
      timeZone: String(settings?.general.timezone || "UTC"), dateStyle: "short", timeStyle: "short",
    });
  },
};
