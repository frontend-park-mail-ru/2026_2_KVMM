export type SearchTab = "people" | "communities";

/**
 * Читает поиск из адреса страницы.
 * @returns Запрос и выбранная вкладка.
 */
export function readSearch(): { query: string; tab: SearchTab } {
  const params = new URLSearchParams(window.location.search);
  return {
    query: (params.get("q") ?? "").trim(),
    tab: params.get("tab") === "communities" ? "communities" : "people",
  };
}

/**
 * Формирует адрес выдачи.
 * @param query Текст поиска.
 * @param tab Выбранная вкладка.
 * @returns Путь с параметрами запроса и вкладки.
 */
export function searchPath(query: string, tab: SearchTab): string {
  return `/search?${new URLSearchParams({ q: query.trim(), tab })}`;
}
