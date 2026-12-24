import { user } from "./user";
import { network } from "./network";
import type { ChatMessage } from "@nexly/chat-socket";

export type { ChatMessage };

const API_URL = "/api";

/**
 * Профиль пользователя в ответах бэкенда.
 */
export interface Profile {
  message_restriction?: "friends" | "nobody";
  interaction_disabled?: boolean;
  blocked_by_me?: boolean;
  uid: string;
  nickname: string;
  email?: string;
  phone_number?: string;
  profile_name?: string;
  surname?: string;
  patronymic?: string;
  gender?: string;
  birthday?: string;
  age?: number;
  bio?: string;
  city?: string;
  education?: string;
  workplace?: string;
  avatar_urls?: string[];
  created_at: string;
}

/**
 * Автор поста: имя для показа (фамилия и имя или логин) и текущая аватарка.
 */
export interface PostAuthor {
  name: string;
  avatar_urls?: string;
  type?: string;
}

/**
 * Пост ленты.
 */
export interface Attachment {
  uid: string;
  name: string;
  size: number;
  url: string;
}

export interface Sticker { uid: string; image_url: string; description?: string }
export interface StickerPack {
  uid: string;
  name: string;
  cover_url: string;
  published: boolean;
  installed: boolean;
  stickers: Sticker[];
}

export interface PostComment {
  attachments?: Attachment[];
  text: string;
  author: ShortProfile;
  created_at: string;
}

export interface PostCommentsResponse {
  comments: PostComment[];
  has_more: boolean;
  next_cursor?: string;
}

export interface Post {
  attachments?: Attachment[];
  uid: string;
  post_text?: string;
  author_profile_uid?: string;
  author_community_uid?: string;
  repost_from?: string;
  author: PostAuthor;
  created_at: string;
  comments_count: number;
  reposts_count: number;
  is_reposted_by_me: boolean;
  likes_count: number;
  is_liked_by_me: boolean;
  media_count: number;
  media_urls?: string[];
}

/**
 * Страница ленты с курсором следующей страницы.
 */
interface CursorPage {
  cursor?: string;
  limit: number;
  has_more: boolean;
  next_cursor?: string;
}

/** Результаты поиска с курсором, который возвращает сервер. */
interface SearchProfilesResponse extends CursorPage {
  profiles: ShortProfile[];
}

interface SearchCommunitiesResponse extends CursorPage {
  communities: Community[];
}

/**
 * Страница ленты.
 */
export interface FeedResponse extends CursorPage {
  session?: string;
  versions?: Record<string, string>;
  posts: Post[];
  parents?: Post[] | null;
}

export interface RepostResponse {
  post: Post;
  parents?: Post[] | null;
}

export interface RemoveRepostResponse {
  repost_uid: string;
}

/**
 * Страница постов одного пользователя.
 */
export interface UserPostsResponse extends FeedResponse {
  profile_uid: string;
}

/** Карточка сообщества с публичным UUID. */
export interface Community {
  uid: string;
  community_name: string;
  bio: string;
  avatar_url?: string;
  subscribers_count: number;
  is_subscribed: boolean;
}

/** Сообщество с правами текущего пользователя. */
export interface CommunityDetails extends Community {
  can_edit: boolean;
  can_moderate_posts: boolean;
  can_delete: boolean;
}

/** Страница списка сообществ с UUID-курсором. */
export interface CommunitiesResponse extends CursorPage {
  communities: Community[];
}

/** Публичная страница подписчиков сообщества. */
export interface CommunitySubscribersResponse extends CursorPage {
	profiles: ShortProfile[];
	community_uid: string;
}

/** Тематика сообщества. */
export interface CommunityTopic {
	uid: string;
	name: string;
	created_at: string;
}

/** Публичные тематики сообщества. */
export interface CommunityTopicsResponse {
	community_uid: string;
	topics: CommunityTopic[];
}

/**
 * Краткий профиль человека в списках друзей: имя и текущая аватарка.
 */
export interface ShortProfile {
  message_restriction?: Profile["message_restriction"];
  uid: string;
  nickname: string;
  profile_name?: string;
  surname?: string;
  patronymic?: string;
  avatar_url?: string;
  avatar_urls?: string;
}

