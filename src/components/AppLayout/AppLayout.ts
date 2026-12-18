import { api } from "../../modules/api";
import type { Router } from "@nexly/router";
import { user } from "../../modules/user";
import { readSearch, searchPath } from "../../modules/search";
import { displayName } from "../../modules/profileName";
import { escapeHtml } from "@nexly/utils";
import { avatarTemplate } from "../../modules/avatar";
import { Header } from "../Header/Header";
import { Sidebar } from "../Sidebar/Sidebar";
import type { SidebarSection } from "../Sidebar/Sidebar";

/**
 * Разметка каркаса: место под шапку, меню и основную колонку.
 * @param section Активный раздел меню.
 * @returns Разметка каркаса.
 */
function template(section: SidebarSection | null): string {
  const discoveryClass = section === "feed" ? "app-layout__discovery app-layout__discovery_feed" : "app-layout__discovery";
  return `
    <div class="app-layout">
      <div class="app-layout__snow" aria-hidden="true"></div>
      <div class="app-layout__header"></div>
      <div class="app-layout__body">
        <div class="app-layout__aside"></div>
        <main class="app-layout__main"></main>
        <aside class="${discoveryClass}" aria-label="Популярное в Nexly">
          <section class="app-layout__discovery-card">
            <h2>Популярные авторы</h2>
            <p role="status">Загружаем…</p>
          </section>
          <section class="app-layout__discovery-card">
            <h2>Популярные сообщества</h2>
            <p role="status">Загружаем…</p>
          </section>
        </aside>
      </div>
    </div>
  `;
}

/**
 * Каркас страниц после входа: шапка, меню разделов и колонка содержимого.
 */
export class AppLayout {
  #parent: HTMLElement;
  #router: Router;
  #section: SidebarSection | null;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода к результатам поиска.
   * @param section Активный раздел меню или null, если страница вне меню (чужой профиль).
   */
  constructor(
    parent: HTMLElement,
    router: Router,
    section: SidebarSection | null,
  ) {
    this.#parent = parent;
    this.#router = router;
    this.#section = section;
  }

  /**
   * Рисует каркас.
   * @returns Колонка, в которую страница выводит своё содержимое.
   */
  render(): HTMLElement {
    this.#parent.insertAdjacentHTML("beforeend", template(this.#section));
    const layout = this.#parent.lastElementChild as HTMLElement;
    new Header(
      layout.querySelector(".app-layout__header") as HTMLElement,
      {
        onSearch: (query) => this.#router.navigate(searchPath(
          query,
          window.location.pathname === "/search" ? readSearch().tab : "people",
        )),
      },
    ).render();
    const sidebar = new Sidebar(
      layout.querySelector(".app-layout__aside") as HTMLElement,
      this.#section,
    );
    sidebar.render();
    const observer = new MutationObserver(() => {
      if (layout.parentElement !== this.#parent) {
        observer.disconnect();
        sidebar.destroy();
      }
    });
    observer.observe(this.#parent, { childList: true });
    this.#loadDiscovery(layout);
    return layout.querySelector(".app-layout__main") as HTMLElement;
  }

  #loadDiscovery(layout: HTMLElement): void {
    const uid = user.profile?.uid;
    if (!uid) {return;}
    const cards = layout.querySelectorAll<HTMLElement>(".app-layout__discovery-card");
    for (const [index, kind] of sections.entries()) {
      let card = currentCards.get(kind);
      if (!card) {
        card = cards[index];
        currentCards.set(kind, card);
        const saved = readSnapshot(kind, uid);
        if (saved) {showItems(card, kind, saved);}
      } else {
        cards[index].replaceWith(card);
      }
      if (!card.dataset.updated || Date.now() - Number(card.dataset.updated) >= REFRESH_INTERVAL) {
        void refreshCard(kind, card, uid);
      }
    }
  }
}

const sections = ["profile", "communities"] as const;
type Section = typeof sections[number];
interface Item {uid: string; name: string; avatar: string}
interface Snapshot {uid: string; updated: number; items: Item[]}

const REFRESH_INTERVAL = 60_000;
const currentCards = new Map<Section, HTMLElement>();
const loading = new WeakSet<HTMLElement>();
const rendered = new WeakMap<HTMLElement, string>();
const storageKey = (kind: Section) => "nexly:discovery:" + kind;

user.onChange(() => {
  currentCards.clear();
  if (!user.isAuthorized) {
    try {
      sections.forEach(kind => sessionStorage.removeItem(storageKey(kind)));
    } catch { /* Хранилище недоступно. */ }
  }
});

function readSnapshot(kind: Section, uid: string): Snapshot | undefined {
  try {
    const saved: Snapshot = JSON.parse(sessionStorage.getItem(storageKey(kind)) ?? "null");
    if (saved?.uid === uid && Number.isFinite(saved.updated) && Date.now() - saved.updated < 5 * REFRESH_INTERVAL &&
        Array.isArray(saved.items) && saved.items.every(item => typeof item.uid === "string" &&
          typeof item.name === "string" && typeof item.avatar === "string")) {
      return saved;
    }
  } catch { /* При недоступном хранилище данные придут из API. */ }
  return undefined;
}

function showItems(card: HTMLElement, kind: Section, snapshot: Snapshot): void {
  card.dataset.updated = String(snapshot.updated);
  const links = snapshot.items.map(({uid, name, avatar}) =>
    `<li><a data-link href="/${kind}/${encodeURIComponent(uid)}">${avatarTemplate("app-layout", name, avatar)}<span>${escapeHtml(name)}</span></a></li>`,
  ).join("");
  const content = links ? `<ul>${links}</ul>` : '<p role="status">Пока никого нет</p>';
  if (rendered.get(card) === content) {return;}
  rendered.set(card, content);
  card.lastElementChild?.remove();
  card.insertAdjacentHTML("beforeend", content);
}

async function loadItems(kind: Section): Promise<Item[] | undefined> {
  if (kind === "profile") {
    const {status, data} = await api.popularProfiles("", 10);
    if (status !== 200 || !Array.isArray(data?.profiles)) {return;}
    return data.profiles.slice(0, 6).map(profile => ({
      uid: profile.uid, name: displayName(profile), avatar: profile.avatar_url ?? profile.avatar_urls ?? "",
    }));
  }
  const {status, data} = await api.popularCommunities("", 10);
  if (status !== 200 || !Array.isArray(data?.communities)) {return;}
  return data.communities.slice(0, 5).map(community => ({
    uid: community.uid, name: community.community_name, avatar: community.avatar_url ?? "",
  }));
}

async function refreshCard(kind: Section, card: HTMLElement, uid: string): Promise<void> {
  if (loading.has(card)) {return;}
  loading.add(card);
  try {
    const items = await loadItems(kind);
    if (currentCards.get(kind) !== card || user.profile?.uid !== uid) {return;}
    if (!items) {
      if (!card.dataset.updated) {card.querySelector("p")!.textContent = "Не удалось загрузить подборку";}
      return;
    }
    const snapshot = {uid, updated: Date.now(), items};
    showItems(card, kind, snapshot);
    try {
      sessionStorage.setItem(storageKey(kind), JSON.stringify(snapshot));
    } catch { /* Карточка остаётся в памяти вкладки. */ }
  } finally {
    loading.delete(card);
  }
}
