import React from 'react';
import {
  Bold,
  Copy,
  FilePlus,
  Italic,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { getEffectiveRotation } from '@/lib/coordinates';
import type { FontFamilyOption, MergePosition, PageAnnotation } from '@/types/pdf';

interface PropertiesPanelProps {
  onMergePdf: (position: MergePosition) => void;
}

const TEXT_SWATCHES = ['#111827', '#1d4ed8', '#dc2626', '#047857', '#7c3aed', '#ffffff'];
const HIGHLIGHT_SWATCHES = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#fdba74'];
const WHITEOUT_SWATCHES = ['#ffffff', '#f8fafc', '#fefce8', '#0f172a'];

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
                ? 'Teks'
                : selectedAnnot.type === 'whiteout'
                  ? 'Whiteout'
                  : selectedAnnot.type === 'highlight'
                    ? 'Highlight'
                    : selectedAnnot.type === 'draw'
                      ? 'Coretan'
                      : selectedAnnot.type === 'image' && selectedAnnot.isSignature
                        ? 'Tanda Tangan'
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
                <span className="prop-label">Latar Belakang</span>
                <select
                  className="prop-select"
                  value={selectedAnnot.backgroundColor || 'transparent'}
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
                >
                  <option value="transparent">Transparan</option>
                  <option value="#ffffff">Putih Pekat</option>
                  <option value="#fef9c3">Kuning Muda</option>
                </select>
              </div>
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

          {(activeTool === 'select' ||
            activeTool === 'pan' ||
            activeTool === 'image' ||
            activeTool === 'signature') && (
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
                  borderRadius: 6,
                  background:
                    ann.id === selectedAnnotationId
                      ? 'var(--bg-active)'
                      : 'var(--bg-panel-elevated)',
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
                          : ann.type === 'image' && ann.isSignature
                            ? 'Tanda Tangan'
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
      </div>
    </aside>
  );
};
