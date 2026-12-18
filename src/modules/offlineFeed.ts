import { escapeHtml, formatDate } from "@nexly/utils";
import type { Post } from "./api";

const STORAGE_KEY = "nexly:offline-feed";
const MAX_POSTS = 30;
const MAX_AGE = 24 * 60 * 60 * 1000;

interface SavedPost {
  uid: string;
  author: string;
  text: string;
  createdAt: string;
}

interface FeedSnapshot {
  owner: string;
  savedAt: number;
  posts: SavedPost[];
}

function readSnapshot(): FeedSnapshot | undefined {
  try {
    const snapshot: FeedSnapshot | null = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    if (snapshot && Date.now() - snapshot.savedAt < MAX_AGE && Array.isArray(snapshot.posts)) {
      return snapshot;
    }
  } catch { /* Хранилище недоступно. */ }
  return undefined;
}

/**
 * Удаляет сохранённую ленту при выходе или смене аккаунта.
 * @param owner UID текущего аккаунта, если сессия есть.
 */
export function clearOfflineFeed(owner?: string): void {
  try {
    if (!owner || readSnapshot()?.owner !== owner) {sessionStorage.removeItem(STORAGE_KEY);}
  } catch { /* Хранилище недоступно. */ }
}

/**
 * Сохраняет тексты постов, показанных в ленте.
 * @param owner UID текущего аккаунта.
 * @param posts Загруженная страница.
 * @param append Добавлять страницу к уже сохранённым постам.
 */
export function saveOfflineFeed(owner: string, posts: Post[], append: boolean): void {
  const saved = readSnapshot();
  const items = new Map<string, SavedPost>();
  if (append && saved?.owner === owner) {
    saved.posts.forEach(post => items.set(post.uid, post));
  }
  for (const post of posts) {
    items.set(post.uid, {
      uid: post.uid,
      author: post.author.name,
      text: post.post_text ?? "",
      createdAt: post.created_at,
    });
  }
  const snapshot: FeedSnapshot = {
    owner,
    savedAt: append && saved?.owner === owner ? saved.savedAt : Date.now(),
    posts: [...items.values()].slice(0, MAX_POSTS),
  };
  writeSnapshot(snapshot);
}

/**
 * Обновляет только уже сохранённую запись без продления срока снимка.
 * @param owner UID текущего пользователя.
 * @param uid UID изменённой публикации.
 * @param post Сохранённая публикация, при удалении отсутствует.
 */
export function updateOfflinePost(owner: string | undefined, uid: string, post?: Post): void {
  const snapshot = readSnapshot();
  if (!owner || !snapshot || snapshot.owner !== owner) {return;}
  const index = snapshot.posts.findIndex(item => item.uid === uid);
  if (index < 0) {return;}
  if (post) {
    snapshot.posts[index].text = post.post_text ?? "";
  } else {
    snapshot.posts.splice(index, 1);
  }
  writeSnapshot(snapshot);
}

function writeSnapshot(snapshot: FeedSnapshot): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch { /* Ошибка сохранения не прерывает загрузку ленты. */ }
}

/**
 * Формирует экран чтения сохранённой ленты.
 * @param owner UID пользователя, если сессия уже проверена.
 * @returns Разметка ленты или пустая строка, если сохранённых постов нет.
 */
export function offlineFeedTemplate(owner?: string): string {
  const snapshot = readSnapshot();
  if (!snapshot?.posts.length || (owner !== undefined && owner !== snapshot.owner)) {return "";}
  return `<section class="offline-feed" aria-labelledby="offline-feed-title">
    <header class="post">
      <h1 id="offline-feed-title">Сохранённая лента</h1>
      <p>Офлайн доступны тексты ранее загруженных постов.</p>
      <button class="button button_outline" type="button">Проверить подключение</button>
    </header>
    ${snapshot.posts.map(post => `<article class="post">
      <header><h2>${escapeHtml(post.author)}</h2>
        <time class="post__date" datetime="${escapeHtml(post.createdAt)}">${escapeHtml(formatDate(post.createdAt))}</time>
      </header>
      <p class="post__text">${escapeHtml(post.text || "Публикация с вложениями")}</p>
    </article>`).join("")}
  </section>`;
}
