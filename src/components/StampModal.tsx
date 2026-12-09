import React, { useMemo, useState } from 'react';
import { Check, Stamp, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import {
  BUSINESS_STAMP_PRESETS,
  renderBusinessStampPngDataUrl,
} from '@/lib/stampGenerator';

const STAMP_COLORS = ['#15803d', '#059669', '#1d4ed8', '#dc2626', '#d97706', '#15161b'];

export const StampModal: React.FC = () => {
  const open = useDocumentStore((s) => s.stampModalOpen);
  const setOpen = useDocumentStore((s) => s.setStampModalOpen);
  const setPendingStampImage = useDocumentStore((s) => s.setPendingStampImage);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);

  const [title, setTitle] = useState('LUNAS');
  const [subtitle, setSubtitle] = useState('PEMBAYARAN DITERIMA');
  const [color, setColor] = useState('#15803d');
  const [includeDate, setIncludeDate] = useState(true);
  const [borderStyle, setBorderStyle] = useState<'double-border' | 'pill-badge'>('double-border');

  const preview = useMemo(() => {
    if (!open) return null;
    return renderBusinessStampPngDataUrl({
      title,
      subtitle,
      color,
      includeDate,
      borderStyle,
    });
  }, [open, title, subtitle, color, includeDate, borderStyle]);

  if (!open) return null;

  const handlePlaceStamp = () => {
    const rendered =
      preview ??
      renderBusinessStampPngDataUrl({
        title,
        subtitle,
        color,
        includeDate,
        borderStyle,
      });

    setPendingStampImage({
      dataUrl: rendered.dataUrl,
      mimeType: 'image/png',
      aspectRatio: rendered.aspectRatio,
      isStamp: true,
    });
    setActiveTool('stamp');
    setOpen(false);
  };

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div className="modal-card" style={{ maxWidth: 590 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Stamp size={18} />
            <h3 style={{ fontSize: 16, fontWeight: 800 }}>Pustaka Stempel Bisnis Instan</h3>
          </div>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {/* Preset Stempel Siap Pakai */}
          <div>
            <div className="prop-label" style={{ fontWeight: 700, marginBottom: 7 }}>
              Pilih Stempel Siap Pakai:
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {BUSINESS_STAMP_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`search-chip ${title === p.label ? 'active' : ''}`}
                  onClick={() => {
                    setTitle(p.label);
                    setSubtitle(p.subLabel);
                    setColor(p.color);
                    setBorderStyle(p.badgeStyle);
                  }}
                >
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 9999,
                      background: p.color,
                    }}
                  />
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span className="prop-label">Tulisan Utama:</span>
              <input
                type="text"
                className="prop-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Misal: DISETUJUI"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span className="prop-label">Sub-Keterangan (Opsional):</span>
              <input
                type="text"
                className="prop-input"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Misal: DIVISI KEUANGAN"
              />
            </div>
          </div>

          <div className="prop-row">
            <span className="prop-label">Warna Tinta &amp; Bingkai:</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div className="color-swatches">
                {STAMP_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch-btn ${color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
              <select
                className="prop-select"
                value={borderStyle}
                onChange={(e) =>
                  setBorderStyle(e.target.value as 'double-border' | 'pill-badge')
                }
              >
                <option value="double-border">Bingkai Ganda Resmi</option>
                <option value="pill-badge">Kapsul Modern</option>
              </select>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
            <input
              type="checkbox"
              checked={includeDate}
              onChange={(e) => setIncludeDate(e.target.checked)}
            />
            <span>Sertakan Tanggal Hari Ini secara otomatis pada stempel</span>
          </label>

          {/* Pratinjau Stempel */}
          {preview && (
            <div
              className="sig-canvas-wrap"
              style={{ padding: 18, minHeight: 112, background: 'rgba(255,255,255,0.85)' }}
            >
              <img
                src={preview.dataUrl}
                alt="Pratinjau Stempel"
                style={{ maxHeight: 84, maxWidth: '86%', objectFit: 'contain' }}
              />
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="tb-btn" onClick={() => setOpen(false)}>
            Batal
          </button>
          <button type="button" className="tb-btn primary" onClick={handlePlaceStamp}>
            <Check size={14} />
            <span>Gunakan &amp; Tempel Stempel</span>
          </button>
        </div>
      </div>
    </div>
  );
};
