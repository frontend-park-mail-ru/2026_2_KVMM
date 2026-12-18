import { api } from "./api";
import type { Attachment } from "./api";
import { escapeHtml } from "@nexly/utils";

/**
 * Загружает не более пяти файлов размером до 10 МиБ каждый.
 * @param files Выбранные файлы.
 * @returns Идентификаторы загруженных файлов.
 */
export async function uploadAttachments(files: File[]): Promise<string[]> {
  if (files.length > 5 || files.some((file) => file.size === 0 || file.size > 10 * 1024 * 1024)) {
    throw new Error("Можно прикрепить до 5 файлов, каждый размером до 10 МиБ.");
  }
  const ids: string[] = [];
  for (const file of files) {
    const result = await api.uploadAttachment(file);
    if (result.status !== 201 || !result.data || !("uid" in result.data)) {
      throw new Error(result.status === 401 ? "Войдите, чтобы прикрепить файл." : `Не удалось загрузить файл «${file.name}».`);
    }
    ids.push(result.data.uid);
  }
  return ids;
}

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp", "avif", "heic", "heif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "ogv", "mov", "m4v", "avi"]);

/**
 * Показывает изображения и видео, а также ссылки на скачивание всех вложений.
 * @param files Вложения.
 * @returns Экранированная разметка вложений.
 */
export function attachmentsTemplate(files: Attachment[] = []): string {
  return files.map((file) => {
    const url = `/api/attachments/${encodeURIComponent(file.uid)}`;
    const name = escapeHtml(file.name);
    const extension = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
    let preview = "";
    if (IMAGE_EXTENSIONS.has(extension)) {
      preview = `<img class="attachment-preview" src="${url}?preview=1" alt="${name}" loading="lazy">`;
    } else if (VIDEO_EXTENSIONS.has(extension)) {
      preview = `<video class="attachment-preview" src="${url}?preview=1#t=0.001" controls preload="metadata" playsinline></video>`;
    }
    return `<div class="attachment">${preview}<a class="attachment-link" href="${url}" download>${name}</a></div>`;
  }).join("");
}
