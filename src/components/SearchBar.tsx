import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ListFilter,
  ScanText,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import {
  executeSmartDocumentSearch,
  type SearchOcrMode,
  type SearchProgressStatus,
} from '@/lib/smartSearch';

interface SearchBarProps {
  onScrollToPageId: (pageId: string) => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({ onScrollToPageId }) => {
  const searchOpen = useDocumentStore((s) => s.searchOpen);
  const setSearchOpen = useDocumentStore((s) => s.setSearchOpen);
  const pages = useDocumentStore((s) => s.pages);
  const activeTabId = useDocumentStore((s) => s.activeTabId);
  const searchMatches = useDocumentStore((s) => s.searchMatches);
  const activeSearchIndex = useDocumentStore((s) => s.activeSearchIndex);
  const setSearchResults = useDocumentStore((s) => s.setSearchResults);
  const setActiveSearchIndex = useDocumentStore((s) => s.setActiveSearchIndex);
  const stepSearchMatch = useDocumentStore((s) => s.stepSearchMatch);

  const [inputVal, setInputVal] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [fuzzy, setFuzzy] = useState(true);
  const [ocrMode, setOcrMode] = useState<SearchOcrMode>('auto');
  const [showList, setShowList] = useState(true);

  const [searching, setSearching] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<SearchProgressStatus | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
    } else {
      abortRef.current?.abort();
    }
  }, [searchOpen]);

  // Reset saat berpindah tab dokumen
  useEffect(() => {
    abortRef.current?.abort();
    setSearching(false);
    setOcrProgress(null);
  }, [activeTabId]);

  const performSearch = useCallback(
    async (query: string) => {
      abortRef.current?.abort();
      const trimmed = query.trim();
      if (!trimmed) {
        setSearching(false);
        setOcrProgress(null);
        setSearchResults('', []);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setSearching(true);
      setOcrProgress(null);

      try {
        const { matches } = await executeSmartDocumentSearch({
          pages: useDocumentStore.getState().pages,
          query: trimmed,
          options: {
            caseSensitive,
            wholeWord,
            fuzzy,
            ocrMode,
            ocrLang: 'ind+eng',
          },
          signal: controller.signal,
          onProgress: (st) => {
            if (!controller.signal.aborted) {
              setOcrProgress(st);
            }
          },
        });

        if (controller.signal.aborted) return;

        setSearching(false);
        setOcrProgress(null);
        setSearchResults(trimmed, matches);

        if (matches.length > 0) {
          useDocumentStore.getState().setActiveSearchIndex(0);
          onScrollToPageId(matches[0].virtualPageId);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSearching(false);
          setOcrProgress(null);
        }
      }
    },
    [caseSensitive, wholeWord, fuzzy, ocrMode, onScrollToPageId, setSearchResults]
  );

  // Jalankan ulang pencarian secara ter-debounce ketika query atau opsi berubah
  useEffect(() => {
    if (!searchOpen) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    if (!inputVal.trim()) {
      abortRef.current?.abort();
      setSearching(false);
      setOcrProgress(null);
      setSearchResults('', []);
      return;
    }

    debounceTimerRef.current = setTimeout(() => {
      void performSearch(inputVal);
    }, 280);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [inputVal, caseSensitive, wholeWord, fuzzy, ocrMode, pages.length, searchOpen, performSearch, setSearchResults]);

  if (!searchOpen) return null;

  const cycleOcrMode = () => {
    setOcrMode((prev) =>
      prev === 'auto' ? 'force-ocr' : prev === 'force-ocr' ? 'digital-only' : 'auto'
    );
  };

  const ocrModeLabel =
    ocrMode === 'auto'
      ? 'OCR Gambar: Otomatis'
      : ocrMode === 'force-ocr'
        ? 'OCR: Paksa Semua'
        : 'OCR: Mati';

  const ocrHitCount = searchMatches.filter((m) => m.sourceKind === 'ocr').length;

  return (
    <div className="floating-search">
      <div className="search-top-row">
        <Search size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="text"
          className="search-input"
          placeholder="Cari teks atau kata di gambar scan..."
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (searching) return;
              if (searchMatches.length > 0 && inputVal.trim() === useDocumentStore.getState().searchQuery) {
                const targetId = stepSearchMatch(e.shiftKey ? -1 : 1);
                if (targetId) onScrollToPageId(targetId);
              } else {
                if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
                void performSearch(inputVal);
              }
            } else if (e.key === 'Escape') {
              abortRef.current?.abort();
              setSearchOpen(false);
            }
          }}
        />

        <button
          type="button"
          className="mini-icon-btn"
          disabled={searchMatches.length === 0}
          onClick={() => {
            const id = stepSearchMatch(-1);
            if (id) onScrollToPageId(id);
          }}
          title="Hasil Sebelumnya (Shift+Enter)"
        >
          <ChevronUp size={13} />
        </button>

        <button
          type="button"
          className="mini-icon-btn"
          disabled={searchMatches.length === 0}
          onClick={() => {
            const id = stepSearchMatch(1);
            if (id) onScrollToPageId(id);
          }}
          title="Hasil Berikutnya (Enter)"
        >
          <ChevronDown size={13} />
        </button>

        <button
          type="button"
          className="mini-icon-btn"
          onClick={() => {
            abortRef.current?.abort();
            setSearchOpen(false);
          }}
          title="Tutup Pencarian (Esc)"
        >
          <X size={13} />
        </button>
      </div>

      {/* Filter & Opsi Pencarian Pintar + OCR */}
      <div className="search-options-row">
        <button
          type="button"
          className={`search-chip ${ocrMode !== 'digital-only' ? 'active' : ''}`}
          onClick={cycleOcrMode}
          title="Klik untuk mengganti mode pemindaian OCR pada halaman PDF berbentuk gambar/scan"
        >
          <ScanText size={12} />
          <span>{ocrModeLabel}</span>
        </button>

        <button
          type="button"
          className={`search-chip ${fuzzy ? 'active' : ''}`}
          onClick={() => setFuzzy((f) => !f)}
          title="Toleran Salah Baca Scan / Typo (menemukan kata meski 1-2 huruf buram saat di-scan)"
        >
          <Sparkles size={11} />
          <span>Toleran Scan</span>
        </button>

        <button
          type="button"
          className={`search-chip ${caseSensitive ? 'active' : ''}`}
          onClick={() => setCaseSensitive((c) => !c)}
          title="Cocokkan Huruf Besar & Kecil (Case Sensitive)"
        >
          <span>Aa</span>
        </button>

        <button
          type="button"
          className={`search-chip ${wholeWord ? 'active' : ''}`}
          onClick={() => setWholeWord((w) => !w)}
          title="Hanya Cocokkan Kata Utuh"
        >
          <span>Kata Utuh</span>
        </button>

        {searchMatches.length > 0 && (
          <button
            type="button"
            className={`search-chip ${showList ? 'active' : ''}`}
            style={{ marginLeft: 'auto' }}
            onClick={() => setShowList((s) => !s)}
            title="Tampilkan / Sembunyikan Daftar Cuplikan Hasil"
          >
            <ListFilter size={11} />
          </button>
        )}
      </div>

      {/* Indikator Pemindaian OCR Live */}
      {searching && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11.5,
            color: 'var(--accent)',
            fontWeight: 600,
          }}
        >
          <span>{ocrProgress ? ocrProgress.label : 'Mencari di dokumen...'}</span>
          {ocrProgress && (
            <button
              type="button"
              className="search-chip"
              onClick={() => {
                abortRef.current?.abort();
                setSearching(false);
                setOcrProgress(null);
              }}
            >
              Hentikan
            </button>
          )}
        </div>
      )}

      {/* Ringkasan Status Hasil */}
      {!searching && inputVal.trim() && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 11.5,
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            {searchMatches.length > 0
              ? `Hasil ${activeSearchIndex + 1} dari ${searchMatches.length} ditemukan`
              : 'Tidak ditemukan kecocokan'}
          </span>
          {ocrHitCount > 0 && (
            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
              {ocrHitCount} dari gambar OCR
            </span>
          )}
        </div>
      )}

      {/* Daftar Cuplikan Hasil Klik-Langsung */}
      {!searching && showList && searchMatches.length > 0 && (
        <div className="search-results-drawer">
          {searchMatches.slice(0, 60).map((m, idx) => {
            const isCurrent = idx === activeSearchIndex;
            return (
              <button
                key={m.id}
                type="button"
                className={`search-result-item ${isCurrent ? 'active' : ''}`}
                onClick={() => {
                  const pageId = setActiveSearchIndex(idx);
                  if (pageId) onScrollToPageId(pageId);
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    fontSize: 11,
                  }}
                >
                  <strong style={{ color: 'var(--text-primary)' }}>
                    Halaman {m.pageNumber}
                  </strong>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {m.sourceKind === 'ocr' && (
                      <span
                        style={{
                          padding: '0 5px',
                          borderRadius: 4,
                          background: 'var(--accent-soft)',
                          color: 'var(--accent)',
                          fontWeight: 700,
                          fontSize: 10,
                        }}
                      >
                        OCR Gambar
                      </span>
                    )}
                    {m.isFuzzy && (
                      <span
                        style={{
                          padding: '0 5px',
                          borderRadius: 4,
                          background: 'rgba(245, 158, 11, 0.16)',
                          color: 'var(--warning)',
                          fontWeight: 700,
                          fontSize: 10,
                        }}
                      >
                        Mirip
                      </span>
                    )}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    width: '100%',
                  }}
                >
                  {m.snippet}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
