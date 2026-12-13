import type { MeshIssue } from "./quality";
import type { SerializedResult } from "./transfer";

/** Сообщения между основным потоком и воркером сборки */

export type CageMode = "current" | "experimental";

export interface BuildRequest {
  /** номер запроса: ответ с чужим номером игнорируется */
  id: number;
  partId: string;
  params: Record<string, string | number>;
  cageMode: CageMode;
}

export type BuildResponse =
  | { id: number; ms: number; result: SerializedResult; quality: MeshIssue[] }
  | { id: number; error: string };
