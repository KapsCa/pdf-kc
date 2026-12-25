// Shared domain types between main, preload and renderer.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Pt {
  x: number;
  y: number;
}

/** Geometry is in PDF page points with a top-left origin (y grows downward), page unrotated. */
export interface AnnotBase {
  id: string;
  page: number;
}

export interface HighlightAnnot extends AnnotBase {
  kind: 'highlight' | 'underline' | 'strikeout';
  rects: Rect[];
  color: string;
  opacity?: number;
}

export interface TextAnnot extends AnnotBase {
  kind: 'text';
  x: number;
  y: number;
  w: number;
  text: string;
  fontSize: number;
  color: string;
  useBg: boolean;
  bg?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

export interface NoteAnnot extends AnnotBase {
  kind: 'note';
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface InkAnnot extends AnnotBase {
  kind: 'ink';
  paths: Pt[][];
  color: string;
  width: number;
}

export interface ShapeAnnot extends AnnotBase {
  kind: 'shape';
  shape: 'rect' | 'ellipse' | 'line' | 'arrow';
  /** Start point; for rect/ellipse x,y is the top-left corner and w,h are positive. */
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  width: number;
  fill?: string;
  fillOpacity?: number;
}

export interface ImageAnnot extends AnnotBase {
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  dataUrl: string;
  opacity?: number;
}

/** Redaction area: content under this rectangle is permanently removed on export. */
export interface RedactAnnot extends AnnotBase {
  kind: 'redact';
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
}

export type Annot =
  | HighlightAnnot
  | TextAnnot
  | NoteAnnot
  | InkAnnot
  | ShapeAnnot
  | ImageAnnot
  | RedactAnnot;

export type AnnotKind = Annot['kind'];

export interface OpenedFile {
  path: string;
  name: string;
  data: Uint8Array;
}

export interface Metadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
}

export interface FormFieldInfo {
  name: string;
  type: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'optionlist' | 'button' | 'unsupported';
  value: string | boolean;
  options?: { value: string; label: string }[];
  readOnly: boolean;
}

export interface TextChunk {
  text: string;
  /** page-space top-left rect of this chunk */
  rect: Rect;
  fontSize: number;
  fontName: string;
}

export interface PageTextInfo {
  page: number;
  width: number;
  height: number;
  chunks: TextChunk[];
}

export type SaveFilter = { name: string; extensions: string[] };
