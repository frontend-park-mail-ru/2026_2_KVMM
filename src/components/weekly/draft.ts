import type { Game } from "../../modules/weekly";

/**
 * Восстанавливает проверенные ответы текущего этапа.
 * @param key Ключ пользователя и этапа.
 * @param game Состояние игры.
 * @returns Массив номеров выбранных вариантов.
 */
export function readDraft(key: string, game?: Game): number[] {
  if (!game || (game.stage !== "self" && game.stage !== "guess")) { return []; }
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    if (Array.isArray(saved) && saved.length <= game.questions.length &&
        saved.every((value, i) => Number.isInteger(value) && value >= 0 && value <= game.questions[i].choices.length)) {
      return saved;
    }
  } catch { /* Хранилище недоступно. */ }
  return [];
}

/**
 * Сохраняет ответы на время текущей сессии.
 * @param key Ключ пользователя и этапа.
 * @param answers Выбранные варианты или пустой массив для очистки.
 */
export function saveDraft(key: string, answers: number[]): void {
  try {
    if (answers.length) { sessionStorage.setItem(key, JSON.stringify(answers)); }
    else { sessionStorage.removeItem(key); }
  } catch { /* Ответы по-прежнему доступны в открытом чате. */ }
}
