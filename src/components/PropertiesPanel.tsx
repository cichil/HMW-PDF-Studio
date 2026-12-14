import React from 'react';
import {
  Bold,
  Copy,
  ExternalLink,
  FilePlus,
  Italic,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { getEffectiveRotation } from '@/lib/coordinates';
import { sanitizePdfHyperlinkUrl } from '@/lib/pdfDirectEditAndLinks';
import type { FontFamilyOption, MergePosition, PageAnnotation } from '@/types/pdf';

interface PropertiesPanelProps {
  onMergePdf: (position: MergePosition) => void;
}

const TEXT_SWATCHES = ['#15161b', '#1d4ed8', '#dc2626', '#047857', '#7c3aed', '#ffffff'];
const HIGHLIGHT_SWATCHES = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#fdba74'];
const WHITEOUT_SWATCHES = ['#ffffff', '#f8fafc', '#fefce8', '#15161b'];
const NOTE_SWATCHES = ['#ffd8c2', '#cfe3ff', '#d3f5e3', '#fef08a'];

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({ onMergePdf }) => {
  const pages = useDocumentStore((s) => s.pages);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const selectedAnnotationId = useDocumentStore((s) => s.selectedAnnotationId);
  const setSelectedAnnotation = useDocumentStore((s) => s.setSelectedAnnotation);

  const activeTool = useDocumentStore((s) => s.activeTool);
  const toolStyles = useDocumentStore((s) => s.toolStyles);
  const updateToolStyles = useDocumentStore((s) => s.updateToolStyles);

  const updateAnnotation = useDocumentStore((s) => s.updateAnnotation);
  const deleteAnnotation = useDocumentStore((s) => s.deleteAnnotation);

  const rotatePages = useDocumentStore((s) => s.rotatePages);
  const rotateAllPages = useDocumentStore((s) => s.rotateAllPages);
  const deletePages = useDocumentStore((s) => s.deletePages);
  const duplicatePage = useDocumentStore((s) => s.duplicatePage);

  const flattenFormsOnSave = useDocumentStore((s) => s.flattenFormsOnSave);
  const setFlattenFormsOnSave = useDocumentStore((s) => s.setFlattenFormsOnSave);
  const sanitizeMetadataOnSave = useDocumentStore((s) => s.sanitizeMetadataOnSave);
  const setSanitizeMetadataOnSave = useDocumentStore((s) => s.setSanitizeMetadataOnSave);
  const setCropModalOpen = useDocumentStore((s) => s.setCropModalOpen);

  const activePage = pages.find((p) => p.id === activePageId) ?? null;
  const activePageIndex = pages.findIndex((p) => p.id === activePageId);
  const selectedAnnot: PageAnnotation | null =
    activePage?.annotations.find((a) => a.id === selectedAnnotationId) ?? null;

  const targetPageIds =
    selectedPageIds.length > 0 ? selectedPageIds : activePageId ? [activePageId] : [];

  const effRot = activePage
    ? getEffectiveRotation(activePage.baseRotation, activePage.addedRotation)
    : 0;

  return (
    <aside className="properties-panel">
      {/* Properti Anotasi Terpilih */}
      {selectedAnnot && activePage ? (
        <div className="prop-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="prop-title">
              Edit{' '}
              {selectedAnnot.type === 'text'
                ? selectedAnnot.isDirectEdit
                  ? 'Teks PDF Langsung'
                  : 'Kotak Teks'
                : selectedAnnot.type === 'link'
                  ? 'Tautan (Hyperlink)'
                  : selectedAnnot.type === 'whiteout'
                  ? 'Whiteout'
                  : selectedAnnot.type === 'highlight'
                    ? 'Highlight'
                    : selectedAnnot.type === 'draw'
                      ? 'Coretan'
                      : selectedAnnot.type === 'rect'
                        ? 'Kotak'
                        : selectedAnnot.type === 'ellipse'
                          ? 'Lingkaran'
                          : selectedAnnot.type === 'arrow'
                            ? 'Panah'
                            : selectedAnnot.type === 'note'
                              ? 'Sticky Note'
                              : selectedAnnot.type === 'redact'
                                ? 'Sensor Permanen'
                                : selectedAnnot.type === 'image' && selectedAnnot.isSignature
                                  ? 'Tanda Tangan'
                                  : selectedAnnot.type === 'image' && selectedAnnot.isStamp
                                    ? 'Stempel'
                                    : 'Gambar'}
            </span>
            <button
              type="button"
              className="tb-btn danger"
              style={{ height: 26, padding: '0 8px' }}
              onClick={() => deleteAnnotation(activePage.id, selectedAnnot.id)}
            >
              <Trash2 size={13} />
              <span style={{ fontSize: 11.5 }}>Hapus</span>
            </button>
          </div>

          {selectedAnnot.type === 'text' && (
            <>
              <div className="prop-row">
                <span className="prop-label">Font</span>
                <select
                  className="prop-select"
                  value={selectedAnnot.fontFamily}
                  onChange={(e) =>
                    updateAnnotation(
                      activePage.id,
                      selectedAnnot.id,
                      (prev) =>
                        prev.type === 'text'
                          ? { ...prev, fontFamily: e.target.value as FontFamilyOption }
                          : prev,
                      true
                    )
                  }
                >
                  <option value="Helvetica">Helvetica (Sans)</option>
                  <option value="TimesRoman">Times Roman (Serif)</option>
                  <option value="Courier">Courier (Mono)</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Ukuran &amp; Gaya</span>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="number"
                    min={6}
                    max={96}
                    className="prop-input"
                    style={{ width: 58 }}
                    value={selectedAnnot.fontSizePt}
                    onChange={(e) =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) =>
                          prev.type === 'text'
                            ? { ...prev, fontSizePt: Math.max(6, Number(e.target.value) || 12) }
                            : prev,
                        true
                      )
                    }
                  />
                  <button
                    type="button"
                    className={`tb-btn ${selectedAnnot.bold ? 'active' : ''}`}
                    onClick={() =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) => (prev.type === 'text' ? { ...prev, bold: !prev.bold } : prev),
                        true
                      )
                    }
                    title="Tebal (Bold)"
                  >
                    <Bold size={14} />
                  </button>
                  <button
                    type="button"
                    className={`tb-btn ${selectedAnnot.italic ? 'active' : ''}`}
                    onClick={() =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) =>
                          prev.type === 'text' ? { ...prev, italic: !prev.italic } : prev,
                        true
                      )
                    }
                    title="Miring (Italic)"
                  >
                    <Italic size={14} />
                  </button>
                </div>
              </div>

              <div>
                <div className="prop-label" style={{ marginBottom: 5 }}>
                  Warna Teks
                </div>
                <div className="color-swatches">
                  {TEXT_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch-btn ${selectedAnnot.color === c ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() =>
                        updateAnnotation(
                          activePage.id,
                          selectedAnnot.id,
                          (prev) => (prev.type === 'text' ? { ...prev, color: c } : prev),
                          true
                        )
                      }
                    />
                  ))}
                  <input
                    type="color"
                    value={selectedAnnot.color}
                    onChange={(e) =>
                      updateAnnotation(activePage.id, selectedAnnot.id, (prev) =>
                        prev.type === 'text' ? { ...prev, color: e.target.value } : prev
                      )
                    }
                  />
                </div>
              </div>

              <div className="prop-row">
                <span className="prop-label">
                  {selectedAnnot.isDirectEdit ? 'Penutup' : 'Latar'}
                </span>
                <div style={{ display: 'flex', gap: 5, alignItems: 'center', flex: 1, minWidth: 0, justifyContent: 'flex-end' }}>
                  <select
                    className="prop-select"
                    style={{ maxWidth: 132, minWidth: 0 }}
                    value={
                      !selectedAnnot.backgroundColor ||
                      selectedAnnot.backgroundColor === 'transparent'
                        ? 'transparent'
                        : selectedAnnot.backgroundColor === '#ffffff' ||
                            selectedAnnot.backgroundColor === '#fef9c3'
                          ? selectedAnnot.backgroundColor
                          : 'custom'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'custom') return;
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) =>
                          prev.type === 'text' ? { ...prev, backgroundColor: val } : prev,
                        true
                      );
                    }}
                  >
                    <option value="transparent">Transparan</option>
                    <option value="#ffffff">Putih Kertas</option>
                    <option value="#fef9c3">Kuning Muda</option>
                    <option value="custom">Sesuai Sampel Kertas</option>
                  </select>
                  <input
                    type="color"
                    title="Pilih warna penutup latar kertas"
                    style={{ width: 28, height: 28, padding: 1, borderRadius: 8, flexShrink: 0, cursor: 'pointer' }}
                    value={
                      selectedAnnot.backgroundColor &&
                      selectedAnnot.backgroundColor !== 'transparent'
                        ? selectedAnnot.backgroundColor
                        : '#ffffff'
                    }
                    onChange={(e) =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) =>
                          prev.type === 'text'
                            ? { ...prev, backgroundColor: e.target.value }
                            : prev,
                        true
                      )
                    }
                  />
                </div>
              </div>

              {selectedAnnot.isDirectEdit &&
                typeof selectedAnnot.originalText === 'string' &&
                selectedAnnot.text !== selectedAnnot.originalText && (
                  <button
                    type="button"
                    className="tb-btn"
                    style={{ width: '100%', justifyContent: 'center', marginTop: 4 }}
                    onClick={() =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) =>
                          prev.type === 'text'
                            ? { ...prev, text: prev.originalText ?? prev.text }
                            : prev,
                        true
                      )
                    }
                  >
                    <Undo2 size={13} />
                    <span>Pulihkan Teks Asli</span>
                  </button>
                )}
            </>
          )}

          {selectedAnnot.type === 'link' && (
            <>
              <div className="prop-row">
                <span className="prop-label">Jenis Tujuan</span>
                <select
                  className="prop-select"
                  value={selectedAnnot.linkKind}
                  onChange={(e) =>
                    updateAnnotation(
                      activePage.id,
                      selectedAnnot.id,
                      (prev) =>
                        prev.type === 'link'
                          ? { ...prev, linkKind: e.target.value as 'url' | 'page' }
                          : prev,
                      true
                    )
                  }
                >
                  <option value="url">URL Web / Email</option>
                  <option value="page">Lompat ke Halaman PDF</option>
                </select>
              </div>

              {selectedAnnot.linkKind === 'url' ? (
                <div>
                  <div className="prop-label" style={{ marginBottom: 4 }}>
                    Alamat URL atau Email
                  </div>
                  <input
                    type="text"
                    className="prop-input"
                    style={{ width: '100%' }}
                    placeholder="https://contoh.com atau email@domain.id"
                    value={selectedAnnot.url || ''}
                    onChange={(e) =>
                      updateAnnotation(activePage.id, selectedAnnot.id, (prev) =>
                        prev.type === 'link' ? { ...prev, url: e.target.value } : prev
                      )
                    }
                  />
                  <button
                    type="button"
                    className="tb-btn"
                    style={{ width: '100%', justifyContent: 'center', marginTop: 6 }}
                    onClick={() => {
                      const parsed = sanitizePdfHyperlinkUrl(selectedAnnot.url || '');
                      if (!parsed) {
                        useDocumentStore
                          .getState()
                          .showToast('Masukkan URL https:// atau alamat email yang valid.', 'error');
                        return;
                      }
                      if (window.electronAPI?.openExternalUrl) {
                        void window.electronAPI.openExternalUrl(parsed.url);
                      } else {
                        window.open(parsed.url, '_blank', 'noopener,noreferrer');
                      }
                    }}
                  >
                    <ExternalLink size={13} />
                    <span>Uji Buka Tautan</span>
                  </button>
                </div>
              ) : (
                <div className="prop-row">
                  <span className="prop-label">Halaman Tujuan</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, pages.length)}
                    className="prop-input"
                    style={{ width: 72 }}
                    value={selectedAnnot.targetPageNumber || 1}
                    onChange={(e) =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) =>
                          prev.type === 'link'
                            ? {
                                ...prev,
                                targetPageNumber: Math.max(
                                  1,
                                  Math.min(pages.length, Number(e.target.value) || 1)
                                ),
                              }
                            : prev,
                        true
                      )
                    }
                  />
                </div>
              )}

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginTop: 4,
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(selectedAnnot.showBorder)}
                  onChange={(e) =>
                    updateAnnotation(
                      activePage.id,
                      selectedAnnot.id,
                      (prev) =>
                        prev.type === 'link' ? { ...prev, showBorder: e.target.checked } : prev,
                      true
                    )
                  }
                />
                <span>Tampilkan garis bawah biru</span>
              </label>
            </>
          )}

          {(selectedAnnot.type === 'whiteout' || selectedAnnot.type === 'highlight') && (
            <>
              <div>
                <div className="prop-label" style={{ marginBottom: 5 }}>
                  Warna Kotak
                </div>
                <div className="color-swatches">
                  {(selectedAnnot.type === 'whiteout'
                    ? WHITEOUT_SWATCHES
                    : HIGHLIGHT_SWATCHES
                  ).map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch-btn ${selectedAnnot.color === c ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() =>
                        updateAnnotation(
                          activePage.id,
                          selectedAnnot.id,
                          (prev) =>
                            prev.type === 'whiteout' || prev.type === 'highlight'
                              ? { ...prev, color: c }
                              : prev,
                          true
                        )
                      }
                    />
                  ))}
                </div>
              </div>

              {selectedAnnot.type === 'highlight' && (
                <div className="prop-row">
                  <span className="prop-label">Transparansi</span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.8}
                    step={0.05}
                    value={selectedAnnot.opacity}
                    onChange={(e) =>
                      updateAnnotation(activePage.id, selectedAnnot.id, (prev) =>
                        prev.type === 'highlight'
                          ? { ...prev, opacity: Number(e.target.value) }
                          : prev
                      )
                    }
                  />
                </div>
              )}
            </>
          )}

          {selectedAnnot.type === 'draw' && (
            <>
              <div className="prop-row">
                <span className="prop-label">Tebal Garis</span>
                <input
                  type="range"
                  min={1}
                  max={14}
                  step={0.5}
                  value={selectedAnnot.strokeWidthPt}
                  onChange={(e) =>
                    updateAnnotation(activePage.id, selectedAnnot.id, (prev) =>
                      prev.type === 'draw'
                        ? { ...prev, strokeWidthPt: Number(e.target.value) }
                        : prev
                    )
                  }
                />
              </div>
              <div className="color-swatches">
                {TEXT_SWATCHES.slice(0, 5).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${selectedAnnot.color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) => (prev.type === 'draw' ? { ...prev, color: c } : prev),
                        true
                      )
                    }
                  />
                ))}
              </div>
            </>
          )}

          {(selectedAnnot.type === 'rect' ||
            selectedAnnot.type === 'ellipse' ||
            selectedAnnot.type === 'arrow') && (
            <>
              <div className="prop-row">
                <span className="prop-label">Tebal Garis</span>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={0.5}
                  value={selectedAnnot.strokeWidthPt}
                  onChange={(e) =>
                    updateAnnotation(activePage.id, selectedAnnot.id, (prev) =>
                      prev.type === 'rect' || prev.type === 'ellipse' || prev.type === 'arrow'
                        ? { ...prev, strokeWidthPt: Number(e.target.value) }
                        : prev
                    )
                  }
                />
              </div>
              <div className="color-swatches">
                {TEXT_SWATCHES.slice(0, 5).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${selectedAnnot.color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) =>
                          prev.type === 'rect' || prev.type === 'ellipse' || prev.type === 'arrow'
                            ? { ...prev, color: c }
                            : prev,
                        true
                      )
                    }
                  />
                ))}
              </div>
            </>
          )}

          {selectedAnnot.type === 'note' && (
            <div>
              <div className="prop-label" style={{ marginBottom: 6 }}>
                Warna Catatan Tempel
              </div>
              <div className="color-swatches">
                {NOTE_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${selectedAnnot.color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() =>
                      updateAnnotation(
                        activePage.id,
                        selectedAnnot.id,
                        (prev) => (prev.type === 'note' ? { ...prev, color: c } : prev),
                        true
                      )
                    }
                  />
                ))}
              </div>
            </div>
          )}

          {selectedAnnot.type === 'redact' && (
            <>
              <div className="prop-row">
                <span className="prop-label">Label Sensor</span>
                <input
                  type="text"
                  className="prop-input"
                  placeholder="Misal: RAHASIA"
                  style={{ width: 130 }}
                  value={selectedAnnot.overlayLabel || ''}
                  onChange={(e) =>
                    updateAnnotation(activePage.id, selectedAnnot.id, (prev) =>
                      prev.type === 'redact' ? { ...prev, overlayLabel: e.target.value } : prev
                    )
                  }
                />
              </div>
              <p style={{ fontSize: 11, color: 'var(--danger)', lineHeight: 1.4 }}>
                Saat disimpan, teks &amp; objek asli di bawah area sensor ini akan dihancurkan
                permanen (tidak bisa disalin atau dibongkar lagi).
              </p>
            </>
          )}
        </div>
      ) : (
        /* Pengaturan Default Tool Aktif */
        <div className="prop-section">
          <span className="prop-title">Pengaturan Alat Edit</span>
          {activeTool === 'text' && (
            <>
              <div className="prop-row">
                <span className="prop-label">Font</span>
                <select
                  className="prop-select"
                  value={toolStyles.fontFamily}
                  onChange={(e) =>
                    updateToolStyles({ fontFamily: e.target.value as FontFamilyOption })
                  }
                >
                  <option value="Helvetica">Helvetica</option>
                  <option value="TimesRoman">Times Roman</option>
                  <option value="Courier">Courier</option>
                </select>
              </div>
              <div className="prop-row">
                <span className="prop-label">Ukuran (pt)</span>
                <input
                  type="number"
                  min={6}
                  max={96}
                  className="prop-input"
                  style={{ width: 64 }}
                  value={toolStyles.fontSizePt}
                  onChange={(e) =>
                    updateToolStyles({ fontSizePt: Math.max(6, Number(e.target.value) || 14) })
                  }
                />
              </div>
              <div className="color-swatches">
                {TEXT_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${toolStyles.textColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => updateToolStyles({ textColor: c })}
                  />
                ))}
              </div>
            </>
          )}

          {activeTool === 'whiteout' && (
            <div>
              <div className="prop-label" style={{ marginBottom: 6 }}>
                Warna Penutup (Whiteout)
              </div>
              <div className="color-swatches">
                {WHITEOUT_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${toolStyles.whiteoutColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => updateToolStyles({ whiteoutColor: c })}
                  />
                ))}
              </div>
            </div>
          )}

          {activeTool === 'highlight' && (
            <div>
              <div className="prop-label" style={{ marginBottom: 6 }}>
                Warna Stabilo
              </div>
              <div className="color-swatches">
                {HIGHLIGHT_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${toolStyles.highlightColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => updateToolStyles({ highlightColor: c })}
                  />
                ))}
              </div>
            </div>
          )}

          {activeTool === 'draw' && (
            <>
              <div className="prop-row">
                <span className="prop-label">Ketebalan ({toolStyles.drawStrokeWidthPt}pt)</span>
                <input
                  type="range"
                  min={1}
                  max={14}
                  step={0.5}
                  value={toolStyles.drawStrokeWidthPt}
                  onChange={(e) =>
                    updateToolStyles({ drawStrokeWidthPt: Number(e.target.value) })
                  }
                />
              </div>
              <div className="color-swatches">
                {TEXT_SWATCHES.slice(0, 5).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${toolStyles.drawColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => updateToolStyles({ drawColor: c })}
                  />
                ))}
              </div>
            </>
          )}

          {(activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'arrow') && (
            <>
              <div className="prop-row">
                <span className="prop-label">Ketebalan ({toolStyles.shapeStrokeWidthPt}pt)</span>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={0.5}
                  value={toolStyles.shapeStrokeWidthPt}
                  onChange={(e) =>
                    updateToolStyles({ shapeStrokeWidthPt: Number(e.target.value) })
                  }
                />
              </div>
              <div className="color-swatches">
                {TEXT_SWATCHES.slice(0, 5).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${toolStyles.shapeColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => updateToolStyles({ shapeColor: c })}
                  />
                ))}
              </div>
            </>
          )}

          {activeTool === 'note' && (
            <div>
              <div className="prop-label" style={{ marginBottom: 6 }}>
                Warna Sticky Note
              </div>
              <div className="color-swatches">
                {NOTE_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${toolStyles.noteColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => updateToolStyles({ noteColor: c })}
                  />
                ))}
              </div>
            </div>
          )}

          {activeTool === 'redact' && (
            <p style={{ fontSize: 11.5, color: 'var(--danger)', lineHeight: 1.45 }}>
              Tarik kotak pada NIK, nominal, atau data rahasia. Saat dokumen disimpan, piksel &amp;
              lapisan teks di bawah area ini akan dibakar hitam secara permanen.
            </p>
          )}

          {(activeTool === 'select' ||
            activeTool === 'pan' ||
            activeTool === 'image' ||
            activeTool === 'signature' ||
            activeTool === 'stamp') && (
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Pilih objek anotasi di halaman untuk mengatur propertinya, atau isi langsung kolom
              formulir PDF yang berwarna biru muda.
            </p>
          )}
        </div>
      )}

      {/* Aksi Halaman & Merge */}
      {activePage && (
        <div className="prop-section">
          <span className="prop-title">
            Halaman {activePageIndex + 1} ({effRot}°)
          </span>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              type="button"
              className="tb-btn"
              style={{ border: '1px solid var(--border-subtle)' }}
              onClick={() => rotatePages(targetPageIds, -90)}
            >
              <RotateCcw size={14} />
              <span className="tb-label">Putar -90°</span>
            </button>

            <button
              type="button"
              className="tb-btn"
              style={{ border: '1px solid var(--border-subtle)' }}
              onClick={() => rotatePages(targetPageIds, 90)}
            >
              <RotateCw size={14} />
              <span className="tb-label">Putar +90°</span>
            </button>

            <button
              type="button"
              className="tb-btn"
              style={{ border: '1px solid var(--border-subtle)' }}
              onClick={() => duplicatePage(activePage.id)}
            >
              <Copy size={14} />
              <span className="tb-label">Duplikat</span>
            </button>

            <button
              type="button"
              className="tb-btn danger"
              style={{ border: '1px solid var(--border-subtle)' }}
              disabled={pages.length <= 1}
              onClick={() => deletePages(targetPageIds)}
            >
              <Trash2 size={14} />
              <span className="tb-label">Hapus ({targetPageIds.length})</span>
            </button>
          </div>

          <div className="prop-row" style={{ marginTop: 4 }}>
            <span className="prop-label">Putar Semua Halaman</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="tb-btn"
                style={{ border: '1px solid var(--border-subtle)', height: 26 }}
                onClick={() => rotateAllPages(-90)}
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                className="tb-btn"
                style={{ border: '1px solid var(--border-subtle)', height: 26 }}
                onClick={() => rotateAllPages(90)}
              >
                <RotateCw size={13} />
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4 }}>
            <span className="prop-label">Sisipkan / Gabung PDF Lain:</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              <button
                type="button"
                className="tb-btn"
                style={{ border: '1px solid var(--border-subtle)', fontSize: 11.5 }}
                onClick={() => onMergePdf('after-active')}
              >
                <FilePlus size={13} />
                <span>Setelah Hal. Ini</span>
              </button>
              <button
                type="button"
                className="tb-btn"
                style={{ border: '1px solid var(--border-subtle)', fontSize: 11.5 }}
                onClick={() => onMergePdf('end')}
              >
                <FilePlus size={13} />
                <span>Di Akhir PDF</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            className="tb-btn"
            style={{
              border: '1px solid var(--border-subtle)',
              width: '100%',
              marginTop: 4,
              fontSize: 12,
            }}
            onClick={() => setCropModalOpen(true)}
          >
            <span>Potong Margin Halaman (Crop)...</span>
          </button>
        </div>
      )}

      {/* Daftar Anotasi di Halaman Ini */}
      {activePage && activePage.annotations.length > 0 && (
        <div className="prop-section">
          <span className="prop-title">
            Objek di Halaman Ini ({activePage.annotations.length})
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {activePage.annotations.map((ann, idx) => (
              <div
                key={ann.id}
                onClick={() => setSelectedAnnotation(ann.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '5px 8px',
                  borderRadius: 12,
                  background:
                    ann.id === selectedAnnotationId
                      ? 'var(--bg-active)'
                      : 'var(--bg-panel-elevated)',
                  color:
                    ann.id === selectedAnnotationId
                      ? 'var(--text-on-active)'
                      : 'var(--text-primary)',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  #{idx + 1}{' '}
                  {ann.type === 'text'
                    ? `Teks: "${ann.text.slice(0, 16)}"`
                    : ann.type === 'whiteout'
                      ? 'Whiteout'
                      : ann.type === 'highlight'
                        ? 'Highlight'
                        : ann.type === 'draw'
                          ? 'Coretan'
                          : ann.type === 'rect'
                            ? 'Bentuk Kotak'
                            : ann.type === 'ellipse'
                              ? 'Bentuk Lingkaran'
                              : ann.type === 'arrow'
                                ? 'Panah Penunjuk'
                                : ann.type === 'note'
                                  ? `Catatan: "${ann.text.slice(0, 14)}"`
                                  : ann.type === 'redact'
                                    ? 'Sensor Permanen'
                                    : ann.type === 'image' && ann.isSignature
                                      ? 'Tanda Tangan'
                                      : ann.type === 'image' && ann.isStamp
                                        ? 'Stempel Bisnis'
                                        : 'Gambar'}
                </span>
                <button
                  type="button"
                  className="mini-icon-btn danger"
                  style={{ width: 20, height: 20 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteAnnotation(activePage.id, ann.id);
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Opsi Penyimpanan Formulir */}
      <div className="prop-section">
        <span className="prop-title">Opsi Penyimpanan</span>
        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            cursor: 'pointer',
            fontSize: 12,
            lineHeight: 1.4,
          }}
        >
          <input
            type="checkbox"
            checked={flattenFormsOnSave}
            onChange={(e) => setFlattenFormsOnSave(e.target.checked)}
            style={{ marginTop: 2 }}
          />
          <span>
            <strong>Ratakan Formulir (Flatten)</strong>
            <br />
            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
              Mengunci isi form menjadi teks permanen saat disimpan agar tidak bisa diubah lagi.
            </span>
          </span>
        </label>

        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            cursor: 'pointer',
            fontSize: 12,
            lineHeight: 1.4,
            marginTop: 4,
          }}
        >
          <input
            type="checkbox"
            checked={sanitizeMetadataOnSave}
            onChange={(e) => setSanitizeMetadataOnSave(e.target.checked)}
            style={{ marginTop: 2 }}
          />
          <span>
            <strong>Bersihkan Metadata (Sanitize)</strong>
            <br />
            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
              Menghapus nama pembuat (Author), aplikasi asal, &amp; riwayat tersembunyi saat
              disimpan.
            </span>
          </span>
        </label>
      </div>
    </aside>
  );
};
