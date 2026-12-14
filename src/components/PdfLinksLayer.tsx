import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, FileSpreadsheet, Mail } from 'lucide-react';
import type { LinkAnnotation, RotationAngle, VirtualPage } from '@/types/pdf';
import {
  getDetectedLinksForPage,
  sanitizePdfHyperlinkUrl,
  type DetectedPdfLink,
} from '@/lib/pdfDirectEditAndLinks';
import { copyPlainTextToClipboard } from '@/lib/textSelectionUtils';
import { useDocumentStore } from '@/store/useDocumentStore';

interface PdfLinksLayerProps {
  page: VirtualPage;
  effectiveRotation: RotationAngle;
  inViewportRange: boolean;
  interactive: boolean;
}

export const PdfLinksLayer: React.FC<PdfLinksLayerProps> = ({
  page,
  effectiveRotation,
  inViewportRange,
  interactive,
}) => {
  const [detectedLinks, setDetectedLinks] = useState<DetectedPdfLink[]>([]);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const pages = useDocumentStore((s) => s.pages);
  const setActivePage = useDocumentStore((s) => s.setActivePage);
  const showToast = useDocumentStore((s) => s.showToast);

  useEffect(() => {
    if (!inViewportRange) {
      setDetectedLinks([]);
      return;
    }
    let alive = true;
    getDetectedLinksForPage(page, effectiveRotation).then((list) => {
      if (alive) {
        setDetectedLinks(list);
      }
    });
    return () => {
      alive = false;
    };
  }, [inViewportRange, page, effectiveRotation, page.annotations]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  if (!inViewportRange || !interactive) return null;

  // Gabungkan hyperlink yang terdeteksi dari PDF/teks dengan anotasi Link yang dibuat pengguna
  const userLinkItems: DetectedPdfLink[] = page.annotations
    .filter((a): a is LinkAnnotation => a.type === 'link')
    .map((a): DetectedPdfLink => {
      if (a.linkKind === 'page') {
        const targetNum = Math.max(1, Math.min(pages.length, a.targetPageNumber || 1));
        return {
          id: `userannot_${a.id}`,
          kind: 'internal-page',
          box: { x: a.x, y: a.y, width: a.width, height: a.height },
          displayTarget: a.label?.trim() || `Halaman ${targetNum}`,
          targetSourcePageIndex: targetNum - 1,
          origin: 'pdf-annotation',
        };
      }
      const sanitized = sanitizePdfHyperlinkUrl(a.url || '');
      return {
        id: `userannot_${a.id}`,
        kind: sanitized?.kind ?? 'external-url',
        box: { x: a.x, y: a.y, width: a.width, height: a.height },
        url: sanitized?.url,
        displayTarget: sanitized?.displayTarget || a.url || 'Tautan belum diisi',
        origin: 'pdf-annotation',
      };
    });

  const allLinks = [...detectedLinks, ...userLinkItems];
  if (allLinks.length === 0) return null;

  const jumpToVirtualPageElement = (targetPageId: string, pageNumLabel: number) => {
    setActivePage(targetPageId, 'single');
    const el = document.querySelector<HTMLElement>(`[data-page-id="${targetPageId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    showToast(`Melompat ke Halaman ${pageNumLabel}`, 'info');
  };

  const handleActivateLink = async (link: DetectedPdfLink, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (link.kind === 'internal-page') {
      if (link.id.startsWith('userannot_') && typeof link.targetSourcePageIndex === 'number') {
        const targetVp = pages[link.targetSourcePageIndex];
        if (targetVp) {
          jumpToVirtualPageElement(targetVp.id, link.targetSourcePageIndex + 1);
          return;
        }
      }

      if (link.targetSourceDocId !== undefined && link.targetSourcePageIndex !== undefined) {
        const idx = pages.findIndex(
          (p) =>
            p.sourceDocId === link.targetSourceDocId &&
            p.sourcePageIndex === link.targetSourcePageIndex
        );
        if (idx >= 0) {
          jumpToVirtualPageElement(pages[idx].id, idx + 1);
          return;
        }
      }
      showToast('Halaman tujuan tautan tidak ditemukan di dokumen saat ini.', 'error');
      return;
    }

    if (!link.url) {
      showToast('URL tautan belum valid.', 'error');
      return;
    }

    if (window.electronAPI?.openExternalUrl) {
      await window.electronAPI.openExternalUrl(link.url);
    } else {
      window.open(link.url, '_blank', 'noopener,noreferrer');
    }
    showToast(
      link.kind === 'email'
        ? `Membuka aplikasi email: ${link.displayTarget}`
        : `Membuka tautan di browser: ${link.displayTarget}`,
      'info'
    );
  };

  const handleCopyLink = async (link: DetectedPdfLink, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const text = link.kind === 'email' ? link.displayTarget : link.url || link.displayTarget;
    const ok = await copyPlainTextToClipboard(text);
    if (ok) {
      setCopiedLinkId(link.id);
      window.setTimeout(() => {
        setCopiedLinkId((prev) => (prev === link.id ? null : prev));
      }, 1500);
      showToast(`Tautan disalin: ${text}`, 'success');
    }
  };

  const scheduleHide = () => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setHoveredLinkId(null);
    }, 220);
  };

  const cancelHide = () => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  return (
    <div className="pdf-links-layer">
      {allLinks.map((link) => {
        const isHovered = hoveredLinkId === link.id;
        const placeBelow = link.box.y < 0.08;

        let resolvedTargetLabel = link.displayTarget;
        if (
          link.kind === 'internal-page' &&
          link.targetSourceDocId &&
          link.targetSourcePageIndex !== undefined
        ) {
          const foundIdx = pages.findIndex(
            (p) =>
              p.sourceDocId === link.targetSourceDocId &&
              p.sourcePageIndex === link.targetSourcePageIndex
          );
          if (foundIdx >= 0) {
            resolvedTargetLabel = `Lompat ke Halaman ${foundIdx + 1}`;
          }
        }

        return (
          <div
            key={link.id}
            className={`pdf-link-hotspot ${isHovered ? 'is-hovered' : ''} ${
              link.origin === 'auto-text' ? 'is-auto-detected' : ''
            }`}
            style={{
              left: `${link.box.x * 100}%`,
              top: `${link.box.y * 100}%`,
              width: `${Math.max(0.012, link.box.width) * 100}%`,
              height: `${Math.max(0.012, link.box.height) * 100}%`,
            }}
            onMouseEnter={() => {
              cancelHide();
              setHoveredLinkId(link.id);
            }}
            onMouseLeave={scheduleHide}
            onClick={(e) => void handleActivateLink(link, e)}
          >
            {isHovered && (
              <div
                className={`pdf-link-preview-pill ${placeBelow ? 'below' : 'above'}`}
                onMouseEnter={cancelHide}
                onMouseLeave={scheduleHide}
                onClick={(e) => e.stopPropagation()}
              >
                <span className="pdf-link-preview-icon">
                  {link.kind === 'email' ? (
                    <Mail size={12} />
                  ) : link.kind === 'internal-page' ? (
                    <FileSpreadsheet size={12} />
                  ) : (
                    <ExternalLink size={12} />
                  )}
                </span>
                <span className="pdf-link-preview-url" title={resolvedTargetLabel}>
                  {resolvedTargetLabel}
                </span>
                <button
                  type="button"
                  className="pdf-link-pill-btn primary"
                  onClick={(e) => void handleActivateLink(link, e)}
                >
                  Buka
                </button>
                {link.kind !== 'internal-page' && (
                  <button
                    type="button"
                    className="pdf-link-pill-btn"
                    onClick={(e) => void handleCopyLink(link, e)}
                    title="Salin alamat tautan"
                  >
                    {copiedLinkId === link.id ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
