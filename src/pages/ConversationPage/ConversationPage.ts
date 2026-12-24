import { actions } from "../../modules/safety";
import { mountWeekly } from "../../components/Weekly";
import { filePicker, bindFilePicker, clearFiles } from "../../modules/filePicker";
import { attachmentsTemplate, uploadAttachments } from "../../modules/attachments";
import sendIcon from "./icons/send.svg";
import { api } from "../../modules/api";
import type { Chat, ChatMessage, StickerPack } from "../../modules/api";
import type { Router, RouteParams } from "@nexly/router";
import { user } from "../../modules/user";
import { chatSocket } from "../../modules/chatSocket";
import type { ChatEvent, SendResult } from "../../modules/chatSocket";
import {
  bookmark, isSaved, chatActivity,
  chatPartner,
  loadAllChats,
  partnerView,
  recentChats,
} from "../../modules/chats";
import { avatarTemplate } from "../../modules/avatar";
import { escapeHtml, formatDate, nextCursor } from "@nexly/utils";
import { AppLayout } from "../../components/AppLayout/AppLayout";

const MESSAGES = {
  loading: "Загружаем вашу переписку",
  empty: "Ваша история общения начинается сейчас!",
  error: "Не удалось загрузить переписку",
};

const ERRORS = {
  empty: "Напишите что-то в этот чат",
  offline: "Нет связи с сервером. Попробуйте ещё раз.",
  unconfirmed:
    "Сервер не подтвердил отправку. Проверьте историю перед повторной отправкой",
  failed: "Не удалось отправить сообщение",
};

const OFFLINE_CODES = new Set(["connection_lost", "stopped"]);
const drafts = new Map<string, string>();
user.onChange(() => drafts.clear());
const DELETED = "Сообщение удалено";
const MAX_LENGTH = 256;
const LOAD_OLDER_OFFSET = 80;
const STICK_TO_BOTTOM = 120;
const CHAT_UID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Пузырь сообщения: свои справа, чужие слева, удалённые — серым курсивом. Текст экранируется.
 * @param message Сообщение.
 * @param myUid UUID текущего пользователя.
 * @param parent Сообщение, на которое ответили.
 * @param saved Открыто ли Избранное.
 * @returns Разметка сообщения.
 */
function messageTemplate(message: ChatMessage, myUid: string, parent?: ChatMessage, saved = false): string {
  const post = message.saved_post;
  const mine = message.author_uid === myUid ? " conversation__message_mine" : "";
  const hasContent = Boolean(message.sticker || message.attachments?.length);
  const text = message.message_text === null
    ? (hasContent ? "" : `<p class="conversation__text conversation__text_deleted">${DELETED}</p>`)
    : `<p class="conversation__text">${escapeHtml(message.message_text)}</p>`;
  const editableText = message.author_uid === myUid && !post && !message.repost_from ? message.message_text ?? "" : "";
  return `
    <li class="conversation__message${mine}" data-uid="${escapeHtml(message.uid)}">
      <div class="conversation__message-main">
        <div class="conversation__message-content">
          ${message.reply_from || message.repost_from ? `
            <blockquote class="conversation__quote">${escapeHtml(parent?.sticker ? "Стикер" : parent?.attachments?.length ? "Вложение" : parent?.message_text ?? "Исходное сообщение недоступно")}</blockquote>
          ` : ""}
          ${text}
          ${attachmentsTemplate(message.attachments)}
          ${message.sticker ? `<img class="conversation__sticker" src="${escapeHtml(message.sticker.image_url)}" alt="${escapeHtml(message.sticker.description || "Стикер")}" loading="lazy">` : ""}
          ${post ? `<blockquote class="conversation__quote"><a data-link href="${post.community?"/communities/"+encodeURIComponent(post.community):"/profile/"+encodeURIComponent(post.profile ?? "")}">К автору публикации</a><p class="conversation__text">${escapeHtml(post.text)}</p>${attachmentsTemplate(post.files)}</blockquote>` : ""}
        </div>
        ${actions(message.author_uid, saved ? "note" : "message", message.uid, editableText)}
      </div>
      <div class="conversation__message-meta">
        ${message.message_text !== null || hasContent ? '<button class="conversation__reply" type="button" data-action="reply">Ответить</button>' : ""}
        <time class="conversation__date" datetime="${escapeHtml(message.created_at)}">${formatDate(message.created_at)}</time>
      </div>
    </li>
  `;
}

