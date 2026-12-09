import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, Trash2, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';

const INK_COLORS = [
  { label: 'Hitam', hex: '#0f172a' },
  { label: 'Biru Tinta', hex: '#1d4ed8' },
  { label: 'Merah', hex: '#b91c1c' },
];

function cropCanvasToContent(sourceCanvas: HTMLCanvasElement): {
  dataUrl: string;
  aspectRatio: number;
} | null {
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return null;
  const { width, height } = sourceCanvas;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let hasPixel = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = imgData[(y * width + x) * 4 + 3];
      if (alpha > 12) {
        hasPixel = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!hasPixel) return null;

  const pad = 10;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + pad * 2);

  const cropped = document.createElement('canvas');
  cropped.width = Math.max(1, sw);
  cropped.height = Math.max(1, sh);
  const cctx = cropped.getContext('2d');
  if (!cctx) return null;
  cctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  return {
    dataUrl: cropped.toDataURL('image/png'),
    aspectRatio: sw / Math.max(1, sh),
  };
}

export const SignatureModal: React.FC = () => {
  const open = useDocumentStore((s) => s.signatureModalOpen);
  const setOpen = useDocumentStore((s) => s.setSignatureModalOpen);
  const savedSignatures = useDocumentStore((s) => s.savedSignatures);
  const addSavedSignature = useDocumentStore((s) => s.addSavedSignature);
  const removeSavedSignature = useDocumentStore((s) => s.removeSavedSignature);
  const setPendingStampImage = useDocumentStore((s) => s.setPendingStampImage);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const showToast = useDocumentStore((s) => s.showToast);

  const [mode, setMode] = useState<'draw' | 'type'>('draw');
  const [inkColor, setInkColor] = useState('#0f172a');
  const [typedName, setTypedName] = useState('');
  const [saveToLibrary, setSaveToLibrary] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open || mode !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [open, mode]);

  if (!open) return null;

  const clearPad = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const activateSignatureDataUrl = (dataUrl: string, aspectRatio: number) => {
    if (saveToLibrary) {
      addSavedSignature(dataUrl);
    }
    setPendingStampImage({
      dataUrl,
      mimeType: 'image/png',
      aspectRatio,
      isSignature: true,
    });
    setActiveTool('signature');
    setOpen(false);
  };

  const handleUseSignature = () => {
    if (mode === 'draw') {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const result = cropCanvasToContent(canvas);
      if (!result) {
        showToast('Silakan gambar tanda tangan terlebih dahulu.', 'error');
        return;
      }
      activateSignatureDataUrl(result.dataUrl, result.aspectRatio);
      return;
    }

    if (!typedName.trim()) {
      showToast('Ketik nama untuk tanda tangan terlebih dahulu.', 'error');
      return;
    }

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = 640;
    tempCanvas.height = 180;
    const ctx = tempCanvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
    ctx.fillStyle = inkColor;
    ctx.font = 'italic 64px "Segoe Script", "Brush Script MT", Georgia, cursive';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedName.trim(), 24, 92);

    const cropped = cropCanvasToContent(tempCanvas);
    if (!cropped) return;
    activateSignatureDataUrl(cropped.dataUrl, cropped.aspectRatio);
  };

  const handlePickSaved = (dataUrl: string) => {
    const img = new Image();
    img.onload = () => {
      const ratio = Math.max(0.3, img.naturalWidth / Math.max(1, img.naturalHeight));
      setPendingStampImage({
        dataUrl,
        mimeType: 'image/png',
        aspectRatio: ratio,
        isSignature: true,
      });
      setActiveTool('signature');
      setOpen(false);
    };
    img.src = dataUrl;
  };

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Buat &amp; Pilih Tanda Tangan</h3>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`tb-btn ${mode === 'draw' ? 'active' : ''}`}
              onClick={() => setMode('draw')}
            >
              Gambar Manual
            </button>
            <button
              type="button"
              className={`tb-btn ${mode === 'type' ? 'active' : ''}`}
              onClick={() => setMode('type')}
            >
              Ketik Nama
            </button>
          </div>

          <div className="prop-row">
            <span className="prop-label">Warna Tinta:</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {INK_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className={`tb-btn ${inkColor === c.hex ? 'active' : ''}`}
                  onClick={() => setInkColor(c.hex)}
                >
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      background: c.hex,
                    }}
                  />
                  <span style={{ fontSize: 12 }}>{c.label}</span>
                </button>
              ))}
            </div>
          </div>

          {mode === 'draw' ? (
            <>
              <div className="sig-canvas-wrap">
                <canvas
                  ref={canvasRef}
                  width={500}
                  height={180}
                  style={{ width: '100%', height: 180, cursor: 'crosshair', touchAction: 'none' }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drawingRef.current = true;
                    lastPtRef.current = getCanvasPoint(e);
                  }}
                  onPointerMove={(e) => {
                    if (!drawingRef.current || !canvasRef.current || !lastPtRef.current) return;
                    const ctx = canvasRef.current.getContext('2d');
                    if (!ctx) return;
                    const pt = getCanvasPoint(e);
                    ctx.strokeStyle = inkColor;
                    ctx.lineWidth = 3.2;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    ctx.beginPath();
                    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
                    ctx.lineTo(pt.x, pt.y);
                    ctx.stroke();
                    lastPtRef.current = pt;
                  }}
                  onPointerUp={() => {
                    drawingRef.current = false;
                    lastPtRef.current = null;
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Gunakan mouse, touchpad, atau pena stylus di area putih
                </span>
                <button type="button" className="tb-btn" onClick={clearPad}>
                  <Eraser size={14} />
                  <span>Bersihkan</span>
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                type="text"
                className="prop-input"
                placeholder="Ketik nama lengkap Anda..."
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                autoFocus
              />
              <div
                className="sig-canvas-wrap"
                style={{
                  height: 110,
                  color: inkColor,
                  fontFamily: '"Segoe Script", "Brush Script MT", Georgia, cursive',
                  fontSize: 38,
                  fontStyle: 'italic',
                }}
              >
                {typedName.trim() || 'Pratinjau Tanda Tangan'}
              </div>
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={saveToLibrary}
              onChange={(e) => setSaveToLibrary(e.target.checked)}
            />
            <span>Simpan tanda tangan ini untuk dokumen berikutnya</span>
          </label>

          {savedSignatures.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="prop-title">Tanda Tangan Tersimpan (Klik untuk Pakai)</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {savedSignatures.map((sigUrl, i) => (
                  <div
                    key={i}
                    onClick={() => handlePickSaved(sigUrl)}
                    style={{
                      position: 'relative',
                      background: '#ffffff',
                      borderRadius: 8,
                      padding: 8,
                      height: 64,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      border: '1px solid var(--border-strong)',
                    }}
                  >
                    <img
                      src={sigUrl}
                      alt={`Tanda tangan ${i + 1}`}
                      style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                    />
                    <button
                      type="button"
                      className="mini-icon-btn danger"
                      style={{ position: 'absolute', top: 4, right: 4, width: 18, height: 18 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeSavedSignature(sigUrl);
                      }}
                    >
                      <Trash2 size={10} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="tb-btn" onClick={() => setOpen(false)}>
            Batal
          </button>
          <button type="button" className="tb-btn primary" onClick={handleUseSignature}>
            <Check size={15} />
            <span>Gunakan Tanda Tangan</span>
          </button>
        </div>
      </div>
    </div>
  );
};
