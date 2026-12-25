import type { Post } from "../modules/api";
import { presentationURL, watchPresentation } from "../modules/presentation";
import { createEntry, listEntries, redirectOnAccessDenied, request, updateEntry, write } from "./api";

interface Author {
  uid: string;
  name: string;
  avatar?: string;
  bio?: string;
}

interface Page {
  users?: Author[];
  session: string;
  posts: Post[];
  parents?: Post[];
  versions: Record<string, string>;
  blocked?: Record<string, string>;
  next_cursor?: string;
  has_more: boolean;
}

function button(label: string, run: () => void, primary = false): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "onlineconf__button" + (primary ? " onlineconf__button_primary" : "");
  b.textContent = label;
  b.onclick = run;
  return b;
}

function content(post: Post, block: () => void): HTMLElement {
  const box = document.createElement("section");
  const header = document.createElement("header");
  const name = document.createElement("strong");
  name.textContent = post.author.name;
  if (post.author.avatar_urls) {
    const avatar = new Image(40, 40);
    avatar.src = post.author.avatar_urls;
    header.append(avatar);
  }
  header.append(name, button("Заблокировать автора", block));
  const text = document.createElement("p");
  text.textContent = post.post_text ?? "";
  box.append(header, text);
  for (const file of post.attachments ?? []) {
    const link = document.createElement("a");
    link.href = file.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = file.name;
    if (/\.(mp4|mov|webm|m4v|ogv)$/i.test(file.name)) {
      const video = document.createElement("video");
      video.controls = true;
      video.preload = "metadata";
      video.src = file.url;
      box.append(video);
    } else if (/\.(jpe?g|png|gif|webp|avif)$/i.test(file.name)) {
      const image = new Image();
      image.src = file.url;
      image.alt = file.name;
      link.replaceChildren(image);
    }
    box.append(link);
  }
  return box;
}

/**
 * @param root Панель модерации.
 * @returns Переключатель видимости и подключения к очереди.
 */