export interface CommunityMember extends ShortProfile {
  role: "owner" | "admin" | "moderator" | "member";
}

/** Страница назначенных администраторов сообщества, без владельца. */
export interface CommunityAdminsResponse extends CursorPage {
  admins: CommunityMember[];
}

/**
 * Краткие данные собеседника и его текущая аватарка.
 */
export interface ChatParticipant {
 interaction_disabled?: boolean; blocked_by_me?: boolean;
  uid: string;
  nickname: string;
  profile_name?: string;
  surname?: string;
  patronymic?: string;
  avatar_url?: string;
  /** Совместимость с прежним ответом сервера. */
  avatar_urls?: string[];
}

/**
 * Личный чат с участниками и последним сообщением.
 */
export interface Chat {
  uid: string;
  participants?: ChatParticipant[];
  last_message?: ChatMessage;
  streak_days: number;
  created_at: string;
}

/**
 * Страница списка чатов, новые сначала. next_cursor — UUID последнего чата.
 */
export interface ChatsResponse extends CursorPage {
  chats: Chat[];
}

/**
 * Страница сообщений чата, новые сначала. parents — сообщения, на которые есть ответы или репосты.
 */
export interface MessagesResponse extends CursorPage {
  messages: ChatMessage[];
  parents: ChatMessage[];
  chat_uid: string;
}

/**
 * Связь с другим человеком. profile — вторая сторона.
 */
export interface Relationship {
  profile: ShortProfile;
  relationships_status: "request" | "accepted" | "canceled";
  relationships_type: string;
  created_at: string;
}

/**
 * Страница связей.
 */
export interface RelationshipsResponse extends CursorPage {
  relationships: Relationship[];
}

/**
 * Страница возможных знакомых: друзья друзей и число общих друзей.
 */
export interface SuggestionsResponse {
  profiles: { profile: ShortProfile; common_count?: number }[];
}

const FRIENDSHIP = "friendship";

/**
 * Ответ на вход, регистрацию и запрос текущего пользователя.
 */
export interface Session {
  profile: Profile;
  csrf_token: string;
}

/**
 * Ошибка бэкенда.
 */
export interface ApiError {
  code: string;
  message: string;
}

/**
 * Результат запроса: HTTP-статус (0 — сервер недоступен) и тело ответа, если оно разобралось как JSON.
 */
export interface ApiResult<T> {
  status: number;
  fromOfflineCache?: boolean;
  data: (T & Partial<ApiError>) | null;
}

/**
 * Поля регистрации: бэкенд принимает только логин, пароль с повтором и согласие на обработку данных.
 */
export interface RegisterFields {
  nickname: string;
  password: string;
  confirm_password: string;
  privacy_policy_allowed: true;
}

/**
 * Поля профиля, которые можно изменить. Пустая строка очищает необязательное поле.
 */
export interface ProfileUpdate {
  phone_number?: string;
  profile_name?: string;
  surname?: string;
  patronymic?: string;
  gender?: string;
  birthday?: string;
  bio?: string;
  city?: string;
  education?: string;
  workplace?: string;
}

/**
 * Загруженная аватарка.
 */
export interface Avatar {
  uid: string;
  url: string;
  created_at: string;
}

/** Интерес пользователя из публичного профиля. */
export interface ProfileInterest {
  uid: string;
  name: string;
}

/** Список интересов одного пользователя. */
export interface ProfileInterestsResponse {
  interests: ProfileInterest[];
}

interface RequestOptions {
  body?: unknown;
  csrf?: boolean;
  cache?: RequestCache;
  signal?: AbortSignal;
}

/**
 * Запрос к бэку с cookie сессии. Тело-объект уходит как JSON, FormData — как есть. CSRF-токен добавляется к изменяющим запросам и к тем GET, где его требует бэк. Сетевую ошибку превращает в status 0 и сообщает модулю сети, есть ли связь.
 * @param method HTTP-метод.
 * @param path Путь после /api.
 * @param options Тело запроса, CSRF, режим кеширования и отмена.
 * @param options.body Тело: объект или FormData.
 * @param options.csrf Добавить ли X-CSRF-Token; по умолчанию — для всех, кроме GET.
 * @param options.cache Режим кеширования браузера.
 * @param options.signal Сигнал отмены запроса.
 * @returns Статус и разобранный JSON или null.
 */
