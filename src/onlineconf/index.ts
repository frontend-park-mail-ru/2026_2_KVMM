import { bindModeration } from "./moderation";
import { bindStickerAdmin } from "./stickers";
import { listEntries, redirectOnAccessDenied } from "./api";
import type { Entry } from "./api";
import { bindAdminManager } from "./admins";
import { bindEntryEditor } from "./editor";
import "./index.scss";

const theme = window.matchMedia("(prefers-color-scheme: dark)");
const syncTheme = (): void => {
  document.documentElement.dataset.theme = theme.matches ? "dark" : "light";
};
theme.addEventListener("change", syncTheme);
syncTheme();

const KIND_LABEL: Record<Entry["kind"], string> = {
  config: "Конфиг",
  flag: "Фича-флаг",
};

/**
 * Создаёт интерактивную строку таблицы ключей OnlineConf.
 * @param entry Конфигурационный ключ или фича-флаг.
 * @param openEditor Открывает редактор выбранного ключа.
 * @returns Строка таблицы.
 */
function createEntryRow(entry: Entry, openEditor: (entry: Entry) => void): HTMLTableRowElement {
  const row = document.createElement("tr");
  row.className = "onlineconf__entry";
  row.addEventListener("click", () => openEditor(entry));
  const button = document.createElement("button");
  button.type = "button";
  button.className = "onlineconf__entry-key";
  const name = document.createElement("code");
  name.textContent = `${entry.scope}.${entry.name}`;
  button.append(name);
  row.insertCell().append(button);
  row.insertCell().textContent = entry.scope;
  row.insertCell().textContent = KIND_LABEL[entry.kind];
  return row;
}

const filters = document.querySelector<HTMLFormElement>("#onlineconf-filters");
const table = document.querySelector<HTMLTableElement>("#onlineconf-entries");
const status = document.getElementById("onlineconf-status");
const retry = document.querySelector<HTMLButtonElement>("#onlineconf-retry");
const create = document.querySelector<HTMLButtonElement>("#onlineconf-create");
const editor = document.getElementById("onlineconf-editor");

if (filters && table && status && retry && create && editor) {
  const rows = table.tBodies[0];
  let listRequest: AbortController | undefined;

  const showStatus = (message: string, canRetry = false): void => {
    table.hidden = true;
    status.hidden = false;
    status.textContent = message;
    retry.hidden = !canRetry;
  };

  const refreshEntries = async (): Promise<void> => {
    listRequest?.abort();
    const request = new AbortController();
    listRequest = request;

    const values = new FormData(filters);
    const query = String(values.get("q") ?? "").trim();
    const scope = String(values.get("scope") ?? "");

    showStatus("Загружаем ключи…");
    try {
      const entries = await listEntries(query, scope, request.signal);
      if (request.signal.aborted) {
        return;
      }
      filters.hidden = false;
      create.hidden = false;
      if (!entries.length) {
        showStatus(query || scope ? "Ключи не найдены" : "Ключей пока нет");
        return;
      }

      rows.replaceChildren(...entries.map((entry) => createEntryRow(entry, openEditor)));
      table.hidden = false;
      status.hidden = true;
    } catch (cause) {
      if (!request.signal.aborted && !redirectOnAccessDenied(cause)) {
        showStatus("Не удалось загрузить ключи", true);
      }
    }
  };

  const openEditor = bindEntryEditor(editor, () => void refreshEntries());
  create.addEventListener("click", () => openEditor());
  filters.addEventListener("input", () => void refreshEntries());
  filters.addEventListener("submit", (event) => {
    event.preventDefault();
    void refreshEntries();
  });
  retry.addEventListener("click", () => void refreshEntries());
  void refreshEntries();
}

const moderation = document.getElementById("onlineconf-moderation")!;
const showModeration = document.getElementById("onlineconf-show-moderation")!;
const toggleModeration = bindModeration(moderation);
const keyWorkspace = document.getElementById("onlineconf-keys");
const adminWorkspace = document.getElementById("onlineconf-admins");
const stickerWorkspace = document.getElementById("onlineconf-stickers");
const showKeys = document.getElementById("onlineconf-show-keys");
const showAdmins = document.getElementById("onlineconf-show-admins");
const showStickers = document.getElementById("onlineconf-show-stickers");

if (keyWorkspace && adminWorkspace && stickerWorkspace && showKeys && showAdmins && showStickers) {
  const refreshAdmins = bindAdminManager(adminWorkspace);
  const refreshStickers = bindStickerAdmin(stickerWorkspace);
  const selectSection = (section: "keys" | "admins" | "stickers" | "moderation"): void => {
    toggleModeration(section === "moderation");
    showModeration.setAttribute("aria-pressed", String(section === "moderation"));
    keyWorkspace.hidden = section !== "keys";
    adminWorkspace.hidden = section !== "admins";
    stickerWorkspace.hidden = section !== "stickers";
    showKeys.setAttribute("aria-pressed", String(section === "keys"));
    showAdmins.setAttribute("aria-pressed", String(section === "admins"));
    showStickers.setAttribute("aria-pressed", String(section === "stickers"));
  };
  showModeration.addEventListener("click", () => selectSection("moderation"));
  showKeys.addEventListener("click", () => selectSection("keys"));
  showAdmins.addEventListener("click", () => { selectSection("admins"); refreshAdmins(); });
  showStickers.addEventListener("click", () => { selectSection("stickers"); refreshStickers(); });
}
