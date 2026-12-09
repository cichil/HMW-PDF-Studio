import React from 'react';
import { FilePlus2, FileText, FolderPlus, History, Lock, X } from 'lucide-react';
import { useDocumentStore, type DocumentTabSession } from '@/store/useDocumentStore';

interface DocumentTabsBarProps {
  onOpenMorePdfs: () => void;
  onCreateBlankTab: () => void;
  onRequestCloseTab: (tab: DocumentTabSession) => void;
}

export const DocumentTabsBar: React.FC<DocumentTabsBarProps> = ({
  onOpenMorePdfs,
  onCreateBlankTab,
  onRequestCloseTab,
}) => {
  const tabs = useDocumentStore((s) => s.tabs);
  const activeTabId = useDocumentStore((s) => s.activeTabId);
  const switchTab = useDocumentStore((s) => s.switchTab);
  const setHistoryModalOpen = useDocumentStore((s) => s.setHistoryModalOpen);

  if (tabs.length === 0) return null;

  return (
    <div className="doc-tabs-bar" role="tablist" aria-label="Dokumen PDF Terbuka">
      <div className="doc-tabs-scroll">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              className={`doc-tab-item ${isActive ? 'active' : ''}`}
              title={tab.currentFilePath || tab.documentName}
              onClick={() => switchTab(tab.id)}
              onAuxClick={(e) => {
                // Klik tengah mouse menutup tab seperti browser modern
                if (e.button === 1) {
                  e.preventDefault();
                  onRequestCloseTab(tab);
                }
              }}
            >
              <FileText
                size={14}
                style={{
                  color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                  flexShrink: 0,
                }}
              />

              <span className="doc-tab-title">{tab.documentName}</span>

              {tab.securityConfig.enabled && (
                <span title="Dilindungi Password" style={{ display: 'inline-flex', color: 'var(--accent)' }}>
                  <Lock size={11} />
                </span>
              )}

              <span className="doc-tab-count">{tab.pages.length}</span>

              {tab.isDirty && (
                <span
                  className="doc-tab-dirty-dot"
                  title="Memiliki perubahan yang belum disimpan"
                />
              )}

              <button
                type="button"
                className="doc-tab-close"
                title="Tutup Tab (Ctrl+W)"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestCloseTab(tab);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          className="doc-tab-add-btn"
          onClick={onOpenMorePdfs}
          title="Buka File PDF Baru di Tab Baru (Ctrl+O)"
        >
          <FolderPlus size={14} />
          <span>Buka Tab</span>
        </button>

        <button
          type="button"
          className="doc-tab-add-btn"
          onClick={onCreateBlankTab}
          title="Buat Tab PDF Kosong Baru (Ctrl+N)"
        >
          <FilePlus2 size={14} />
        </button>

        <button
          type="button"
          className="doc-tab-add-btn"
          onClick={() => setHistoryModalOpen(true)}
          title="Buka Riwayat Dokumen (Ctrl+H)"
        >
          <History size={14} />
          <span>Riwayat</span>
        </button>
      </div>
    </div>
  );
};