export async function request<T>(
  method: string,
  path: string,
  { body, csrf = method !== "GET", cache, signal }: RequestOptions = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (csrf && user.csrfToken) {
    headers["X-CSRF-Token"] = user.csrfToken;
  }
  const options: RequestInit = { method, credentials: "include", headers, cache, signal };

  if (body instanceof FormData) {
    options.body = body;
  } else if (body) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, options);
  } catch {
    if (!signal?.aborted) {
      network.report(null);
    }
    return { status: 0, data: null };
  }
  network.report(response);

  const data = (await response
    .json()
    .catch(() => null)) as ApiResult<T>["data"];
  return { status: response.status, data, fromOfflineCache: response.headers.has("X-Nexly-Cache") };
}

/**
 * Проверяет, что ответ — сессия: профиль и CSRF-токен.
 * @param data Тело ответа.
 * @returns true, если в ответе есть профиль и токен.
 */
export function isSession(data: unknown): data is Session {
  const session = data as Session | null;
  return Boolean(
    typeof session?.profile?.uid === "string" &&
      session.profile.uid &&
      typeof session.csrf_token === "string",
  );
}

/**
 * Параметры страницы постов. Для первой страницы бэк ждёт запрос без курсора.
 * @param cursor Курсор из предыдущего ответа или пустая строка.
 * @param limit Размер страницы.
 * @param profileUid UUID автора для списка постов профиля.
 * @returns Параметры запроса.
 */
function postPageQuery(
  cursor: string,
  limit: number,
  profileUid?: string,
): URLSearchParams {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursor", cursor);
  }
  if (profileUid) {
    params.set("profile_uid", profileUid);
  }
  return params;
}

/**
 * Строит параметры поискового запроса.
 * @param query Текст поиска.
 * @param cursor Курсор из выдачи или пустая строка для первой страницы.
 * @param limit Максимальное число результатов, если серверный размер страницы нужно изменить.
 * @returns Параметры запроса.
 */
function searchQuery(query: string, cursor: string, limit?: number): URLSearchParams {
  const params = new URLSearchParams({ q: query });
  if (limit !== undefined) {
    params.set("limit", String(limit));
  }
  if (cursor) {
    params.set("cursor", cursor);
  }
  return params;
}

// Боковая колонка и открытый раздел могут одновременно запросить одну страницу.
function popularPage<T>(path: string) {
  const pending = new Map<string, Promise<ApiResult<T>>>();
  user.onChange(() => pending.clear());
  return (cursor: string, limit: number): Promise<ApiResult<T>> => {
    const url = `${path}?${postPageQuery(cursor, limit)}`;
    const existing = pending.get(url);
    if (existing) {return existing;}
    const page = request<T>("GET", url).finally(() => {
      if (pending.get(url) === page) {pending.delete(url);}
    });
    pending.set(url, page);
    return page;
  };
}

/**
 * Запросы к API бэкенда. Каждый возвращает { status, data }, status 0 — сервер недоступен. Изменяющие запросы сами добавляют CSRF-токен текущей сессии.
 */
