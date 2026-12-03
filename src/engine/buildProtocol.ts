import type { SerializedResult } from "./transfer";

/** Сообщения между основным потоком и воркером сборки */

export interface BuildRequest {
  /** номер запроса: ответ с чужим номером игнорируется */
  id: number;
  partId: string;
  params: Record<string, string | number>;
}

export type BuildResponse =
  | { id: number; ms: number; result: SerializedResult }
  | { id: number; error: string };
