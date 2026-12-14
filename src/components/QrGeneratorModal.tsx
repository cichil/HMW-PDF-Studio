import React, { useEffect, useState } from 'react';
import { QrCode, Sparkles, X } from 'lucide-react';
import { generateQrCodeStampDataUrl } from '@/lib/pdfQrTools';
import { useDocumentStore } from '@/store/useDocumentStore';

const QR_COLOR_PRESETS = [
  { label: 'Tinta Hitam', hex: '#15161b' },
  { label: 'Biru Resmi', hex: '#1d4ed8' },
  { label: 'Hijau TTE', hex: '#047857' },
  { label: 'Merah Marun', hex: '#991b1b' },
];

export const QrGeneratorModal: React.FC = () => {
  const isOpen = useDocumentStore((s) => s.qrModalOpen);
  const setOpen = useDocumentStore((s) => s.setQrModalOpen);
  const setPendingStampImage = useDocumentStore((s) => s.setPendingStampImage);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const setEditModeOpen = useDocumentStore((s) => s.setEditModeOpen);
  const showToast = useDocumentStore((s) => s.showToast);

  const [content, setContent] = useState('https://');
  const [caption, setCaption] = useState('');
  const [darkColor, setDarkColor] = useState('#15161b');
  const [showFrame, setShowFrame] = useState(true);
  const [previewUrl, setPreviewUrl] = useState('');
  const [aspectRatio, setAspectRatio] = useState(1);

  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      generateQrCodeStampDataUrl({
        content: content.trim() || 'https://hmwstudios.id',
        darkColor,
        caption,
        showFrame,
      }).then((res) => {
        if (alive) {
          setPreviewUrl(res.dataUrl);
          setAspectRatio(res.aspectRatio);
        }
      });
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, content, caption, darkColor, showFrame]);

  if (!isOpen) return null;

  const handleApplyQrToPage = async () => {
    const trimmed = content.trim();
    if (!trimmed || trimmed === 'https://') {
      showToast('Masukkan link URL, nomor WhatsApp, atau teks isi QR Code terlebih dahulu.', 'error');
      return;
    }
    const built = await generateQrCodeStampDataUrl({
      content: trimmed,
      darkColor,
      caption,
      showFrame,
      errorCorrectionLevel: 'H',
    });
    setEditModeOpen(true);
    setPendingStampImage({
      dataUrl: built.dataUrl,
      mimeType: 'image/png',
      aspectRatio: built.aspectRatio || aspectRatio,
      isStamp: true,
      isQrCode: true,
    });
    setActiveTool('stamp');
    setOpen(false);
    showToast('Klik pada posisi mana saja di halaman PDF untuk menempelkan QR Code.', 'info');
  };

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div className="modal-card" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                background: '#cfe3ff',
                color: '#1d4ed8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <QrCode size={18} />
            </div>
            <div>
              <h3 className="display-tight" style={{ fontSize: 16, fontWeight: 800 }}>
                Buat &amp; Tempel QR Code (100% Offline)
              </h3>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Untuk link lampiran Google Drive, validasi surat, WhatsApp, atau lokasi
              </div>
            </div>
          </div>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <label className="prop-label" style={{ display: 'block', marginBottom: 5 }}>
              Isi QR Code (URL Link, Nomor WA `https://wa.me/628...`, atau Teks Verifikasi)
            </label>
            <input
              type="text"
              className="prop-input"
              style={{ width: '100%' }}
              placeholder="https://drive.google.com/... atau teks resmi"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              autoFocus
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label className="prop-label" style={{ display: 'block', marginBottom: 5 }}>
                Label Bawah QR (Opsional)
              </label>
              <input
                type="text"
                className="prop-input"
                style={{ width: '100%' }}
                placeholder="Mis. Scan Lampiran / TTE"
                maxLength={32}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
            </div>

            <div>
              <label className="prop-label" style={{ display: 'block', marginBottom: 5 }}>
                Warna Tinta QR
              </label>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', height: 34 }}>
                {QR_COLOR_PRESETS.map((p) => (
                  <button
                    key={p.hex}
                    type="button"
                    title={p.label}
                    className={`swatch-btn ${darkColor === p.hex ? 'active' : ''}`}
                    style={{ background: p.hex }}
                    onClick={() => setDarkColor(p.hex)}
                  />
                ))}
                <input
                  type="color"
                  value={darkColor}
                  onChange={(e) => setDarkColor(e.target.value)}
                  style={{ width: 28, height: 28, borderRadius: 8, cursor: 'pointer' }}
                />
              </div>
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={showFrame}
              onChange={(e) => setShowFrame(e.target.checked)}
            />
            <span>Gunakan bingkai kapsul rapi di sekeliling QR Code</span>
          </label>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
              borderRadius: 22,
              background: 'var(--bg-input-glass)',
              border: '1px solid var(--border-subtle)',
              gap: 8,
            }}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Pratinjau QR Code"
                style={{ maxHeight: 175, width: 'auto', borderRadius: 12 }}
              />
            ) : (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Membuat pratinjau...</span>
            )}
            <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>
              Resolusi Cetak Tajam 600 DPI (Error Correction Level H)
            </span>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="tb-btn" onClick={() => setOpen(false)}>
            Batal
          </button>
          <button type="button" className="tb-btn primary" onClick={() => void handleApplyQrToPage()}>
            <Sparkles size={14} />
            <span>Tempel QR ke Halaman</span>
          </button>
        </div>
      </div>
    </div>
  );
};