export const api = {
  stickerPacks: (mine = false) =>
    request<{ packs: StickerPack[] }>("GET", `/sticker-packs${mine ? "?mine=1" : ""}`, { cache: "no-store" }),
  setStickerPack: (uid: string, install: boolean) =>
    request<null>(install ? "PUT" : "DELETE", `/sticker-packs/${encodeURIComponent(uid)}/install`),
  uploadAttachment: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return request<Attachment>("POST", "/attachments", { body });
  },
  me: () => request<Session>("GET", "/auth/me", { cache: "no-store" }),
  login: (login: string, password: string) =>
    request<Session>("POST", "/auth/login", { body: { login, password } }),
  register: (fields: RegisterFields) =>
    request<Session>("POST", "/auth/register", { body: fields }),
  logout: () => request<null>("POST", "/auth/logout"),
  feed: (cursor: string, limit: number, screen = false) =>
    request<FeedResponse>("GET", `/feed?${postPageQuery(cursor, limit)}${screen ? "&presentation=1" : ""}`,
      screen ? { cache: "no-store" } : {}),
  searchProfiles: (query: string, cursor: string, signal: AbortSignal, limit?: number) =>
    request<SearchProfilesResponse>("GET", `/profiles/search?${searchQuery(query, cursor, limit)}`, { cache: "no-store", signal }),
  searchCommunities: (query: string, cursor: string, signal: AbortSignal, limit?: number) =>
    request<SearchCommunitiesResponse>("GET", `/communities/search?${searchQuery(query, cursor, limit)}`, { cache: "no-store", signal }),
  communities: (cursor: string, limit: number) =>
    request<CommunitiesResponse>("GET", `/communities?${postPageQuery(cursor, limit)}`),
  popularCommunities: popularPage<CommunitiesResponse>("/communities/popular"),
  popularProfiles: popularPage<{profiles: ShortProfile[]} & CursorPage>("/profiles/popular"),
  communitySubscriptions: (cursor: string, limit: number) =>
    request<CommunitiesResponse>("GET", `/communities/subscriptions?${postPageQuery(cursor, limit)}`, { cache: "no-store" }),
  profileCommunitySubscriptions: (profileUid: string, cursor: string, limit: number) =>
    request<CommunitiesResponse>(
      "GET",
      `/communities/subscriptions/${encodeURIComponent(profileUid)}?${postPageQuery(cursor, limit)}`,
      { cache: "no-store" },
    ),
  community: (uid: string) =>
    request<CommunityDetails>("GET", `/communities/${encodeURIComponent(uid)}`, { cache: "no-store" }),
  createCommunity: (name: string, bio: string) =>
    request<Community>("POST", "/communities", { body: { community_name: name, bio } }),
  updateCommunity: (uid: string, name: string, bio: string) =>
    request<Community>("PATCH", `/communities/${encodeURIComponent(uid)}`, { body: { community_name: name, bio } }),
  deleteCommunity: (uid: string) =>
    request<unknown>("DELETE", `/communities/${encodeURIComponent(uid)}`),
  setCommunitySubscription: (uid: string, subscribed: boolean) =>
    request<unknown>(subscribed ? "POST" : "DELETE", `/communities/${encodeURIComponent(uid)}/subscribe`),
  uploadCommunityAvatar: (uid: string, file: File) => {
    const body = new FormData();
    body.set("avatar", file);
    return request<Avatar>("POST", `/communities/${encodeURIComponent(uid)}/avatar`, { body });
  },
  communityMembers: (uid: string, q: string, cursor: string = "") => {
	const params = postPageQuery(cursor, 20);
	params.set("q", q);
    return request<{ members: CommunityMember[] } & CursorPage>(
      "GET", `/communities/${encodeURIComponent(uid)}/members?${params}`, { cache: "no-store" },
    );
  },
  communitySubscribers: (uid: string, cursor: string, limit: number = 20) =>
    request<CommunitySubscribersResponse>(
      "GET",
      `/communities/${encodeURIComponent(uid)}/subscribers?${postPageQuery(cursor, limit)}`,
      { cache: "no-store" },
    ),
  communityTopics: (uid: string) =>
    request<CommunityTopicsResponse>("GET", `/communities/${encodeURIComponent(uid)}/topics`, { cache: "no-store" }),
  addCommunityTopic: (uid: string, name: string) =>
    request<CommunityTopic>("POST", `/communities/${encodeURIComponent(uid)}/topics`, { body: { name } }),
  deleteCommunityTopic: (uid: string, topicUid: string) =>
    request<null>("DELETE", `/communities/${encodeURIComponent(uid)}/topics/${encodeURIComponent(topicUid)}`),
  setCommunityAdmin: (uid: string, profileUid: string, grant: boolean) =>
    request<unknown>(grant ? "POST" : "DELETE", `/communities/${encodeURIComponent(uid)}/admins`, {
      body: { profile_uid: profileUid },
    }),
  communityAdmins: (uid: string, cursor: string, limit: number = 20) =>
    request<CommunityAdminsResponse>(
      "GET",
      `/communities/${encodeURIComponent(uid)}/admins?${postPageQuery(cursor, limit)}`,
      { cache: "no-store" },
    ),
  communityPosts: (uid: string, cursor: string, limit: number) => {
    const params = postPageQuery(cursor, limit);
    params.set("community_uid", uid);
    return request<FeedResponse>("GET", `/community-posts/list?${params}`);
  },
  suggestCommunityPost: (communityUid: string, text: string, attachments: string[] = []) =>
    request<Post>("POST", "/community-posts/suggestions", {
      body: { community_uid: communityUid, post_text: text, attachment_uids: attachments },
    }),
  communitySuggestions: (uid: string, cursor: string, limit: number) => {
    const params = postPageQuery(cursor, limit);
    params.set("community_uid", uid);
    return request<FeedResponse>("GET", `/community-posts/suggestions?${params}`, { cache: "no-store" });
  },
  approveCommunitySuggestion: (communityUid: string, postUid: string) => {
    const params = new URLSearchParams({ community_uid: communityUid, post_uid: postUid });
    return request<Post>("PATCH", `/community-posts/suggestions/approve?${params}`);
  },
  rejectCommunitySuggestion: (communityUid: string, postUid: string) => {
    const params = new URLSearchParams({ community_uid: communityUid, post_uid: postUid });
    return request<unknown>("DELETE", `/community-posts/suggestions/reject?${params}`);
  },
  repost: (postUid: string) =>
    request<RepostResponse>("POST", "/posts/repost", { body: { repost_from: postUid } }),
  removeRepost: (postUid: string) => {
    const params = new URLSearchParams({ repost_from: postUid });
    return request<RemoveRepostResponse>("DELETE", `/posts/repost?${params}`);
  },
  saveCommunityPost: (communityUid: string, text: string, postUid?: string, attachments: string[] = []) =>
    request<Post>(postUid ? "PATCH" : "POST", postUid ? "/community-posts/update" : "/community-posts/create", {
      body: { community_uid: communityUid, post_uid: postUid, post_text: text, attachment_uids: attachments },
    }),
  deleteCommunityPost: (communityUid: string, postUid: string) => {
    const params = new URLSearchParams({ community_uid: communityUid, post_uid: postUid });
    return request<unknown>("DELETE", `/community-posts/delete?${params}`);
  },
  updateProfile: async (fields: ProfileUpdate): Promise<ApiResult<Profile>> => {
    const names = Object.keys(fields);
    if (names.length && names.every((name) => ["city", "education", "workplace"].includes(name))) {
      const current = await request<Session>("GET", "/auth/me", { cache: "no-store" });
      if (current.status !== 200 || !isSession(current.data)) {
        return { status: current.status, data: null };
      }
      fields = { ...fields, bio: current.data.profile.bio ?? "" };
    }
    return request<Profile>("PATCH", "/profile/update", { body: fields });
  },
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append("avatar", file);
    return request<Avatar>("POST", "/profile/avatar", { body: form });
  },
  requestEmailChange: (email: string) =>
    request<{ message: string }>("POST", "/auth/email/change", {
      body: { email },
    }),
  requestRegisterCode: (email: string) =>
    request<{ message: string }>("POST", "/auth/register/email/send/code", {
      body: { email, privacy_policy_allowed: true },
    }),
  registerByEmail: (email: string, code: string) =>
    request<Session>("POST", "/auth/register/email/code", {
      body: { email, code },
    }),
  requestLoginCode: (email: string) =>
    request<{ message: string }>("POST", "/auth/login/email/send/code", {
      body: { email },
    }),
  loginByCode: (email: string, code: string) =>
    request<Session>("POST", "/auth/login/email/code", {
      body: { email, code },
    }),
  confirmEmail: (email: string, code: string) =>
    request<Profile>("POST", "/auth/email/confirm", {
      body: { email, code },
    }),
  profileByUid: (profileUid: string) =>
    request<Profile>(
      "GET",
      `/profiles/find?uid=${encodeURIComponent(profileUid)}`,
    ),
  profileInterests: (profileUid: string) =>
    request<ProfileInterestsResponse>(
      "GET",
      `/profiles/${encodeURIComponent(profileUid)}/interests`,
      { cache: "no-store" },
    ),
  addProfileInterest: (name: string) =>
    request<ProfileInterest>("POST", "/profile/interests", { body: { name } }),
  deleteProfileInterest: (interestUid: string) =>
    request<null>("DELETE", `/profile/interests/${encodeURIComponent(interestUid)}`),
  userPosts: (profileUid: string, cursor: string, limit: number) =>
    request<UserPostsResponse>(
      "GET",
      `/posts/user?${postPageQuery(cursor, limit, profileUid)}`,
    ),
  postsRuntime: (signal: AbortSignal) =>
    request<{
      max_text_length: number;
      likes_enabled: boolean;
      [key: string]: unknown;
      "frontend.settings"?: boolean;
      "frontend.snow_enabled"?: boolean;
    }>(
      "GET", "/posts/runtime", { cache: "no-store", signal },
    ),
  createPost: (text: string, attachments: string[] = []) =>
    request<Post>("POST", "/posts/create", { body: { post_text: text, attachment_uids: attachments } }),
  updatePost: (postUid: string, text: string, attachments: string[] = []) =>
    request<Post>("PATCH", "/posts/update", {
      body: { post_uid: postUid, post_text: text, attachment_uids: attachments },
    }),
  deletePost: (postUid: string) =>
    request<null>(
      "DELETE",
      `/posts/delete?post_uid=${encodeURIComponent(postUid)}`,
    ),
  postComments: (postUid: string, cursor = "") =>
    request<PostCommentsResponse>("GET", `/posts/${encodeURIComponent(postUid)}/comments?${postPageQuery(cursor, 20)}`, { cache: "no-store" }),
  createPostComment: (postUid: string, text: string, attachments: string[] = []) =>
    request<null>("POST", `/posts/${encodeURIComponent(postUid)}/comments`, { body: { text, attachment_uids: attachments } }),
  likePost: (postUid: string) =>
    request<unknown>("PUT", `/posts/${encodeURIComponent(postUid)}/like`),
  unlikePost: (postUid: string) =>
    request<unknown>("DELETE", `/posts/${encodeURIComponent(postUid)}/like`),
  avatars: () => request<{ avatars: Avatar[] }>("GET", "/profile/avatars", { cache: "no-store" }),
  friends: (cursor: string) =>
    request<RelationshipsResponse>(
      "GET",
      `/relationships/list?relationships_status=accepted&relationships_type=${FRIENDSHIP}&${postPageQuery(cursor, 10)}`,
    ),
  pendingRelationships: (cursor: string) =>
    request<RelationshipsResponse>(
      "GET",
      `/relationships/list?relationships_status=request&relationships_type=${FRIENDSHIP}&${postPageQuery(cursor, 10)}`,
    ),
  incomingRequests: (cursor: string) =>
    request<RelationshipsResponse>(
      "GET",
      `/relationships/requests?relationships_type=${FRIENDSHIP}&${postPageQuery(cursor, 10)}`,
    ),
  suggestions: () =>
    request<SuggestionsResponse>("GET", "/relationships/suggestions"),
  addFriend: (profileUid: string) =>
    request<Relationship>("POST", "/relationships/create", {
      body: { profile_uid_slave: profileUid, relationships_type: FRIENDSHIP },
    }),
  acceptFriend: (profileUid: string) =>
    request<Relationship>("PATCH", "/relationships/accept", {
      body: { profile_uid: profileUid, relationships_type: FRIENDSHIP },
    }),
  removeFriend: (profileUid: string) =>
    request<Relationship>("DELETE", "/relationships/cancle", {
      body: { profile_uid: profileUid, relationships_type: FRIENDSHIP },
    }),
  deleteAvatar: (avatarUid: string) =>
    request<unknown>("DELETE", `/profile/avatars/${encodeURIComponent(avatarUid)}`),
  chats: (cursor: string) =>
    request<ChatsResponse>(
      "GET",
      cursor ? `/chats/list?cursor=${encodeURIComponent(cursor)}` : "/chats/list",
      { csrf: true },
    ),
  chatDetail: (chatUid: string) =>
    request<Chat>("GET", `/chats/detail?chat_uid=${encodeURIComponent(chatUid)}`, { csrf: true }),
  chatMessages: (chatUid: string, cursor: string) => {
    const params = new URLSearchParams({ chat_uid: chatUid });
    if (cursor) {
      params.set("cursor", cursor);
    }
    return request<MessagesResponse>("GET", `/chats/messages?${params}`, {
      csrf: true,
    });
  },
  createChat: (profileUid: string) =>
    request<Chat>("POST", "/chats/create", {
      body: { profile_uid: profileUid },
    }),
  mediaUrl: (path: string) => `${path}`,
};
