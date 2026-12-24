import { api } from "./api";
import { chatSocket } from "./chatSocket";
import type { ApiResult, Chat, ChatParticipant, ShortProfile } from "./api";
import { nextCursor } from "@nexly/utils";
import { people } from "./people";
import { displayName } from "./profileName";
import { user } from "./user";

const MAX_PAGES = 10;

/**
 * Отключает кнопку до открытия чата, если получатель ограничил сообщения.
 * @param restriction Ограничение для текущего пользователя.
 * @returns Атрибуты кнопки.
 */
export function writeAttributes(restriction: ShortProfile["message_restriction"]): string {
  if (!restriction) { return ""; }
  const reason = restriction === "friends" ? "Только для друзей" : "Пользователь отключил сообщения";
  return `disabled data-restricted title="${reason}" aria-label="Написать. ${reason}"`;
}

let cachedChats: { owner: string; expires: number; chats: Chat[] } | undefined;
let listRequest = 0;
user.onChange(() => { cachedChats = undefined; });

/**
 * Участник чата в виде короткого профиля, как в списках друзей: аватарка — строкой, а не списком.
 * @param participant Участник из ответа бэка.
 * @returns Короткий профиль.
 */
function toShortProfile(participant: ChatParticipant): ShortProfile {
  return { ...participant, avatar_urls: participant.avatar_url ?? participant.avatar_urls?.[0] ?? "" };
}

/**
 * Запоминает участников чата в кеше людей: тогда страница человека, открытая из чата, сразу знает его имя и аватарку.
 * @param chat Чат с участниками.
 */
function rememberParticipants(chat: Chat): void {
  chat.participants?.forEach((participant) => {
    const person = toShortProfile(participant);
    people.remember(person.uid, {
      name: displayName(person),
      avatarUrl: person.avatar_urls || people.get(person.uid)?.avatarUrl || "",
    });
  });
}

/**
 * Собеседник в личном чате. В чате с собой — сам пользователь.
 * @param chat Чат.
 * @param myUid UUID текущего пользователя.
 * @returns Короткий профиль собеседника или null, если бэк не прислал участников.
 */
export function chatPartner(chat: Chat, myUid: string): ShortProfile | null {
  const participants = chat.participants ?? [];
  const partner =
    participants.find((person) => person.uid !== myUid) ?? participants[0];
  return partner ? toShortProfile(partner) : null;
}

/**
 * Имя и аватарка собеседника. Аватарка — из чата, а если её там нет, из встреченных раньше постов и списков.
 * @param person Собеседник.
 * @returns Имя для показа и путь к аватарке или пустая строка.
 */
export function partnerView(person: ShortProfile | null): {
  name: string;
  avatarPath: string;
} {
  if (!person) {
    return { name: "Пользователь", avatarPath: "" };
  }
  if (person.uid === user.profile?.uid) {return {name:"Избранное",avatarPath:""};}
  const known = people.get(person.uid);
  return {
    name: displayName(person),
    avatarPath: person.avatar_urls || known?.avatarUrl || "",
  };
}

/**
 * Время последней активности чата: последнее сообщение или создание.
 * @param chat Чат.
 * @returns Момент в миллисекундах.
 */
export function chatActivity(chat: Chat): number {
  if (isSaved(chat)) {return Number.MAX_SAFE_INTEGER;}
  return new Date(chat.last_message?.created_at ?? chat.created_at).getTime();
}

/**
 * Загружает все чаты (до 10 страниц) и сортирует по последней активности. Бэк отдаёт чаты по дате создания, а показывать нужно по последнему сообщению.
 * @returns Чаты, свежие сначала, или ошибка первой неудачной страницы.
 */
export async function loadAllChats(): Promise<ApiResult<Chat[]>> {
  const owner = user.profile?.uid;
  const request = ++listRequest;
  // Сохраняем изменения, пришедшие во время загрузки страниц списка.
  const updates = new Map<string, NonNullable<Chat["last_message"]>>();
  const edits = new Map<string, Pick<NonNullable<Chat["last_message"]>, "message_text" | "updated_at">>();
  const stop = chatSocket.onEvent(event => {
    if (event.type === "message") {updates.set(event.chat_uid, event.message);}
    if (event.type === "message_updated") {edits.set(event.message.uid, event.message);}
    if (event.type === "message_deleted" && updates.get(event.chat_uid)?.uid === event.message.uid) {
      updates.delete(event.chat_uid);
    }
  });
  try {
    const result = await fetchChats();
    for (const chat of result.data ?? []) {
      const latest = updates.get(chat.uid);
      if (latest && (!chat.last_message || latest.created_at >= chat.last_message.created_at)) {
        chat.last_message = latest;
      }
      const last = chat.last_message;
      const edit = last && edits.get(last.uid);
      if (last && edit?.updated_at && (!last.updated_at || last.updated_at <= edit.updated_at)) {
        Object.assign(last, edit);
      }
    }
    result.data?.sort((a, b) => chatActivity(b) - chatActivity(a));
    if (result.data && request === listRequest && owner && owner === user.profile?.uid) {
      cachedChats = { owner, expires: Date.now() + 30_000, chats: result.data };
    }
    return result;
  } finally {
    stop();
  }
}

async function fetchChats(): Promise<ApiResult<Chat[]>> {
  const owner = user.profile?.uid;
  const chats = new Map<string, Chat>();
  const seen = new Set<string>();
  let cursor = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const { status, data } = await api.chats(cursor);
    if (status !== 200 || !data?.chats) {
      return { status, data: null };
    }
    data.chats.forEach((chat) => {
      chats.set(chat.uid, chat);
      rememberParticipants(chat);
    });
    seen.add(cursor);
    const next = nextCursor(cursor, data, seen);
    if (!next.hasMore) {
      break;
    }
    cursor = next.cursor;
  }
  if (owner && owner === user.profile?.uid && ![...chats.values()].some(isSaved)) {
    const saved = await openChat(owner);
    if (saved.data?.uid) {chats.set(saved.data.uid,saved.data);}
  }
  return { status: 200, data: [...chats.values()] };
}

/**
 * Возвращает недавно загруженный список, если в нём есть открываемый чат.
 * @param uid UUID открываемого чата.
 * @returns Список чатов или undefined.
 */
export function recentChats(uid: string): Chat[] | undefined {
  if (cachedChats && cachedChats.owner === user.profile?.uid && cachedChats.expires > Date.now() &&
      cachedChats.chats.some((chat) => chat.uid === uid)) {
    return [...cachedChats.chats];
  }
}

/**
 * Создаёт личный чат с человеком (или возвращает существующий) и просит сокет подписаться на него: бэк подписывает только при подключении.
 * @param profileUid UUID собеседника.
 * @returns Ответ бэка с чатом.
 */
export async function openChat(profileUid: string): Promise<ApiResult<Chat>> {
  const response = await api.createChat(profileUid);
  if ((response.status === 200 || response.status === 201) && response.data?.uid) {
    rememberParticipants(response.data);
    chatSocket.refresh([response.data.uid]);
  }
  return response;
}

export const isSaved = (chat: Chat): boolean =>
  Boolean(user.profile && chat.participants?.length === 1 && chat.participants[0].uid === user.profile.uid);
export const bookmark = '<svg class="saved-icon" width="44" height="44" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v16l-6-4-6 4z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/></svg>';
