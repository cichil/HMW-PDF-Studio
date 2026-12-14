import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Mail,
  Video,
  X,
} from 'lucide-react';
import type { LinkAnnotation, RotationAngle, VirtualPage } from '@/types/pdf';
import {
  getDetectedLinksAndZoomForPage,
  sanitizePdfHyperlinkUrl,
  type DetectedPdfLink,
  type DetectedZoomMeeting,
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
  const [zoomMeetings, setZoomMeetings] = useState<DetectedZoomMeeting[]>([]);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [hoveredZoomKey, setHoveredZoomKey] = useState<string | null>(null);
  const [pinnedZoomPanelOpen, setPinnedZoomPanelOpen] = useState(false);
  const [copiedTokenKey, setCopiedTokenKey] = useState<string | null>(null);
  const [ocrRefreshTick, setOcrRefreshTick] = useState(0);

  const hideLinkTimerRef = useRef<number | null>(null);
  const hideZoomTimerRef = useRef<number | null>(null);

  const pages = useDocumentStore((s) => s.pages);
  const setActivePage = useDocumentStore((s) => s.setActivePage);
  const showToast = useDocumentStore((s) => s.showToast);

  useEffect(() => {
    const onOcrUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ sourceDocId?: string; sourcePageIndex?: number }>).detail;
      if (
        !detail ||
        (detail.sourceDocId === page.sourceDocId &&
          detail.sourcePageIndex === page.sourcePageIndex)
      ) {
        setOcrRefreshTick((n) => n + 1);
      }
    };
    window.addEventListener('hmw:ocr-page-updated', onOcrUpdated);
    return () => window.removeEventListener('hmw:ocr-page-updated', onOcrUpdated);
  }, [page.sourceDocId, page.sourcePageIndex]);

  useEffect(() => {
    if (!inViewportRange) {
      setDetectedLinks([]);
      setZoomMeetings([]);
      return;
    }
    let alive = true;
    getDetectedLinksAndZoomForPage(page, effectiveRotation).then((res) => {
      if (alive) {
        setDetectedLinks(res.links);
        setZoomMeetings(res.zoomMeetings);
      }
    });
    return () => {
      alive = false;
    };
  }, [inViewportRange, page, effectiveRotation, page.annotations, ocrRefreshTick]);

  useEffect(() => {
    return () => {
      if (hideLinkTimerRef.current) window.clearTimeout(hideLinkTimerRef.current);
      if (hideZoomTimerRef.current) window.clearTimeout(hideZoomTimerRef.current);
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
  if (allLinks.length === 0 && zoomMeetings.length === 0) return null;

  const markCopied = (key: string) => {
    setCopiedTokenKey(key);
    window.setTimeout(() => {
      setCopiedTokenKey((prev) => (prev === key ? null : prev));
    }, 1600);
  };

  const jumpToVirtualPageElement = (targetPageId: string, pageNumLabel: number) => {
    setActivePage(targetPageId, 'single');
    const el = document.querySelector<HTMLElement>(`[data-page-id="${targetPageId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    showToast(`Melompat ke Halaman ${pageNumLabel}`, 'info');
  };

  const openExternalSafely = async (url: string) => {
    if (window.electronAPI?.openExternalUrl) {
      await window.electronAPI.openExternalUrl(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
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

    await openExternalSafely(link.url);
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
      markCopied(link.id);
      showToast(`Tautan disalin: ${text}`, 'success');
    }
  };

  const handleJoinZoomMeeting = async (meeting: DetectedZoomMeeting, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (meeting.passcode) {
      await copyPlainTextToClipboard(meeting.passcode);
    }
    await openExternalSafely(meeting.joinUrl);
    if (meeting.passcode) {
      showToast(
        `Membuka Zoom • Passcode "${meeting.passcode}" otomatis disalin (tinggal Ctrl+V di Zoom)!`,
        'success'
      );
    } else {
      showToast(
        `Membuka Rapat Zoom (${meeting.meetingIdFormatted || meeting.joinUrl})...`,
        'info'
      );
    }
  };

  const handleCopyZoomValue = async (
    value: string,
    label: string,
    tokenKey: string,
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const ok = await copyPlainTextToClipboard(value);
    if (ok) {
      markCopied(tokenKey);
      showToast(`${label} disalin: ${value}`, 'success');
    }
  };

  const scheduleHideLink = () => {
    if (hideLinkTimerRef.current) window.clearTimeout(hideLinkTimerRef.current);
    hideLinkTimerRef.current = window.setTimeout(() => setHoveredLinkId(null), 220);
  };

  const cancelHideLink = () => {
    if (hideLinkTimerRef.current) {
      window.clearTimeout(hideLinkTimerRef.current);
      hideLinkTimerRef.current = null;
    }
  };

  const scheduleHideZoom = () => {
    if (hideZoomTimerRef.current) window.clearTimeout(hideZoomTimerRef.current);
    hideZoomTimerRef.current = window.setTimeout(() => setHoveredZoomKey(null), 260);
  };

  const cancelHideZoom = () => {
    if (hideZoomTimerRef.current) {
      window.clearTimeout(hideZoomTimerRef.current);
      hideZoomTimerRef.current = null;
    }
  };

  const renderZoomMeetingCardContent = (meeting: DetectedZoomMeeting, keyPrefix: string) => (
    <>
      <div className="pdf-zoom-card-header">
        <span className="pdf-zoom-badge">
          <Video size={11} />
          <span>Rapat Zoom Terdeteksi</span>
        </span>
        <button
          type="button"
          className="pdf-link-pill-btn"
          title="Salin link rapat Zoom"
          onClick={(e) =>
            void handleCopyZoomValue(
              meeting.joinUrl,
              'Link Zoom',
              `${keyPrefix}_url`,
              e
            )
          }
        >
          {copiedTokenKey === `${keyPrefix}_url` ? <Check size={11} /> : <Copy size={11} />}
        </button>
      </div>

      {meeting.meetingIdFormatted && (
        <div className="pdf-zoom-row">
          <span className="pdf-zoom-label">Meeting ID</span>
          <code className="pdf-zoom-code">{meeting.meetingIdFormatted}</code>
          <button
            type="button"
            className="pdf-link-pill-btn"
            onClick={(e) =>
              void handleCopyZoomValue(
                meeting.meetingIdDigits || meeting.meetingIdFormatted!,
                'Meeting ID Zoom',
                `${keyPrefix}_id`,
                e
              )
            }
          >
            {copiedTokenKey === `${keyPrefix}_id` ? 'Tersalin!' : 'Salin ID'}
          </button>
        </div>
      )}

      {meeting.passcode && (
        <div className="pdf-zoom-row">
          <span className="pdf-zoom-label">
            <KeyRound size={11} style={{ marginRight: 3, verticalAlign: '-1px' }} />
            Passcode
          </span>
          <code className="pdf-zoom-code passcode">{meeting.passcode}</code>
          <button
            type="button"
            className="pdf-link-pill-btn"
            onClick={(e) =>
              void handleCopyZoomValue(
                meeting.passcode!,
                'Passcode Zoom',
                `${keyPrefix}_pwd`,
                e
              )
            }
          >
            {copiedTokenKey === `${keyPrefix}_pwd` ? 'Tersalin!' : 'Salin Sandi'}
          </button>
        </div>
      )}

      <button
        type="button"
        className="pdf-zoom-join-btn"
        onClick={(e) => void handleJoinZoomMeeting(meeting, e)}
      >
        <Video size={13} />
        <span>
          {meeting.passcode
            ? 'Gabung Zoom (+ Salin Passcode)'
            : 'Gabung Rapat Zoom Sekarang'}
        </span>
      </button>
    </>
  );

  return (
    <div className="pdf-links-layer">
      {/* Lencana Pintar Rapat Zoom di Pojok Kanan Atas Halaman bila Undangan Zoom Terdeteksi */}
      {zoomMeetings.length > 0 && (
        <div className="pdf-zoom-page-corner">
          <button
            type="button"
            className={`pdf-zoom-corner-pill ${pinnedZoomPanelOpen ? 'is-open' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              setPinnedZoomPanelOpen((v) => !v);
            }}
            title="Undangan Rapat Zoom terdeteksi di halaman ini — klik untuk lihat Meeting ID, Passcode & Gabung 1-Klik"
          >
            <Video size={12} />
            <span>
              Zoom Meeting
              {zoomMeetings[0].passcode ? ' • ID & Passcode' : ''}
            </span>
          </button>

          {pinnedZoomPanelOpen && (
            <div
              className="pdf-zoom-pinned-drawer"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pdf-zoom-drawer-top">
                <span>Undangan Zoom di Halaman Ini ({zoomMeetings.length})</span>
                <button
                  type="button"
                  className="mini-icon-btn"
                  style={{ width: 20, height: 20 }}
                  onClick={() => setPinnedZoomPanelOpen(false)}
                >
                  <X size={11} />
                </button>
              </div>
              {zoomMeetings.map((zm, zIdx) => (
                <div key={zm.id} className="pdf-zoom-drawer-item">
                  {renderZoomMeetingCardContent(zm, `pin_${zIdx}_${zm.id}`)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Hotspot Inline Rapat Zoom (Link Zoom, Meeting ID & Passcode langsung di teks PDF) */}
      {zoomMeetings.flatMap((meeting) =>
        meeting.hotspots.map((hs, hsIdx) => {
          const hsKey = `${meeting.id}_${hs.role}_${hsIdx}`;
          const isHovered = hoveredZoomKey === hsKey;
          const placeBelow = hs.box.y < 0.22;

          return (
            <div
              key={hsKey}
              className={`pdf-link-hotspot is-zoom-hotspot role-${hs.role} ${
                isHovered ? 'is-hovered' : ''
              }`}
              style={{
                left: `${hs.box.x * 100}%`,
                top: `${hs.box.y * 100}%`,
                width: `${Math.max(0.015, hs.box.width) * 100}%`,
                height: `${Math.max(0.013, hs.box.height) * 100}%`,
              }}
              onMouseEnter={() => {
                cancelHideZoom();
                setHoveredZoomKey(hsKey);
              }}
              onMouseLeave={scheduleHideZoom}
              onClick={(e) => {
                if (hs.role === 'passcode' && meeting.passcode) {
                  void handleCopyZoomValue(
                    meeting.passcode,
                    'Passcode Zoom',
                    `${hsKey}_pwd`,
                    e
                  );
                } else {
                  void handleJoinZoomMeeting(meeting, e);
                }
              }}
            >
              {isHovered && (
                <div
                  className={`pdf-zoom-hover-card ${placeBelow ? 'below' : 'above'}`}
                  onMouseEnter={cancelHideZoom}
                  onMouseLeave={scheduleHideZoom}
                  onClick={(e) => e.stopPropagation()}
                >
                  {renderZoomMeetingCardContent(meeting, hsKey)}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Hotspot Hyperlink Umum (Web, Email, Lompatan Daftar Isi Internal) */}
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
              cancelHideLink();
              setHoveredLinkId(link.id);
            }}
            onMouseLeave={scheduleHideLink}
            onClick={(e) => void handleActivateLink(link, e)}
          >
            {isHovered && (
              <div
                className={`pdf-link-preview-pill ${placeBelow ? 'below' : 'above'}`}
                onMouseEnter={cancelHideLink}
                onMouseLeave={scheduleHideLink}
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
                    {copiedTokenKey === link.id ? <Check size={11} /> : <Copy size={11} />}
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
