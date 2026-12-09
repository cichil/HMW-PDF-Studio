import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, LockOpen, Save, ShieldCheck, X } from 'lucide-react';
import { useDocumentStore, createDefaultSecurityConfig } from '@/store/useDocumentStore';
import type { PdfSecurityConfig } from '@/types/pdf';

interface ProtectPdfModalProps {
  onSaveNow: (forceSaveAs: boolean) => Promise<void>;
}

export const ProtectPdfModal: React.FC<ProtectPdfModalProps> = ({ onSaveNow }) => {
  const open = useDocumentStore((s) => s.protectModalOpen);
  const setOpen = useDocumentStore((s) => s.setProtectModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const securityConfig = useDocumentStore((s) => s.securityConfig);
  const setSecurityConfig = useDocumentStore((s) => s.setSecurityConfig);
  const showToast = useDocumentStore((s) => s.showToast);

  const [userPassword, setUserPassword] = useState('');
  const [confirmUserPassword, setConfirmUserPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const [algorithm, setAlgorithm] = useState<'AES-256' | 'AES-128'>('AES-256');
  const [allowPrinting, setAllowPrinting] = useState<
    'highResolution' | 'lowResolution' | false
  >('highResolution');
  const [allowCopying, setAllowCopying] = useState(true);
  const [allowModifying, setAllowModifying] = useState(true);
  const [allowAnnotatingAndForms, setAllowAnnotatingAndForms] = useState(true);

  useEffect(() => {
    if (!open) return;
    setUserPassword(securityConfig.userPassword);
    setConfirmUserPassword(securityConfig.userPassword);
    setOwnerPassword(
      securityConfig.ownerPassword !== securityConfig.userPassword
        ? securityConfig.ownerPassword
        : ''
    );
    setAlgorithm(securityConfig.algorithm || 'AES-256');
    setAllowPrinting(securityConfig.allowPrinting);
    setAllowCopying(securityConfig.allowCopying);
    setAllowModifying(securityConfig.allowModifying);
    setAllowAnnotatingAndForms(securityConfig.allowAnnotatingAndForms);
  }, [open, securityConfig]);

  if (!open || pages.length === 0) return null;

  const validateAndBuildConfig = (): PdfSecurityConfig | null => {
    const cleanUser = userPassword.trim();
    const cleanOwner = ownerPassword.trim();

    if (!cleanUser && !cleanOwner) {
      showToast('Masukkan minimal Password Buka Dokumen untuk mengunci PDF.', 'error');
      return null;
    }

    if (cleanUser && cleanUser !== confirmUserPassword.trim()) {
      showToast('Konfirmasi password buka dokumen tidak cocok.', 'error');
      return null;
    }

    return {
      enabled: true,
      userPassword: cleanUser,
      ownerPassword: cleanOwner || cleanUser,
      algorithm,
      allowPrinting,
      allowCopying,
      allowModifying,
      allowAnnotatingAndForms,
    };
  };

  const handleApplyOnly = () => {
    const next = validateAndBuildConfig();
    if (!next) return;
    setSecurityConfig(next);
    showToast('Proteksi password aktif. Klik Simpan untuk menulis file terenkripsi.', 'success');
    setOpen(false);
  };

  const handleApplyAndSaveAs = async () => {
    const next = validateAndBuildConfig();
    if (!next) return;
    setSecurityConfig(next);
    setOpen(false);
    await onSaveNow(true);
  };

  const handleRemoveProtection = async (saveImmediately: boolean) => {
    setSecurityConfig(createDefaultSecurityConfig());
    setOpen(false);
    if (saveImmediately) {
      await onSaveNow(true);
    } else {
      showToast('Proteksi password dihapus untuk penyimpanan berikutnya.', 'info');
    }
  };

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>
              Proteksi Password &amp; Izin Dokumen PDF
            </h3>
          </div>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {/* Banner Status Proteksi Saat Ini */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              background: securityConfig.enabled
                ? 'var(--accent-soft)'
                : 'var(--bg-panel-elevated)',
              border: `1px solid ${
                securityConfig.enabled ? 'var(--accent)' : 'var(--border-subtle)'
              }`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {securityConfig.enabled ? (
                <Lock size={16} style={{ color: 'var(--accent)' }} />
              ) : (
                <LockOpen size={16} style={{ color: 'var(--text-muted)' }} />
              )}
              <div>
                <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                  {securityConfig.enabled
                    ? `Proteksi Password Aktif (${securityConfig.algorithm})`
                    : 'Dokumen Tidak Dikunci Password'}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {securityConfig.enabled
                    ? 'Anda dapat mengubah password atau menghapus kunci password PDF ini.'
                    : 'Tambahkan password enkripsi AES-256 agar hanya pemilik password yang bisa membuka.'}
                </div>
              </div>
            </div>

            {securityConfig.enabled && (
              <button
                type="button"
                className="tb-btn danger"
                style={{ border: '1px solid var(--border-strong)', height: 28, fontSize: 11.5 }}
                onClick={() => void handleRemoveProtection(true)}
                title="Hapus password dan simpan salinan PDF tanpa kunci"
              >
                <LockOpen size={13} />
                <span>Buka Kunci &amp; Simpan</span>
              </button>
            )}
          </div>

          {/* Input Password Buka Dokumen */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="prop-label" style={{ fontWeight: 600 }}>
                Password Buka Dokumen (Wajib saat PDF dibuka):
              </label>
              <button
                type="button"
                className="tb-btn"
                style={{ height: 24, fontSize: 11, padding: '0 6px' }}
                onClick={() => setShowPasswords((s) => !s)}
              >
                {showPasswords ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showPasswords ? 'Sembunyikan' : 'Tampilkan'}</span>
              </button>
            </div>

            <input
              type={showPasswords ? 'text' : 'password'}
              className="prop-input"
              placeholder="Masukkan password utama..."
              value={userPassword}
              onChange={(e) => setUserPassword(e.target.value)}
            />

            <input
              type={showPasswords ? 'text' : 'password'}
              className="prop-input"
              placeholder="Ulangi konfirmasi password utama..."
              value={confirmUserPassword}
              onChange={(e) => setConfirmUserPassword(e.target.value)}
            />
          </div>

          {/* Password Pemilik / Master Opsional */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label className="prop-label" style={{ fontWeight: 600 }}>
              Password Izin / Master (Opsional):
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              className="prop-input"
              placeholder="Kosongkan jika sama dengan password buka dokumen"
              value={ownerPassword}
              onChange={(e) => setOwnerPassword(e.target.value)}
            />
          </div>

          {/* Algoritma & Izin */}
          <div className="prop-row">
            <span className="prop-label" style={{ fontWeight: 600 }}>
              Standar Enkripsi:
            </span>
            <select
              className="prop-select"
              value={algorithm}
              onChange={(e) => setAlgorithm(e.target.value as 'AES-256' | 'AES-128')}
            >
              <option value="AES-256">AES-256 Bit (Keamanan Tinggi Modern)</option>
              <option value="AES-128">AES-128 Bit (Kompatibilitas Viewer Lama)</option>
            </select>
          </div>

          <div className="prop-row">
            <span className="prop-label" style={{ fontWeight: 600 }}>
              Izin Cetak (Print):
            </span>
            <select
              className="prop-select"
              value={allowPrinting === false ? 'none' : allowPrinting}
              onChange={(e) => {
                const v = e.target.value;
                setAllowPrinting(
                  v === 'none' ? false : (v as 'highResolution' | 'lowResolution')
                );
              }}
            >
              <option value="highResolution">Izinkan Cetak Kualitas Tinggi</option>
              <option value="lowResolution">Cetak Resolusi Rendah Saja</option>
              <option value="none">Tidak Diizinkan Cetak</option>
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={allowCopying}
                onChange={(e) => setAllowCopying(e.target.checked)}
              />
              <span>Izinkan menyalin teks &amp; gambar (Copy)</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={allowModifying}
                onChange={(e) => setAllowModifying(e.target.checked)}
              />
              <span>Izinkan modifikasi isi &amp; susunan halaman</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={allowAnnotatingAndForms}
                onChange={(e) => setAllowAnnotatingAndForms(e.target.checked)}
              />
              <span>Izinkan anotasi, tanda tangan &amp; pengisian formulir</span>
            </label>
          </div>
        </div>

        <div className="modal-footer">
          {securityConfig.enabled && (
            <button
              type="button"
              className="tb-btn danger"
              style={{ marginRight: 'auto' }}
              onClick={() => void handleRemoveProtection(false)}
            >
              Nonaktifkan Password
            </button>
          )}
          <button type="button" className="tb-btn" onClick={() => setOpen(false)}>
            Batal
          </button>
          <button type="button" className="tb-btn" onClick={handleApplyOnly}>
            <Lock size={14} />
            <span>Terapkan</span>
          </button>
          <button
            type="button"
            className="tb-btn primary"
            onClick={() => void handleApplyAndSaveAs()}
          >
            <Save size={15} />
            <span>Kunci &amp; Simpan PDF...</span>
          </button>
        </div>
      </div>
    </div>
  );
};