/**
 * Аватарка чата в левой колонке. Текущий чат обведён и помечен aria-current.
 * @param chat Чат.
 * @param myUid UUID текущего пользователя.
 * @param currentUid UUID открытого чата.
 * @returns Разметка пункта.
 */
function railTemplate(chat: Chat, myUid: string, currentUid: string): string {
  const { name, avatarPath } = partnerView(chatPartner(chat, myUid));
  const isCurrent = chat.uid === currentUid;
  const current = isCurrent ? ' aria-current="page"' : "";
  const modifier = isCurrent ? " conversation__chat_current" : "";
  return `
    <li class="conversation__rail-item">
      <a class="conversation__chat${modifier}" href="/chats/${encodeURIComponent(chat.uid)}" data-link draggable="false" title="${escapeHtml(name)}" aria-label="${escapeHtml(name)}"${current}>
        ${isSaved(chat) ? bookmark : avatarTemplate("conversation", name, avatarPath)}
      </a>
    </li>
  `;
}

const TEMPLATE = `
  <section class="conversation">
    <nav class="conversation__rail" aria-label="Чаты">
      <ul class="conversation__chats"></ul>
    </nav>
    <div class="conversation__panel">
      <header class="conversation__header conversation__header_hidden"></header>
      <div class="conversation__messages" role="log" aria-live="polite">
        <ol class="conversation__list"></ol>
        <p class="conversation__notice conversation__notice_loading">${MESSAGES.loading}</p>
        <button class="conversation__retry" type="button" hidden>Повторить загрузку</button>
      </div>
      <div class="conversation__reply-draft" hidden>
        <p></p>
        <button type="button" aria-label="Отменить ответ">×</button>
      </div>
      <form class="conversation__form" novalidate>
        <textarea class="conversation__input" name="message" rows="1" maxlength="${MAX_LENGTH}" placeholder="Введите текст сообщения" aria-label="Сообщение"></textarea>
        <button class="conversation__stickers-toggle" type="button" aria-expanded="false" aria-controls="conversation-stickers">Стикеры</button>
        <button class="conversation__send" type="submit" aria-label="Отправить">
          <img class="conversation__send-icon" src="${sendIcon}" width="21" height="21" alt="" draggable="false">
        </button>
        ${filePicker}
      </form>
      <p class="conversation__error" role="alert"></p>
      <section class="conversation__stickers" id="conversation-stickers" hidden aria-label="Стикеры">
        <p class="conversation__stickers-status" role="status"></p>
        <div class="conversation__sticker-packs"></div>
      </section>
    </div>
  </section>
`;

/**
 * Страница диалога /chats/:id: чаты слева, переписка, поле ввода. История подгружается при прокрутке вверх, новые сообщения приходят и отправляются через сокет.
 */
export class ConversationPage {
  #parent: HTMLElement;
  #stopWeekly?: () => void;
  #router: Router;
  #chatUid: string;
  #saved = false;
  #restricted = "";
  #accessTimer = 0;
  #root!: HTMLElement;
  #rail!: HTMLElement;
  #railItems = new Map<string, {markup: string; element: HTMLElement}>();
  #chatRequest = 0;
  #historyRequest = 0;
  #recovering = false;
  #pendingEdits = new Map<string, Extract<ChatEvent, {type: "message_updated"}>["message"]>();
  #deleted = new Set<string>();
  #header!: HTMLElement;
  #scroller!: HTMLElement;
  #list!: HTMLElement;
  #notice!: HTMLElement;
  #form!: HTMLFormElement;
  #input!: HTMLTextAreaElement;
  #send!: HTMLButtonElement;
  #error!: HTMLElement;
  #retry!: HTMLButtonElement;
  #replyDraft!: HTMLElement;
  #replyTo?: ChatMessage;
  #parents = new Map<string, ChatMessage>();
  #chats: Chat[] = [];
  #currentChat?: Chat;
  #messages = new Map<string, ChatMessage>();
  #cursor = "";
  #seenCursors = new Set<string>();
  #hasMore = false;
  #isLoading = false;
  #isStarted = false;
  #isFailed = false;
  #unsubscribe: (() => void) | null = null;
  #isDestroyed = false;

