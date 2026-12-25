import { escapeHtml } from "@nexly/utils";

/**
 * Формирует превью фотографии или видео для поста или сообщения.
 * @param kind Тип медиа.
 * @param url Адрес файла.
 * @param label Описание изображения.
 * @param className Класс превью.
 * @returns Разметка превью.
 */
export function mediaPreview(kind: "image" | "video", url: string, label: string, className: string): string {
  const src = escapeHtml(url);
  if (kind === "image") {
    return `<button class="media-photo" type="button" data-expand aria-label="Открыть фото на весь экран">
      <img class="${className}" src="${src}" alt="${escapeHtml(label)}" loading="lazy">
    </button>`;
  }
  const videoSrc = escapeHtml(`${url.split("#", 1)[0]}#t=0.001`);
  return `<video class="${className}" src="${videoSrc}" controls preload="metadata" playsinline></video>`;
}

function openViewer(source: HTMLImageElement): void {
  const dialog = document.createElement("dialog");
  dialog.className = "media-viewer";
  dialog.setAttribute("aria-label", "Полноэкранный просмотр");
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Закрыть");
  close.textContent = "×";
  close.onclick = () => dialog.close();
  const media = source.cloneNode() as HTMLImageElement;
  media.removeAttribute("class");
  dialog.append(media, close);
  document.body.append(dialog);
  dialog.showModal();
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) { dialog.close(); }
  });
  // В браузерах без Fullscreen API диалог занимает всё окно.
  if (document.fullscreenEnabled) { void dialog.requestFullscreen().catch(() => {}); }
}

/** Подключает просмотр для динамически добавляемых постов и сообщений. */
export function watchMedia(): void {
  document.addEventListener("click", (event) => {
    const source = (event.target as Element).closest("[data-expand]")?.querySelector("img");
    if (source) { openViewer(source); }
  });
}
