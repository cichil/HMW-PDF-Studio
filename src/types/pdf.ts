export type RotationAngle = 0 | 90 | 180 | 270;

export type ToolMode =
  | 'select'
  | 'pan'
  | 'edit-text'
  | 'text'
  | 'link'
  | 'whiteout'
  | 'highlight'
  | 'draw'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'note'
  | 'redact'
  | 'image'
  | 'signature'
  | 'stamp';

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
  /** Menandai penggantian teks asli PDF langsung di tempat (in-place direct text edit) */
  isDirectEdit?: boolean;
  originalText?: string;
}

export interface LinkAnnotation extends BaseAnnotation {
  type: 'link';
  linkKind: 'url' | 'page';
  url?: string;
  targetPageNumber?: number;
  label?: string;
  showBorder?: boolean;
  color: string;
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

export interface ShapeAnnotation extends BaseAnnotation {
  type: 'rect' | 'ellipse' | 'arrow';
  color: string;
  fillColor?: string;
  strokeWidthPt: number;
  opacity: number;
  /** Khusus tipe 'arrow': titik awal & akhir ternormalisasi [0..1] */
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
}

export interface StickyNoteAnnotation extends BaseAnnotation {
  type: 'note';
  text: string;
  color: string;
  createdAt: number;
  isOpen?: boolean;
}

export interface RedactAnnotation extends BaseAnnotation {
  type: 'redact';
  fillColor: string;
  overlayLabel?: string;
}

export interface ImageAnnotation extends BaseAnnotation {
  type: 'image';
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  isSignature?: boolean;
  isStamp?: boolean;
  opacity: number;
}

export type PageAnnotation =
  | TextAnnotation
  | LinkAnnotation
  | BoxAnnotation
  | FreehandAnnotation
  | ShapeAnnotation
  | StickyNoteAnnotation
  | RedactAnnotation
  | ImageAnnotation;

export interface PageCropInsets {
  /** Margin pemotongan visual ternormalisasi [0..0.45] dari masing-masing sisi */
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DocumentWatermarkConfig {
  enabled: boolean;
  kind: 'text' | 'image';
  text: string;
  imageDataUrl?: string;
  imageMimeType?: 'image/png' | 'image/jpeg';
  color: string;
  fontSizePt: number;
  opacity: number;
  rotationDeg: number;
  layout: 'center' | 'tiled';
  pageScope: 'all' | 'custom';
  customRange: string;
}

export type PageNumberPosition =
  | 'bottom-center'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-center'
  | 'top-right'
  | 'top-left';

export type PageNumberFormat =
  | 'halaman-n-dari-total'
  | 'n-slash-total'
  | 'dash-n-dash'
  | 'number-only';

export interface DocumentPageNumberConfig {
  enabled: boolean;
  position: PageNumberPosition;
  format: PageNumberFormat;
  startNumber: number;
  skipFirstPage: boolean;
  headerText: string;
  includeDate: boolean;
  fontSizePt: number;
  color: string;
  marginPt: number;
}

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

export interface CustomPdfBookmark {
  id: string;
  title: string;
  /** Merujuk langsung ke VirtualPage.id sehingga tetap akurat walau urutan halaman digeser atau digabung */
  pageId: string;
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
  cropInsets?: PageCropInsets;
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
  shapeColor: string;
  shapeFillColor: string;
  shapeStrokeWidthPt: number;
  noteColor: string;
  redactColor: string;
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
