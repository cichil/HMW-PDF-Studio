import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, X } from 'lucide-react';

export interface PasswordPromptState {
  fileName: string;
  incorrectAttempt: boolean;
  resolve: (password: string | null) => void;
}

interface PasswordPromptModalProps {
  promptState: PasswordPromptState | null;
}

export const PasswordPromptModal: React.FC<PasswordPromptModalProps> = ({ promptState }) => {
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (promptState) {
      setPassword('');
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [promptState]);

  if (!promptState) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    promptState.resolve(password);
  };

  return (
    <div className="modal-overlay" onClick={() => promptState.resolve(null)}>
      <div
        className="modal-card"
        style={{ maxWidth: 440 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={18} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>Dokumen Dilindungi Password</h3>
          </div>
          <button
            type="button"
            className="mini-icon-btn"
            onClick={() => promptState.resolve(null)}
          >
            <X size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Masukkan password untuk membuka dokumen{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{promptState.fileName}</strong>:
            </p>

            {promptState.incorrectAttempt && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--danger-soft)',
                  color: 'var(--danger)',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                Password yang dimasukkan salah. Silakan periksa kembali dan coba lagi.
              </div>
            )}

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                ref={inputRef}
                type={showPass ? 'text' : 'password'}
                className="prop-input"
                style={{ width: '100%', paddingRight: 38, height: 36 }}
                placeholder="Ketik password PDF..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 8,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                }}
                title={showPass ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="tb-btn"
              onClick={() => promptState.resolve(null)}
            >
              Batal / Lewati
            </button>
            <button
              type="submit"
              className="tb-btn primary"
              disabled={password.length === 0}
            >
              <KeyRound size={15} />
              <span>Buka Dokumen</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
