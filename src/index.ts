import "./index.scss";
import { api, isSession } from "./modules/api";
import { user } from "./modules/user";
import { postRuntime } from "./modules/postRuntime";
import { chatSocket } from "./modules/chatSocket";
import { friendRequests } from "./modules/friendRequests";
import { network } from "./modules/network";
import { clearOfflineFeed, offlineFeedTemplate } from "./modules/offlineFeed";
import { renderOfflineBanner } from "./components/OfflineBanner/OfflineBanner";
import { watchAvatars } from "./modules/avatar";
import { watchMedia } from "./modules/mediaViewer";
import { social } from "./modules/social";
import "./styles/social.scss";
import { initTheme } from "./modules/theme";
import { Router } from "@nexly/router";
import { LoginPage } from "./pages/LoginPage/LoginPage";
import { SignupPage } from "./pages/SignupPage/SignupPage";
import { FeedPage } from "./pages/FeedPage/FeedPage";
import { ProfilePage } from "./pages/ProfilePage/ProfilePage";
import { EmailCodePage } from "./pages/EmailCodePage/EmailCodePage";
import { FriendsPage } from "./pages/FriendsPage/FriendsPage";
import { UserPage } from "./pages/UserPage/UserPage";
import { ChatsPage } from "./pages/ChatsPage/ChatsPage";
import { ConversationPage } from "./pages/ConversationPage/ConversationPage";
import { CommunitiesPage } from "./pages/CommunitiesPage/CommunitiesPage";
import { CommunityPage } from "./pages/CommunitiesPage/CommunityPage";
import { CommunityFormPage } from "./pages/CommunitiesPage/CommunityFormPage";
import { SearchPage } from "./pages/SearchPage/SearchPage";
import { SettingsPage } from "./pages/SettingsPage/SettingsPage";
import { SIGNUP_STEPS, signupDraft } from "./modules/signupDraft";
import type { Route } from "@nexly/router";

const signupRoutes = Object.fromEntries(
  SIGNUP_STEPS.map((path, index) => [
    path,
    { page: SignupPage, auth: index > 0 },
  ]),
);

/**
 * Маршрут экрана кода из письма. Экран доступен, только если код уже отправлен с той страницы, куда с него возвращаются, иначе — переход туда.
 * @param back Страница, с которой отправили код: вход, шаг регистрации или профиль.
 * @param auth Нужна ли авторизация: для входа по коду — нет.
 * @returns Маршрут для роутера.
 */
function emailCodeRoute(back: string, auth: boolean = true): Route {
  return {
    page: EmailCodePage,
    auth,
    redirect: () => (signupDraft.pendingEmail()?.back === back ? null : back),
  };
}

const routes: Record<string, Route> = {
  "/login": { page: LoginPage, auth: false },
  "/login/code": emailCodeRoute("/login", false),
  ...signupRoutes,
  "/signup/code": emailCodeRoute(SIGNUP_STEPS[0], false),
  "/feed": { page: FeedPage, auth: true },
  "/search": { page: SearchPage, auth: true },
  "/account": { page: SettingsPage, auth: true },
  "/settings": { page: SettingsPage, auth: true },
  "/communities": { page: CommunitiesPage, auth: true },
  "/communities/create": { page: CommunityFormPage, auth: true },
  "/communities/:uid/edit": { page: CommunityFormPage, auth: true },
  "/communities/:uid": { page: CommunityPage, auth: true },
  "/profile": { page: ProfilePage, auth: true },
  "/profile/code": emailCodeRoute("/profile"),
  "/friends": { page: FriendsPage, auth: true },
  "/chats": { page: ChatsPage, auth: true },
  "/chats/:id": { page: ConversationPage, auth: true },
  "/profile/:id": {
    page: UserPage,
    auth: true,
    redirect: (_path, { id }) =>
      id.toLowerCase() === user.profile?.uid ? "/profile" : null,
  },
};

const root = document.getElementById("root") as HTMLElement;
const router = new Router(
  root,
  routes,
  {
    isAuthorized: () => user.isAuthorized,
    guestHome: "/login",
    userHome: "/feed",
  },
);

user.onChange(() => {
  clearOfflineFeed(user.profile?.uid);
  social.reset();
  void postRuntime.refresh();
  if (user.isAuthorized) {
    chatSocket.start();
    friendRequests.start();
  } else {
    chatSocket.stop();
    friendRequests.stop();
    network.clearSaved();
  }
});

initTheme();
const syncSnow = (): void => {
  document.documentElement.classList.toggle("snow-enabled", postRuntime.snowEnabled);
};
postRuntime.onChange(syncSnow);
syncSnow();
postRuntime.watch();
social.watch();
renderOfflineBanner(document.body);
watchAvatars();
watchMedia();
document.addEventListener("play", ({ target }) => {
  if (!(target instanceof HTMLVideoElement) || target.paused) {
    return;
  }
  for (const video of document.querySelectorAll("video")) {
    if (video !== target && !video.paused) {
      video.pause();
    }
  }
}, { capture: true });
const scrollTopButton = document.createElement("button");
scrollTopButton.className = "scroll-top";
scrollTopButton.type = "button";
scrollTopButton.hidden = true;
scrollTopButton.setAttribute("aria-label", "Наверх");
scrollTopButton.title = "Наверх";
scrollTopButton.textContent = "↑";
document.body.append(scrollTopButton);
window.addEventListener("scroll", () => {
  scrollTopButton.hidden = window.scrollY < 400;
}, { passive: true });
scrollTopButton.addEventListener("click", () => {
  window.scrollTo({
    top: 0,
    behavior: document.documentElement.classList.contains("no-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
});
if (SERVICE_WORKER) {
  network.registerWorker();
}

let checkingSession = false;
async function startApp(): Promise<void> {
  if (checkingSession) {return;}
  checkingSession = true;
  const retry = root.querySelector<HTMLButtonElement>(".offline-startup button, .offline-feed button");
  if (retry) {retry.disabled = true;}
  const { status, data } = await api.me();
  checkingSession = false;
  if (status === 0 || status >= 500) {
    if (!retry) {
      const savedFeed = status === 0 && location.pathname === "/feed" ? offlineFeedTemplate() : "";
      root.innerHTML = savedFeed || `
        <section class="offline-startup">
          <h1>Не удалось подключиться к Nexly</h1>
          <p>Проверьте подключение и повторите попытку.</p>
          <button class="button button_outline" type="button">Повторить попытку</button>
        </section>`;
      root.querySelector("button")!.addEventListener("click", () => void startApp());
    } else {
      retry.disabled = false;
    }
    return;
  }
  window.removeEventListener("online", startApp);
  root.querySelector(".offline-startup, .offline-feed")?.remove();
  if (status === 200 && isSession(data)) {
    user.set(data);
  } else {
    clearOfflineFeed();
  }
  router.start();
}

window.addEventListener("online", startApp);
await startApp();
