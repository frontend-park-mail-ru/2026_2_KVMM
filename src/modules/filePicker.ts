import { escapeHtml } from "@nexly/utils";

export const filePicker = `
  <fieldset class="file-picker">
    <label class="file-picker__add">
      <input type="file" name="files" multiple>
      <span aria-hidden="true">+</span> Прикрепить
    </label>
    <small>До 5 файлов по 10 МиБ</small>
    <div class="file-picker__list" aria-live="polite"></div>
    <p role="alert"></p>
  </fieldset>`;

/**
 * Подключает дозагрузку и удаление отдельных файлов из черновика.
 * @param parent Контейнер формы.
 */
export function bindFilePicker(parent: Element): void {
  const field = parent.querySelector<HTMLFieldSetElement>(".file-picker")!;
  const input = field.querySelector("input")!;
  const list = field.querySelector<HTMLElement>(".file-picker__list")!;
  const error = field.querySelector("p")!;
  let selected: File[] = [];

  function update(files: File[]): void {
    const transfer = new DataTransfer();
    selected = files;
    for (const file of selected) {
      transfer.items.add(file);
    }
    input.files = transfer.files;
    list.replaceChildren();
    selected.forEach((file, index) => {
      const row = document.createElement("div");
      const size = file.size < 1048576 ? Math.ceil(file.size / 1024) + " КБ" : (file.size / 1048576).toFixed(1) + " МБ";
      const name = escapeHtml(file.name);
      row.innerHTML = `<span title="${name}">${name}</span><small>${size}</small>
        <button type="button" aria-label="Убрать ${name}">×</button>`;
      row.querySelector("button")!.onclick = () => {
        error.textContent = "";
        update(selected.filter((_, position) => position !== index));
      };
      list.append(row);
    });
  }

  input.addEventListener("change", () => {
    const added = Array.from(input.files ?? []);
    const files = [...selected, ...added];
    error.textContent = "";
    if (files.length > 5 || files.some((file) => !file.size || file.size > 10 * 1024 * 1024)) {
      error.textContent = "Выберите до пяти непустых файлов размером до 10 МиБ каждый.";
      update(selected);
      return;
    }
    update(files);
  });
  field.addEventListener("clear-files", () => {
    selected = [];
    input.value = "";
    list.replaceChildren();
    error.textContent = "";
  });
}

/**
 * Очищает черновик после успешной отправки или отмены.
 * @param form Форма сообщения, комментария или публикации.
 */
export function clearFiles(form: HTMLFormElement): void {
  form.querySelector(".file-picker")!.dispatchEvent(new Event("clear-files"));
}
