import { escapeHtml } from "@nexly/utils";

interface Pack { uid: string; name: string; cover_url: string; published: boolean }
const URL = "/api/onlineconf/admin/sticker-packs";

/**
 * Подключает создание и публикацию стикерпаков.
 * @param panel Раздел административной панели.
 * @returns Функция обновления списка.
 */
export function bindStickerAdmin(panel: HTMLElement): () => void {
  const form = panel.querySelector<HTMLFormElement>("#sticker-admin-form")!;
  const input = form.elements.namedItem("stickers") as HTMLInputElement;
  const preview = panel.querySelector<HTMLElement>("#sticker-admin-preview")!;
  const status = panel.querySelector<HTMLElement>("#sticker-admin-status")!;
  const list = panel.querySelector<HTMLElement>("#sticker-admin-list")!;
  let files: File[] = [];
  let cover = 0;
  let urls: string[] = [];

  const renderFiles = (): void => {
    urls.forEach((url) => window.URL.revokeObjectURL(url));
    urls = files.map((file) => window.URL.createObjectURL(file));
    preview.innerHTML = files.map((file, i) => `<div class="sticker-admin__item"><img src="${urls[i]}" alt="${escapeHtml(file.name)}"><span>${escapeHtml(file.name)}</span><label><input type="radio" name="cover" value="${i}" ${cover === i ? "checked" : ""}> Обложка</label><div><button type="button" data-action="up" data-index="${i}" ${i === 0 ? "disabled" : ""}>↑</button><button type="button" data-action="down" data-index="${i}" ${i === files.length - 1 ? "disabled" : ""}>↓</button><button type="button" data-action="remove" data-index="${i}">Удалить</button></div></div>`).join("");
  };
  input.addEventListener("change", () => {
    const selected = Array.from(input.files ?? []);
    input.value = "";
    if (!selected.length) {
      return;
    }
    if (files.length + selected.length > 30) {
      status.textContent = "В стикерпаке может быть не больше 30 файлов.";
      return;
    }
    files.push(...selected);
    status.textContent = "";
    renderFiles();
  });
  preview.addEventListener("change", (event) => { const element = event.target as HTMLInputElement; if (element.name === "cover") {cover = Number(element.value);} });
  preview.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
    if (!button) {return;}
    const index = Number(button.dataset.index);
    if (button.dataset.action === "remove") { files.splice(index, 1); cover = cover === index ? 0 : cover > index ? cover - 1 : cover; }
    else {
      const next = index + (button.dataset.action === "up" ? -1 : 1);
      if (next < 0 || next >= files.length) {return;}
      [files[index], files[next]] = [files[next], files[index]];
      if (cover === index) {cover = next;} else if (cover === next) {cover = index;}
    }
    renderFiles();
  });
  const csrf = async (): Promise<string> => {
    const response = await fetch("/api/auth/me", { credentials: "same-origin" });
    const session = await response.json() as { csrf_token?: string };
    if (!response.ok || !session.csrf_token) {throw new Error("Не удалось проверить сессию.");}
    return session.csrf_token;
  };
  const refresh = async (): Promise<void> => {
    const response = await fetch(URL, { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) {throw new Error("Не удалось загрузить стикерпаки.");}
    const data = await response.json() as { packs: Pack[] };
    list.innerHTML = data.packs.map((pack) => `<div class="sticker-admin__pack"><img src="${escapeHtml(pack.cover_url)}" alt=""><span>${escapeHtml(pack.name)}</span><button type="button" data-uid="${escapeHtml(pack.uid)}" data-published="${pack.published}">${pack.published ? "Скрыть" : "Опубликовать"}</button></div>`).join("");
  };
  list.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-uid]");
    if (!button) {return;}
    void (async () => {
      button.disabled = true;
      try {
        const token = await csrf();
        const response = await fetch(`${URL}/${encodeURIComponent(button.dataset.uid!)}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ published: button.dataset.published !== "true" }) });
        if (!response.ok) {throw new Error("Не удалось изменить стикерпак.");}
        await refresh();
      } catch (error) { status.textContent = error instanceof Error ? error.message : "Ошибка."; button.disabled = false; }
    })();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void (async () => {
      const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      if (files.length < 3 || files.length > 30 || files.some((file) => file.size === 0 || file.size > 1048576) || files.reduce((total, file) => total + file.size, 0) > 16 * 1024 * 1024) { status.textContent = "Выберите 3–30 файлов до 1 МиБ каждый и 16 МиБ суммарно."; return; }
      button.disabled = true;
      try {
        const token = await csrf();
        const body = new FormData();
        body.set("name", (form.elements.namedItem("name") as HTMLInputElement).value.trim());
        body.set("cover_index", String(cover));
        files.forEach((file) => body.append("stickers", file));
        const response = await fetch(URL, { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": token }, body });
        if (!response.ok) {throw new Error("Не удалось создать пак. Проверьте название и изображения.");}
        form.reset(); files = []; cover = 0; renderFiles(); status.textContent = "Стикерпак опубликован."; await refresh();
      } catch (error) { status.textContent = error instanceof Error ? error.message : "Ошибка."; }
      finally { button.disabled = false; }
    })();
  });
  return () => { void refresh().catch((error: unknown) => { status.textContent = error instanceof Error ? error.message : "Ошибка."; }); };
}