export function bindModeration(root: HTMLElement): (visible: boolean) => void {
  const form = root.querySelector("form")!;
  const input = form.querySelector("input")!;
  const list = root.querySelector<HTMLElement>(".moderation__list")!;
  const status = root.querySelector<HTMLElement>("[role=status]")!;
  const sessionButton = root.querySelector<HTMLButtonElement>("[data-session]")!;
  const more = root.querySelector<HTMLButtonElement>("[data-more]")!;
  const tabs = root.querySelectorAll<HTMLButtonElement>("[data-tab]");
  let tab = "pending";
  let stop: (() => void) | undefined;
  let session = "";
  let flag = "";
  let pages = 1;
  let serial = 0;
  let busy = false;

  function error(cause: unknown): void {
    if (!redirectOnAccessDenied(cause)) {
      status.textContent = cause instanceof Error ? cause.message : "Не удалось обновить очередь";
    }
  }

  async function act(action: string, fields = {}): Promise<void> {
    if (busy) {return;}
    if (action === "end" && !confirm("Завершить показ и очистить очередь, решения и блокировки презентации?")) {return;}
    if ((action === "block" || action === "block_user") && !confirm("Скрыть все посты и репосты автора только на презентации?")) {return;}
    busy = true;
    try {
      await write(presentationURL, "POST", { action, session, ...fields });
      await refresh();
    } catch (cause) {
      await refresh();
      error(cause);
    } finally {busy = false;}
  }

  function card(post: Post, page: Page, old: HTMLElement | null): HTMLElement {
    const item = document.createElement("article");
    const version = page.versions[post.uid];
    item.dataset.version = version;
    const chain: Post[] = [];
    let current: Post | undefined = post;
    while (current) {
      chain.push(current);
      const source: string | undefined = current.repost_from;
      current = source ? page.parents?.find(p => p.uid === source) : undefined;
    }
    item.dataset.identity = JSON.stringify(chain.map(part => part.author));
    if (old?.dataset.identity === item.dataset.identity) {return old;}
    chain.forEach(part => item.append(content(part, () => void act("block", { uid: part.uid }))));
    const actions = document.createElement("footer");
    const decide = (action: string): void => void act(action, { uid: post.uid, version });
    if (tab === "pending") {
      actions.append(button("Показать", () => decide("approve"), true), button("Отклонить", () => decide("reject")));
    } else {
      actions.append(button("Скрыть с экрана", () => decide("hide")));
    }
    item.append(actions);
    return item;
  }

  function userCard(author: Author): HTMLElement {
    const row = document.createElement("article");
    const header = document.createElement("header");
    const name = document.createElement("strong");
    name.textContent = author.name;
    if (author.avatar) {
      const avatar = new Image(72, 72);
      avatar.src = author.avatar;
      avatar.alt = author.name;
      header.append(avatar);
    }
    header.append(name);
    if (session) {
      header.append(button("Заблокировать автора", () => void act("block_user", { uid: author.uid })));
    }
    row.append(header);
    if (author.bio) {
      const bio = document.createElement("p");
      bio.textContent = author.bio;
      row.append(bio);
    }
    return row;
  }

  async function refresh(): Promise<void> {
    const id = ++serial;
    const items: HTMLElement[] = [];
    let cursor = "";
    try {
      for (let i = 0; i < pages; i++) {
        const page = await request(`${presentationURL}?status=${tab}&cursor=${cursor}`) as Page;
        if (serial !== id || root.hidden) {return;}
        if (i && session !== page.session) {pages = 1; return refresh();}
        if (session !== page.session) {
          root.querySelector("details")!.open = !page.session;
        }
        session = page.session;
        sessionButton.disabled = false;
        sessionButton.textContent = session ? "Завершить презентацию" : "Начать презентацию";
        for (const post of page.posts) {
          const old = list.querySelector<HTMLElement>(`[data-version="${page.versions[post.uid]}"]`);
          items.push(card(post, page, old));
        }
        for (const author of page.users ?? []) {items.push(userCard(author));}
        for (const [author, label] of Object.entries(page.blocked ?? {})) {
          const row = document.createElement("article");
          row.textContent = label;
          row.append(button("Разблокировать", () => void act("unblock", { author: Number(author) })));
          items.push(row);
        }
        cursor = page.next_cursor ?? "";
        more.hidden = !page.has_more;
        if (!page.has_more) {break;}
      }
      for (const child of Array.from(list.children)) {
        if (!items.includes(child as HTMLElement)) {child.remove();}
      }
      items.forEach((item, index) => {
        if (list.children[index] !== item) {list.insertBefore(item, list.children[index] ?? null);}
      });
      status.textContent = !session && tab !== "users" ? "После запуска сюда поступят новые публикации." :
        items.length ? "" : "Здесь пока пусто";
    } catch (cause) {error(cause);}
  }

  sessionButton.onclick = () => void act(session ? "end" : "start");
  more.onclick = () => {pages++; void refresh();};
  tabs.forEach(b => {
    b.onclick = () => {
      tab = b.dataset.tab!;
      pages = 1;
      list.replaceChildren();
      tabs.forEach(t => t.setAttribute("aria-pressed", String(t === b)));
      void refresh();
    };
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const uid = input.value.trim().split("/").filter(Boolean).pop();
    const value = { kind: "flag" as const, rollout: 0, include: uid ? [uid] : [], exclude: [] };
    try {
      if (flag) {await updateEntry(flag, value);}
      else {await createEntry({ scope: "frontend", name: "demo_feed", ...value });}
      await target();
      status.textContent = "Настройки показа сохранены";
    } catch (cause) {error(cause);}
  };
  async function target(): Promise<void> {
    const entries = await listEntries("demo_feed", "frontend", new AbortController().signal);
    const entry = entries.find(e => e.name === "demo_feed");
    flag = entry?.uid ?? "";
    input.value = entry?.kind === "flag" ? entry.include?.[0] ?? "" : "";
  }
  return visible => {
    root.hidden = !visible;
    stop?.();
    serial++;
    if (!visible) {return;}
    void target().catch(error);
    void refresh();
    let previous = "";
    let refreshed = 0;
    stop = watchPresentation(false, data => {
      const key = data.session + data.revision;
      if (key !== previous || Date.now() - refreshed > 9000) {
        previous = key;
        refreshed = Date.now();
        void refresh();
      }
    }, () => {previous = ""; status.textContent = "Восстанавливаем соединение…";});
  };
}