  /**
   * @param parent Контейнер страницы.
   * @param router Роутер для перехода на /login.
   * @param params Параметры пути, id — UUID чата.
   */
  constructor(parent: HTMLElement, router: Router, params: RouteParams) {
    this.#parent = parent;
    this.#router = router;
    this.#chatUid = params.id.toLowerCase();
  }

  /**
   * Рисует диалог, загружает чаты и последние сообщения, подписывается на сокет.
   */
  render(): void {
    const main = new AppLayout(this.#parent, this.#router, "messages").render();
    if (!CHAT_UID.test(this.#chatUid)) {
      this.#router.navigate("/chats", true);
      return;
    }
    main.insertAdjacentHTML("beforeend", TEMPLATE);
    const root = main.lastElementChild as HTMLElement;
    const find = <T extends Element>(selector: string) =>
      root.querySelector(selector) as T;
    this.#root = root;
    this.#rail = find(".conversation__chats");
    this.#rail.addEventListener("click", (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
        return;
      }
      const link = event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('.conversation__chat[aria-current="page"]')
        : null;
      if (link) {
        event.preventDefault();
      }
    });
    this.#header = find(".conversation__header");
    this.#scroller = find(".conversation__messages");
    this.#list = find(".conversation__list");
    this.#notice = find(".conversation__notice");
    this.#form = find(".conversation__form");
    bindFilePicker(this.#form);
    this.#input = find(".conversation__input");
    this.#input.value = drafts.get(this.#chatUid) ?? "";
    if (this.#input.value) {this.#fitInput();}
    this.#send = find(".conversation__send");
    this.#error = find(".conversation__error");
    this.#retry = find(".conversation__retry");
    this.#replyDraft = find(".conversation__reply-draft");
    this.#setFormDisabled(true);
    this.#retry.addEventListener("click", () => {
      if (this.#recovering) {
        void this.#recover();
        return;
      }
      this.#isFailed = false;
      this.#retry.hidden = true;
      this.#showNotice(MESSAGES.loading);
      void this.#loadOlder();
    });
    this.#replyDraft.querySelector("button")?.addEventListener("click", () => this.#setReply());
    this.#list.addEventListener("click", (event) => {
      const target = (event.target as Element).closest('[data-action="reply"]');
      const uid = target?.closest<HTMLElement>("[data-uid]")?.dataset.uid;
      const message = uid ? this.#messages.get(uid) : undefined;
      if (message && !this.#send.disabled) {
        this.#setReply(message);
        this.#input.focus();
      }
    });

    root.addEventListener(
      "error",
      (event) => {
        const target = event.target as Element;
        if (target.classList.contains("conversation__avatar-image")) {
          target.remove();
        }
      },
      true,
    );
    const panel = find<HTMLElement>(".conversation__stickers");
    const toggle = find<HTMLButtonElement>(".conversation__stickers-toggle");
    toggle.addEventListener("click", () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute("aria-expanded", String(!panel.hidden));
      if (!panel.hidden) {void this.#loadStickerPacks();}
    });
    panel.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-sticker],button[data-pack]");
      if (!button) {return;}
      if (button.dataset.sticker) {void this.#sendSticker(button.dataset.sticker);}
      if (button.dataset.pack) {void this.#changeStickerPack(button.dataset.pack, button.dataset.installed !== "true");}
    });
    this.#form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.#submit();
    });
    this.#input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        this.#form.requestSubmit();
      }
    });
    this.#input.addEventListener("input", () => {
      if (this.#input.value) {drafts.set(this.#chatUid, this.#input.value);}
      else {drafts.delete(this.#chatUid);}
      this.#setError("");
      this.#fitInput();
    });
    this.#scroller.addEventListener("scroll", () => {
      if (this.#scroller.scrollTop < LOAD_OLDER_OFFSET) {
        this.#loadOlder();
      }
    });

    this.#stopWeekly = mountWeekly(this.#parent, "chat", this.#chatUid);
    this.#unsubscribe = chatSocket.onEvent((event) => this.#onEvent(event));
    chatSocket.refresh([this.#chatUid]);
    const chats = recentChats(this.#chatUid);
    if (chats) {
      this.#chats = chats;
      this.#renderRail();
      this.#renderHeader();
    } else {
      void this.#loadChats();
    }
    this.#accessTimer=window.setInterval(()=>{if(!document.hidden && !this.#saved){void this.#checkAccess();}},15000);
    this.#loadOlder();
  }

  /**
   * Отписывается от сокета и игнорирует ответы после ухода со страницы.
   */
  destroy(): void {
    window.clearInterval(this.#accessTimer);
    this.#stopWeekly?.();
    this.#isDestroyed = true;
    this.#unsubscribe?.();
  }

  /**
   * Забывает пользователя и ведёт на вход: сессия кончилась.
   */
  #goToLogin(): void {
    user.clear();
    this.#router.navigate("/login");
  }

  /**
   * UUID текущего пользователя.
   * @returns UUID или пустая строка, если сессии уже нет.
   */
  get #myUid(): string {
    return user.profile?.uid ?? "";
  }

  /**
   * Загружает все чаты для левой колонки и шапки собеседника.
   */
  async #loadChats(): Promise<void> {
    const request = ++this.#chatRequest;
    const { status, data } = await loadAllChats();
    if (this.#isDestroyed || request !== this.#chatRequest) {
      return;
    }
    if (status === 401) {
      this.#goToLogin();
      return;
    }
    if (status !== 200 || !data) {return;}
    this.#chats = data;
    this.#renderRail();
    this.#renderHeader();
    if (!data.some((chat) => chat.uid === this.#chatUid)) {
      const detail = await api.chatDetail(this.#chatUid);
      if (this.#isDestroyed || request !== this.#chatRequest) {return;}
      if (detail.status === 401) {this.#goToLogin();return;}
      if (detail.status === 200 && detail.data?.uid === this.#chatUid) {
        this.#currentChat = detail.data;
        this.#renderHeader();
      }
    }
  }

  /**
   * Перерисовывает левую колонку, свежие чаты сверху.
   */
  #renderRail(): void {
    this.#chats.sort((a, b) => chatActivity(b) - chatActivity(a));
    const active = new Set(this.#chats.map(chat => chat.uid));
    for (const [uid, item] of this.#railItems) {
      if (!active.has(uid)) {
        item.element.remove();
        this.#railItems.delete(uid);
      }
    }
    let position = this.#rail.firstElementChild;
    for (const chat of this.#chats) {
      const markup = railTemplate(chat, this.#myUid, this.#chatUid);
      let item = this.#railItems.get(chat.uid);
      if (!item || item.markup !== markup) {
        const template = document.createElement("template");
        template.innerHTML = markup;
        const element = template.content.firstElementChild as HTMLElement;
        if (item?.element === position) {position = position.nextElementSibling;}
        item?.element.remove();
        item = {markup, element};
        this.#railItems.set(chat.uid, item);
      }
      if (item.element !== position) {this.#rail.insertBefore(item.element, position);}
      position = item.element.nextElementSibling;
    }
  }

  /**
   * Показывает в шапке собеседника со ссылкой на его страницу. В чате с собой ссылка ведёт в свой профиль.
   */
  async #checkAccess(): Promise<void> {
    const chat=this.#chats.find(c=>c.uid===this.#chatUid) ?? this.#currentChat;
    const person=chat?.participants?.[0];
    if(!person || this.#saved){return;}
    const res=await api.profileByUid(person.uid);
    if(this.#isDestroyed || res.status!==200 || !res.data){return;}
    const state=res.data;
    if(Boolean(state.interaction_disabled)!==Boolean(person.interaction_disabled)||Boolean(state.blocked_by_me)!==Boolean(person.blocked_by_me)){
      Object.assign(person,{profile_name:state.profile_name,surname:state.surname,patronymic:state.patronymic});
      person.interaction_disabled=state.interaction_disabled;
      person.blocked_by_me=state.blocked_by_me;
      this.#renderRail();
      this.#renderHeader();
    }
  }

  #renderHeader(): void {
    const chat = this.#chats.find((item) => item.uid === this.#chatUid) ?? this.#currentChat;
    if (!chat) {
      return;
    }
    const wasSaved = this.#saved;
    this.#saved=isSaved(chat);
    const person=chat.participants?.[0];
    this.#restricted=person?.blocked_by_me?"Вы заблокировали этого пользователя":person?.interaction_disabled?"Отправка сообщений недоступна":"";
    this.#form.inert=Boolean(this.#restricted);
    if(this.#restricted || this.#error.textContent?.includes("недоступна") || this.#error.textContent?.includes("заблокировали")){
      this.#setFormDisabled(Boolean(this.#restricted));
      this.#setError(this.#restricted);
    }
    if (wasSaved !== this.#saved && this.#messages.size) {this.#renderMessages();}
    const partner = chatPartner(chat, this.#myUid);
    const { name, avatarPath } = partnerView(partner);
    const href =
      !partner || partner.uid === this.#myUid
        ? "/profile"
        : `/profile/${encodeURIComponent(partner.uid)}`;
    this.#header.innerHTML = `
      <a class="conversation__back" href="/chats" data-link aria-label="Все чаты" title="Все чаты">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </a>
      <a class="conversation__person" href="${href}" data-link draggable="false">
        ${this.#saved ? bookmark : avatarTemplate("conversation", name, avatarPath)}
        <span class="conversation__name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
      </a>
      ${actions(partner?.uid)}
    `;
    this.#header.classList.remove("conversation__header_hidden");
  }

  /**
   * Загружает очередную страницу истории. Первая страница прокручивает в самый низ, следующие сохраняют позицию, чтобы текст не прыгал. Если окно ещё не заполнено, подгружает дальше.
   */
  async #loadOlder(): Promise<void> {
    const isFirst = !this.#isStarted;
    if (this.#recovering || this.#isLoading || this.#isFailed || (!isFirst && !this.#hasMore)) {
      return;
    }
    this.#isLoading = true;
    const request = ++this.#historyRequest;
    const response = await api.chatMessages(this.#chatUid, this.#cursor);
    if (this.#isDestroyed || request !== this.#historyRequest) {
      return;
    }
    this.#isLoading = false;
    if (response.status === 401) {
      this.#goToLogin();
      return;
    }
    if (response.status !== 200 || !response.data?.messages) {
      if (response.status === 403 || response.status === 404) {
        this.#router.navigate("/chats", true);
        return;
      }
      this.#isFailed = true;
      this.#showNotice(response.status === 0 ? ERRORS.offline : MESSAGES.error);
      this.#retry.hidden = false;
      if (isFirst) {
        this.#setFormDisabled(true);
      }
      return;
    }
    this.#isStarted = true;
    if (isFirst) {
      this.#setFormDisabled(false);
    }
    for (const parent of response.data.parents ?? []) {
      this.#parents.set(parent.uid, parent);
    }
    this.#seenCursors.add(this.#cursor);
    const next = nextCursor(this.#cursor, response.data, this.#seenCursors);
    this.#cursor = next.cursor;
    this.#hasMore = next.hasMore;
    const oldHeight = this.#scroller.scrollHeight;
    const oldTop = this.#scroller.scrollTop;
    const older = [...response.data.messages]
      .filter(message => !this.#deleted.has(message.uid))
      .reverse()
      .map((message) => [message.uid, message] as const);
    this.#messages = new Map([...older, ...this.#messages]);
    this.#renderMessages();
    if (isFirst) {
      this.#scrollToBottom();
    } else {
      this.#scroller.scrollTop =
        oldTop + this.#scroller.scrollHeight - oldHeight;
    }
    if (this.#hasMore && this.#scroller.scrollTop < LOAD_OLDER_OFFSET) {
      this.#loadOlder();
    }
  }

  /** Читает историю с конца до границы, зафиксированной до новых событий сокета. */
  async #recover(): Promise<void> {
    this.#retry.hidden = true;
    this.#isFailed = false;
    this.#isLoading = false;
    if (!this.#isStarted) {
      await this.#loadOlder();
      return;
    }
    const request = ++this.#historyRequest;
    this.#recovering = true;
    this.#pendingEdits.clear();
    const known = new Set(this.#messages.keys());
    const oldest = known.values().next().value;
    const since = oldest && this.#messages.get(oldest)?.created_at;
    const history: ChatMessage[] = [];
    const parents = new Map<string, ChatMessage>();
    const seen = new Set<string>();
    let cursor = "";
    while (true) {
      const {status, data} = await api.chatMessages(this.#chatUid, cursor);
      if (this.#isDestroyed || request !== this.#historyRequest) {return;}
      if (status === 401) {this.#goToLogin(); return;}
      if (status === 403 || status === 404) {this.#router.navigate("/chats", true); return;}
      if (status !== 200 || !data?.messages) {
        this.#showNotice(status === 0 ? ERRORS.offline : MESSAGES.error);
        this.#retry.hidden = false;
        return;
      }
      for (const parent of data.parents ?? []) {parents.set(parent.uid, parent);}
      history.push(...data.messages);
      seen.add(cursor);
      const next = nextCursor(cursor, data, seen);
      if (data.has_more && !next.hasMore) {
        this.#showNotice(MESSAGES.error);
        this.#retry.hidden = false;
        return;
      }
      // Самое старое открытое сообщение могли удалить за время обрыва.
      const reachedStart = data.messages.some(message =>
        message.uid === oldest || (since && Date.parse(message.created_at) < Date.parse(since)),
      );
      if (!next.hasMore || reachedStart) {
        this.#cursor = next.cursor;
        this.#hasMore = next.hasMore;
        this.#seenCursors = seen;
        break;
      }
      cursor = next.cursor;
    }
    this.#recovering = false;
    this.#mergeHistory(history, parents, known);
  }

  #mergeHistory(history: ChatMessage[], parents: Map<string, ChatMessage>, known: Set<string>): void {
    const {scrollHeight, scrollTop, clientHeight} = this.#scroller;
    const previous = this.#messages;
    const markup = new Map([...previous].map(([uid, message]) => [uid, this.#markup(message)]));
    const nodes = new Map([...this.#list.children].map(node => [(node as HTMLElement).dataset.uid, node]));
    const anchor = [...nodes.values()].find(node => node.getBoundingClientRect().bottom > this.#scroller.getBoundingClientRect().top);
    const anchorTop = anchor?.getBoundingClientRect().top;
    this.#messages = new Map();
    this.#parents = parents;
    for (const message of history.reverse()) {
      if (!this.#deleted.has(message.uid)) {this.#messages.set(message.uid, message);}
    }
    // События после снимка сервера могут отсутствовать в HTTP-ответе.
    for (const [uid, message] of previous) {
      if (!known.has(uid) && !this.#messages.has(uid)) {this.#messages.set(uid, message);}
    }
    for (const uid of this.#deleted) {this.#parents.delete(uid);}
    for (const [uid, edit] of this.#pendingEdits) {
      const message = this.#messages.get(uid) ?? this.#parents.get(uid);
      if (message && (!message.updated_at || message.updated_at <= edit.updated_at)) {Object.assign(message, edit);}
    }
    this.#pendingEdits.clear();
    if (this.#replyTo) {this.#setReply(this.#messages.get(this.#replyTo.uid));}
    for (const [uid, node] of nodes) {
      if (!uid || !this.#messages.has(uid)) {node.remove();}
    }
    let position = this.#list.firstElementChild;
    for (const [uid, message] of this.#messages) {
      const html = this.#markup(message);
      let node = nodes.get(uid);
      if (!node || markup.get(uid) !== html) {
        const template = document.createElement("template");
        template.innerHTML = html;
        const replacement = template.content.firstElementChild!;
        if (node === position) {position = replacement;}
        node?.replaceWith(replacement);
        node = replacement;
      }
      if (position !== node) {this.#list.insertBefore(node, position);}
      position = node.nextElementSibling;
    }
    this.#showNotice(this.#messages.size ? "" : MESSAGES.empty);
    if (scrollHeight - scrollTop - clientHeight < STICK_TO_BOTTOM) {this.#scrollToBottom();}
    else if (anchor?.isConnected && anchorTop !== undefined) {
      this.#scroller.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    } else {this.#scroller.scrollTop = scrollTop;}
  }

  #markup(message: ChatMessage): string {
    const uid = message.reply_from ?? message.repost_from;
    return messageTemplate(message, this.#myUid, uid ? this.#messages.get(uid) ?? this.#parents.get(uid) : undefined, this.#saved);
  }

  /**
   * Перерисовывает переписку от старых сообщений к новым и показывает подсказку для пустого диалога.
   */
  #renderMessages(): void {
    const messages = [...this.#messages.values()];
    this.#list.innerHTML = messages.map(message => this.#markup(message)).join("");
    this.#showNotice(messages.length ? "" : MESSAGES.empty);
  }

  /**
   * Показывает или прячет сообщение посреди переписки: загрузка, пусто, ошибка.
   * @param text Текст или пустая строка.
   */
  #showNotice(text: string): void {
    this.#notice.classList.remove("conversation__notice_loading");
    this.#notice.textContent = text;
    this.#root.classList.toggle("conversation_noticed", Boolean(text));
  }

  /**
   * Прокручивает переписку к последнему сообщению.
   */
  #scrollToBottom(): void {
    this.#scroller.scrollTop = this.#scroller.scrollHeight;
  }

  /**
   * Добавляет сообщение без дублей. Прокручивает вниз, если это своё сообщение или пользователь и так был внизу, — иначе не мешает читать историю.
   * @param message Сообщение.
   */
  #addMessage(message: ChatMessage): void {
    if (this.#messages.has(message.uid) || this.#deleted.has(message.uid)) {
      return;
    }
    const distance =
      this.#scroller.scrollHeight -
      this.#scroller.scrollTop -
      this.#scroller.clientHeight;
    this.#messages.set(message.uid, message);
    const parentUid = message.reply_from ?? message.repost_from;
    const parent = parentUid ? this.#messages.get(parentUid) ?? this.#parents.get(parentUid) : undefined;
    this.#list.insertAdjacentHTML("beforeend", messageTemplate(message, this.#myUid, parent, this.#saved));
    this.#showNotice("");
    if (distance < STICK_TO_BOTTOM || message.author_uid === this.#myUid) {
      this.#scrollToBottom();
    }
  }

  /**
   * Новое сообщение: в открытый чат — добавляется в переписку, в любой — поднимает чат в левой колонке. Неизвестный чат перезагружает колонку.
   * @param event Событие сокета.
   */
  #onEvent(event: ChatEvent): void {
    if (event.type === "subscribed") {
      void this.#loadChats();
      void this.#recover();
      return;
    }
    if (event.type === "message_deleted") {
      if (event.chat_uid === this.#chatUid) {
        this.#deleted.add(event.message.uid);
        const changed = this.#messages.delete(event.message.uid);
        const parentChanged = this.#parents.delete(event.message.uid);
        if (this.#replyTo?.uid === event.message.uid) { this.#setReply(); }
        if (changed || parentChanged) { this.#renderMessages(); }
      }
      const chat = this.#chats.find((item) => item.uid === event.chat_uid);
      if (chat?.last_message?.uid === event.message.uid) { void this.#loadChats(); }
      return;
    }
    if (event.type === "message_updated") {
      if (this.#recovering && event.chat_uid === this.#chatUid) {
        this.#pendingEdits.set(event.message.uid, event.message);
      }
      const message = this.#messages.get(event.message.uid) ?? this.#parents.get(event.message.uid);
      if (event.chat_uid === this.#chatUid && message && (!message.updated_at || message.updated_at <= event.message.updated_at)) {
        message.message_text = event.message.message_text;
        message.updated_at = event.message.updated_at;
        this.#renderMessages();
      }
      const chat = this.#chats.find((item) => item.uid === event.chat_uid);
      if (chat?.last_message?.uid === event.message.uid) {
        chat.last_message.message_text = event.message.message_text;
        chat.last_message.updated_at = event.message.updated_at;
      }
      return;
    }
    if (event.type !== "message") {
      return;
    }
    if (event.chat_uid === this.#chatUid) {
      this.#addMessage(event.message);
    }
    const chat = this.#chats.find((item) => item.uid === event.chat_uid);
    if (chat) {
      chat.last_message = event.message;
      this.#renderRail();
    } else {
      this.#loadChats();
    }
  }

  /**
   * Отправляет сообщение через сокет. Пустое не отправляется, пока идёт отправка, поле и кнопка заблокированы.
   */
  async #loadStickerPacks(): Promise<void> {
    const panel = this.#root.querySelector<HTMLElement>(".conversation__stickers");
    if (!panel) {return;}
    const status = panel.querySelector<HTMLElement>(".conversation__stickers-status")!;
    status.textContent = "Загрузка стикеров…";
    const response = await api.stickerPacks();
    if (this.#isDestroyed) {return;}
    if (response.status !== 200 || !response.data || !("packs" in response.data)) {
      status.textContent = "Не удалось загрузить стикерпаки.";
      return;
    }
    const packs: StickerPack[] = response.data.packs;
    status.textContent = packs.length ? "" : "Стикерпаков пока нет.";
    panel.querySelector<HTMLElement>(".conversation__sticker-packs")!.innerHTML = packs.map((pack) => `
      <section class="conversation__sticker-pack">
        <div class="conversation__sticker-heading"><strong>${escapeHtml(pack.name)}</strong>
          <button type="button" data-pack="${escapeHtml(pack.uid)}" data-installed="${pack.installed}">${pack.installed ? "Убрать" : "Добавить"}</button></div>
        ${pack.installed ? `<div class="conversation__sticker-grid">${pack.stickers.map((sticker) => `<button type="button" data-sticker="${escapeHtml(sticker.uid)}" aria-label="Отправить стикер"><img src="${escapeHtml(sticker.image_url)}" alt="${escapeHtml(sticker.description || "Стикер")}" loading="lazy"></button>`).join("")}</div>` : `<img class="conversation__sticker-cover" src="${escapeHtml(pack.cover_url)}" alt="">`}
      </section>`).join("");
  }

  async #changeStickerPack(uid: string, install: boolean): Promise<void> {
    const response = await api.setStickerPack(uid, install);
    if (response.status !== 204) {
      this.#root.querySelector<HTMLElement>(".conversation__stickers-status")!.textContent = "Не удалось изменить стикерпак.";
      return;
    }
    await this.#loadStickerPacks();
  }

  async #sendSticker(uid: string): Promise<void> {
    if (this.#send.disabled) {return;}
    this.#setError("");
    this.#setFormDisabled(true);
    const result = await chatSocket.send(this.#chatUid, "", this.#replyTo?.uid, undefined, uid);
    if (this.#isDestroyed) {return;}
    this.#setFormDisabled(false);
    if (result.ok) {
      this.#setReply();
      this.#addMessage(result.message);
    } else {
      this.#setError(OFFLINE_CODES.has(result.code) ? ERRORS.offline : ERRORS.failed);
    }
  }

  async #submit(): Promise<void> {
    if (this.#send.disabled) {
      return;
    }
    const text = this.#input.value.trim();
    const filesInput = this.#form.elements.namedItem("files") as HTMLInputElement;
    const files = Array.from(filesInput.files ?? []);
    if (!text && !files.length) {
      this.#setError(ERRORS.empty);
      this.#input.focus();
      return;
    }
    this.#setError("");
    this.#setFormDisabled(true);
    let attachments: string[];
    try { attachments = await uploadAttachments(files); }
    catch (error) { this.#setFormDisabled(false); this.#setError(error instanceof Error ? error.message : "Не удалось загрузить файлы."); return; }
    const result = await chatSocket.send(this.#chatUid, text, this.#replyTo?.uid, attachments);
    if (result.ok && drafts.get(this.#chatUid)?.trim() === text) {drafts.delete(this.#chatUid);}
    if (this.#isDestroyed) {return;}
    this.#setFormDisabled(false);
    this.#onSent(result);
  }

  /**
   * Итог отправки: успех очищает поле и показывает сообщение, ошибка остаётся под полем, текст не теряется.
   * @param result Сохранённое сообщение или код ошибки.
   */
  #onSent(result: SendResult): void {
    if (result.ok) {
      this.#setReply();
      this.#input.value = "";
      clearFiles(this.#form);
      this.#fitInput();
      this.#addMessage(result.message);
      this.#input.focus();
      return;
    }
    if (result.code === "timeout") {
      this.#setError(ERRORS.unconfirmed);
      return;
    }
    this.#setError(
      OFFLINE_CODES.has(result.code) ? ERRORS.offline : ERRORS.failed,
    );
  }

  #setReply(message?: ChatMessage): void {
    this.#replyTo = message;
    this.#replyDraft.hidden = !message;
    const preview = this.#replyDraft.querySelector("p") as HTMLElement;
    preview.textContent = message ? `Ответ на: ${message.sticker ? "Стикер" : message.attachments?.length ? "Вложение" : message.message_text ?? DELETED}` : "";
  }

  /**
   * Показывает ошибку под полем ввода и красную рамку или убирает их.
   * @param message Текст ошибки или пустая строка.
   */
  #setError(message: string): void {
    this.#error.textContent = this.#restricted || message;
    this.#form.classList.toggle("conversation__form_error", Boolean(message));
  }

  /**
   * Блокирует поле и кнопку на время отправки или насовсем, если переписку не загрузить.
   * @param isDisabled Заблокировать ли.
   */
  #setFormDisabled(isDisabled: boolean): void {
    isDisabled ||= Boolean(this.#restricted);
    this.#input.readOnly = isDisabled;
    this.#send.disabled = isDisabled;
    this.#form.querySelector("fieldset")!.disabled = isDisabled;
  }

  /**
   * Растягивает поле под текст, до max-height из стилей.
   */
  #fitInput(): void {
    this.#input.style.height = "auto";
    this.#input.style.height = `${this.#input.scrollHeight}px`;
  }
}
