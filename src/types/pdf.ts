export type RotationAngle = 0 | 90 | 180 | 270;

export type ToolMode =
  | 'select'
  | 'pan'
  | 'text'
  | 'whiteout'
  | 'highlight'
  | 'draw'
  | 'image'
  | 'signature';

export type FontFamilyOption = 'Helvetica' | 'TimesRoman' | 'Courier';

export interface BaseAnnotation {
  id: string;
  x: number; // 0..1 visual normalized X from left
  y: number; // 0..1 visual normalized Y from top
  width: number; // 0..1 visual normalized width
  height: number; // 0..1 visual normalized height
  orientation: RotationAngle; // visual CW rotation relative to current page view
}

export interface TextAnnotation extends BaseAnnotation {
  type: 'text';
  text: string;
  fontSizePt: number;
  fontFamily: FontFamilyOption;
  bold: boolean;
  italic: boolean;
  color: string;
  backgroundColor?: string;
}

export interface BoxAnnotation extends BaseAnnotation {
  type: 'whiteout' | 'highlight';
  color: string;
  opacity: number;
}

export interface FreehandAnnotation extends BaseAnnotation {
  type: 'draw';
  points: Array<{ x: number; y: number }>; // 0..1 visual normalized points
  color: string;
  strokeWidthPt: number;
  opacity: number;
}

export interface ImageAnnotation extends BaseAnnotation {
  type: 'image';
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  isSignature?: boolean;
  opacity: number;
}

export type PageAnnotation =
  | TextAnnotation
  | BoxAnnotation
  | FreehandAnnotation
  | ImageAnnotation;

export interface PdfFormFieldOption {
  exportValue: string;
  displayValue: string;
}

export interface PdfFormField {
  id: string;
  fieldName: string;
  fieldType: 'text' | 'checkbox' | 'radio' | 'select';
  /** [x1, y1, x2, y2] in unrotated PDF points */
  rectPt: [number, number, number, number];
  defaultValue: string | boolean;
  multiLine?: boolean;
  readOnly?: boolean;
  radioValue?: string;
  exportValue?: string;
  options?: PdfFormFieldOption[];
}

export interface PdfOutlineItem {
  title: string;
  sourceDocId: string;
  sourcePageIndex: number;
  items: PdfOutlineItem[];
}

export interface PdfSecurityConfig {
  enabled: boolean;
  userPassword: string;
  ownerPassword: string;
  algorithm: 'AES-256' | 'AES-128';
  allowPrinting: 'highResolution' | 'lowResolution' | false;
  allowCopying: boolean;
  allowModifying: boolean;
  allowAnnotatingAndForms: boolean;
}

export interface LoadedSourcePdf {
  id: string;
  fileName: string;
  filePath?: string;
  bytes: Uint8Array;
  pageCount: number;
  outline: PdfOutlineItem[];
  isEncryptedSource?: boolean;
  openPassword?: string;
}

export interface VirtualPage {
  id: string;
  sourceDocId: string;
  sourcePageIndex: number;
  baseRotation: RotationAngle;
  addedRotation: RotationAngle;
  widthPt: number;
  heightPt: number;
  cropXPt: number;
  cropYPt: number;
  annotations: PageAnnotation[];
  formValues: Record<string, string | boolean>;
}

export interface ToolStyleSettings {
  textColor: string;
  textBgColor: string;
  fontSizePt: number;
  fontFamily: FontFamilyOption;
  bold: boolean;
  italic: boolean;
  whiteoutColor: string;
  highlightColor: string;
  highlightOpacity: number;
  drawColor: string;
  drawStrokeWidthPt: number;
}

export interface NormalizedHighlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SearchMatch {
  id: string;
  virtualPageId: string;
  pageNumber: number;
  matchedText: string;
  snippet: string;
  sourceKind: 'digital' | 'ocr' | 'annotation';
  isFuzzy?: boolean;
  /** Satu atau lebih kotak sorotan ternormalisasi [0..1] pada tampilan visual halaman */
  boxes: NormalizedHighlightRect[];
}

export type MergePosition = 'end' | 'start' | 'after-active';
