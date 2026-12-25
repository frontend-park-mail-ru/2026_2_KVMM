export const presentationURL = "/api/onlineconf/admin/presentation";

export interface ScreenUpdate {
  session: string;
  approved: Record<string, string>;
  revision?: string;
}

/**
 * Повторное подключение восстанавливает полный снимок очереди.
 * @param screen Подписаться на показ вместо очереди администратора.
 * @param update Обработчик актуального снимка.
 * @param disconnected Обработчик потери связи.
 * @returns Функция отключения подписки.
 */
export function watchPresentation(screen: boolean, update: (data: ScreenUpdate) => void,
  disconnected: () => void): () => void {
  let socket: WebSocket;
  let timer: number;
  let stopped = false;
  function connect(): void {
    const url = new URL(presentationURL + "/ws", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    if (screen) {url.searchParams.set("screen", "1");}
    socket = new WebSocket(url);
    const arm = (): void => {
      clearTimeout(timer);
      timer = window.setTimeout(() => socket.close(), 18000);
    };
    arm();
    socket.onmessage = event => {
      if (stopped) {return;}
      arm();
      update(JSON.parse(event.data) as ScreenUpdate);
    };
    socket.onclose = () => {
      clearTimeout(timer);
      if (!stopped) {
        disconnected();
        timer = window.setTimeout(connect, 2000);
      }
    };
  }
  connect();
  return () => {stopped = true; clearTimeout(timer); socket.close();};
}
