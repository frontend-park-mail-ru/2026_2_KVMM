/**
 * Что нужно закешировать при установке: версия сборки и все её файлы. Подставляется webpack после сборки.
 */
interface Manifest {
  version: string;
  assets: string[];
}

const sw = self as unknown as ServiceWorkerGlobalScope;
const MANIFEST = JSON.parse("__NEXLY_MANIFEST__") as Manifest;

const SHELL_PREFIX = "nexly-shell-";
const SHELL_CACHE = `${SHELL_PREFIX}${MANIFEST.version}`;
const API_CACHE = "nexly-api-public";
const MEDIA_CACHE = "nexly-media";
const SHELL_PAGE = "/index.html";
const CACHE_HEADER = "X-Nexly-Cache";
const MEDIA_LIMIT = 200;

/**
 * Копия ответа из кеша с пометкой: страница по ней понимает, что сети нет и данные сохранённые.
 * @param response Ответ из кеша.
 * @returns Тот же ответ с заголовком X-Nexly-Cache.
 */
function markCached(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set(CACHE_HEADER, "offline");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Сначала сеть, при ошибке сети — сохранённый ответ. Успешные ответы сохраняются.
 * @param request Запрос.
 * @param cacheName Кеш.
 * @param fallback Путь в кеше, если для самого запроса ничего нет.
 * @returns Ответ сети, ответ из кеша или сетевая ошибка.
 */
async function networkFirst(
  request: Request,
  cacheName: string,
  fallback?: string,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(request);
  } catch {
    const cached = await caches.match(fallback ?? request, { cacheName }).catch(() => undefined);
    return cached ? markCached(cached) : Response.error();
  }
  if (cacheName === API_CACHE) {
    try {
      const cache = await caches.open(cacheName);
      if (response.ok && mayCachePublic(response)) {
        await cache.put(request, response.clone());
      } else {
        await cache.delete(request);
      }
    } catch { /* Ошибка хранилища не отменяет ответ сервера. */ }
  }
  return response;
}

function mayCachePublic(response: Response): boolean {
  const directives = (response.headers.get("Cache-Control") ?? "")
    .toLowerCase().split(",").map(value => value.trim());
  return directives.includes("public") &&
    !directives.some(value => /^(no-store|private|no-cache)(=|$)/.test(value));
}

/**
 * Сначала кеш, иначе сеть с сохранением. Для файлов, которые не меняются по своему адресу.
 * @param request Запрос.
 * @param cacheName Кеш для сохранения или пустая строка, чтобы не сохранять.
 * @param limit Сколько записей держать в кеше.
 * @returns Ответ из кеша или сети.
 */
async function cacheFirst(
  request: Request,
  cacheName: string,
  limit: number = 0,
): Promise<Response> {
  const cached = await caches.match(request, { cacheName: cacheName || SHELL_CACHE }).catch(() => undefined);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  const policy = response.headers.get("Cache-Control") ?? "";
  if (response.status === 200 && cacheName && !/\b(no-store|private|no-cache)\b/i.test(policy)) {
    try {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map(key => cache.delete(key)));
    } catch { /* Ответ можно показать и без сохранения. */ }
  }
  return response;
}

sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(MANIFEST.assets))
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) => name === "nexly-api" || name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE,
            )
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== sw.location.origin) {
    return;
  }
  if (
    request.cache === "no-store" ||
    request.headers.has("Range") ||
    url.pathname === "/onlineconf" ||
    url.pathname.startsWith("/onlineconf/") ||
    url.pathname.startsWith("/api/onlineconf/") ||
    url.pathname.startsWith("/api/auth/") ||
    url.pathname.startsWith("/api/chats/") ||
    url.pathname.startsWith("/api/relationships/") ||
    url.pathname.startsWith("/api/attachments/") ||
    url.pathname.startsWith("/api/profile/settings") ||
    url.pathname === "/api/profile/weekly" ||
    url.pathname.startsWith("/api/profiles/") ||
    url.pathname.startsWith("/api/communities/subscriptions/") ||
    url.pathname === "/api/posts/runtime" ||
    url.pathname === "/api/community-posts/suggestions" ||
    url.pathname === "/api/communities/search"
  ) {
    return;
  }
  if (url.pathname.startsWith("/api/media/")) {
    event.respondWith(cacheFirst(request, MEDIA_CACHE, MEDIA_LIMIT));
  } else if (url.pathname.startsWith("/api/")) {
    event.respondWith(networkFirst(request, API_CACHE));
  } else if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SHELL_CACHE, SHELL_PAGE));
  } else if (MANIFEST.assets.includes(url.pathname)) {
    event.respondWith(cacheFirst(request, ""));
  }
});
