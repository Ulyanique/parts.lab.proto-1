import type * as THREE from "three";

export interface ParamOption {
  v: string | number;
  label?: string;
}

export interface ParamDef {
  id: string;
  label: string;
  /** table — выбор строки таблицы размеров; choice — число из ряда; select — строка; number — число */
  type: "table" | "choice" | "select" | "number";
  unit?: string;
  options?: (ParamOption | string | number)[];
  default?: string | number;
  min?: number | string;
  max?: number | string;
  step?: number;
  /** выражение, ограничивающее допустимые значения ряда (переменная v) */
  filter?: string;
  hint?: string;
  /** Внутренний параметр компонента, задаваемый сборкой; не показывается и не записывается в URL. */
  hidden?: boolean;
}

export interface DimDef {
  k: string; // обозначение на чертеже
  name: string;
  v: string; // выражение
  unit?: string;
}

export interface Standard {
  code: string;
  note?: string;
}

export interface BodyDef {
  name: string;
  /** "=expr" — выражение, иначе id материала */
  material: string;
  tree: any;
}

export interface AsmEntry {
  name: string;
  part: string;
  params?: Record<string, any>;
  t?: any;
  rot?: any;
  array?: { count: any; polar?: { start?: any }; };
  material?: string;
  explode?: any;
  when?: string;
}

export interface PartDef {
  id: string;
  category: string;
  title: string;
  subtitle?: string;
  standards: Standard[];
  note?: string;
  material?: string;
  materials?: string[];
  params: ParamDef[];
  table?: Record<string, Record<string, number>>;
  tableParam?: string;
  vars?: Record<string, any>;
  dims?: DimDef[];
  designation?: string;
  bodies?: BodyDef[];
  assembly?: AsmEntry[];
}

export interface Body {
  name: string;
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  material: string;
  volume: number; // мм³
  explode: [number, number, number];
}

export interface BuildResult {
  def: PartDef;
  params: Record<string, string | number>;
  designation: string;
  dims: { k: string; name: string; value: number; unit: string }[];
  bodies: Body[];
  isAssembly: boolean;
  tris: number;
}

export type Registry = Record<string, PartDef>;
