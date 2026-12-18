import type { Router } from "@nexly/router";
import { avatarTemplate } from "../../modules/avatar";
import { user } from "../../modules/user";
import type { Community } from "../../modules/api";
import placeholder from "./community-placeholder.png";

/**
 * Возвращает страницу сообщества.
 * @param uid Публичный UUID сообщества.
 * @returns Путь к странице сообщества.
 */
export function communityPath(uid: string): string {
  return `/communities/${encodeURIComponent(uid)}`;
}

/**
 * Рисует аватар сообщества. Для пустого аватара используется иконка из макета.
 * @param community Имя и изображение, если сообщество уже существует.
 * @returns Разметка аватара.
 */
export function communityAvatar(community?: Pick<Community, "community_name" | "avatar_url">): string {
  return community?.avatar_url
    ? avatarTemplate("community", community.community_name, community.avatar_url)
    : `<span class="community__avatar community__avatar_default winter-avatar"><img class="community__placeholder" src="${placeholder}" alt=""></span>`;
}

/**
 * Завершает истёкшую сессию и открывает вход в Nexly.
 * @param router Роутер продукта.
 */
export function returnToLogin(router: Router): void {
  user.clear();
  router.navigate("/login");
}
