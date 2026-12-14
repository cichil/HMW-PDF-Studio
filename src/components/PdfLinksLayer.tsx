import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Landmark,
  Mail,
  MessageCircle,
  QrCode,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import type { LinkAnnotation, RotationAngle, VirtualPage } from '@/types/pdf';
import {
  getDetectedLinksAndZoomForPage,
  sanitizePdfHyperlinkUrl,
  type DetectedPdfLink,
} from '@/lib/pdfDirectEditAndLinks';
import {
  buildGoogleCalendarTemplateUrl,
  buildMeetingIcsContent,
  type DetectedOnlineMeeting,
  type SmartActionEntity,
} from '@/lib/smartOfficeIntelligence';
import { scanQrCodesFromCanvas, type DetectedPdfQrCode } from '@/lib/pdfQrTools';
import { copyPlainTextToClipboard } from '@/lib/textSelectionUtils';
import { useDocumentStore } from '@/store/useDocumentStore';

interface PdfLinksLayerProps {
  page: VirtualPage;
  effectiveRotation: RotationAngle;
  inViewportRange: boolean;
  interactive: boolean;
  canvasRenderTick?: number;
  getCanvasElement?: () => HTMLCanvasElement | null;
}

const qrPageCache = new Map<string, DetectedPdfQrCode[]>();

export const PdfLinksLayer: React.FC<PdfLinksLayerProps> = ({
  page,
  effectiveRotation,
  inViewportRange,
  interactive,
  canvasRenderTick = 0,
  getCanvasElement,
}) => {
  const [detectedLinks, setDetectedLinks] = useState<DetectedPdfLink[]>([]);
  const [onlineMeetings, setOnlineMeetings] = useState<DetectedOnlineMeeting[]>([]);
  const [smartEntities, setSmartEntities] = useState<SmartActionEntity[]>([]);
  const [qrCodes, setQrCodes] = useState<DetectedPdfQrCode[]>([]);

  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [hoveredZoomKey, setHoveredZoomKey] = useState<string | null>(null);
  const [hoveredEntityId, setHoveredEntityId] = useState<string | null>(null);
  const [hoveredQrId, setHoveredQrId] = useState<string | null>(null);
  const [pinnedZoomPanelOpen, setPinnedZoomPanelOpen] = useState(false);
  const [copiedTokenKey, setCopiedTokenKey] = useState<string | null>(null);
  const [ocrRefreshTick, setOcrRefreshTick] = useState(0);

  const hideLinkTimerRef = useRef<number | null>(null);
  const hideZoomTimerRef = useRef<number | null>(null);
  const hideEntityTimerRef = useRef<number | null>(null);
  const hideQrTimerRef = useRef<number | null>(null);

  const pages = useDocumentStore((s) => s.pages);
  const documentName = useDocumentStore((s) => s.documentName);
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
      setOnlineMeetings([]);
      setSmartEntities([]);
      return;
    }
    let alive = true;
    const cleanDocTitle = documentName.replace(/\.pdf$/i, '').trim() || undefined;
    getDetectedLinksAndZoomForPage(page, effectiveRotation, cleanDocTitle).then((res) => {
      if (alive) {
        setDetectedLinks(res.links);
        setOnlineMeetings(res.zoomMeetings);
        setSmartEntities(res.smartEntities);
      }
    });
    return () => {
      alive = false;
    };
  }, [inViewportRange, page, effectiveRotation, page.annotations, ocrRefreshTick, documentName]);

  // Pindai QR Code pada kanvas halaman secara otomatis di latar belakang begitu render selesai
  useEffect(() => {
    if (!inViewportRange || !getCanvasElement || canvasRenderTick <= 0) {
      return;
    }
    const cacheKey = `${page.sourceDocId}:${page.sourcePageIndex}:${effectiveRotation}`;
    const cached = qrPageCache.get(cacheKey);
    if (cached) {
      setQrCodes(cached);
      return;
    }

    let alive = true;
    const timer = window.setTimeout(() => {
      const canvas = getCanvasElement();
      if (!canvas) return;
      scanQrCodesFromCanvas(canvas)
        .then((found) => {
          qrPageCache.set(cacheKey, found);
          if (alive) {
            setQrCodes(found);
          }
        })
        .catch(() => {});
    }, 140);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [
    inViewportRange,
    canvasRenderTick,
    page.sourceDocId,
    page.sourcePageIndex,
    effectiveRotation,
    getCanvasElement,
  ]);

  useEffect(() => {
    return () => {
      if (hideLinkTimerRef.current) window.clearTimeout(hideLinkTimerRef.current);
      if (hideZoomTimerRef.current) window.clearTimeout(hideZoomTimerRef.current);
      if (hideEntityTimerRef.current) window.clearTimeout(hideEntityTimerRef.current);
      if (hideQrTimerRef.current) window.clearTimeout(hideQrTimerRef.current);
    };
  }, []);

  if (!inViewportRange || !interactive) return null;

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
  if (
    allLinks.length === 0 &&
    onlineMeetings.length === 0 &&
    smartEntities.length === 0 &&
    qrCodes.length === 0
  ) {
    return null;
  }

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

  const handleCopyValue = async (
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

  const handleJoinMeeting = async (meeting: DetectedOnlineMeeting, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (meeting.passcode) {
      await copyPlainTextToClipboard(meeting.passcode);
    }
    await openExternalSafely(meeting.joinUrl);
    if (meeting.passcode) {
      showToast(
        `Membuka ${meeting.platformLabel} • Passcode "${meeting.passcode}" otomatis disalin (tinggal Ctrl+V)!`,
        'success'
      );
    } else {
      showToast(
        `Membuka ${meeting.platformLabel} (${meeting.meetingIdFormatted || meeting.joinUrl})...`,
        'info'
      );
    }
  };

  const handleSaveMeetingIcs = async (meeting: DetectedOnlineMeeting, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!meeting.schedule) return;
    const icsContent = buildMeetingIcsContent(meeting.schedule, meeting);
    const safeFileName =
      meeting.schedule.title.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48) || 'Jadwal-Rapat';

    if (window.electronAPI?.saveIcsFile) {
      const res = await window.electronAPI.saveIcsFile({
        content: icsContent,
        defaultPath: `${safeFileName}.ics`,
      });
      if (res.saved) {
        showToast(`Jadwal kalender disimpan: ${res.fileName}`, 'success');
      }
    } else {
      const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeFileName}.ics`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`Jadwal kalender .ics diunduh`, 'success');
    }
  };

  const handleOpenGoogleCalendar = async (meeting: DetectedOnlineMeeting, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!meeting.schedule) return;
    const gcalUrl = buildGoogleCalendarTemplateUrl(meeting.schedule, meeting);
    await openExternalSafely(gcalUrl);
    showToast('Membuka draf jadwal di Google Calendar...', 'info');
  };

  const scheduleHide = (
    timerRef: React.MutableRefObject<number | null>,
    clearFn: () => void,
    delay = 230
  ) => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(clearFn, delay);
  };

  const cancelHide = (timerRef: React.MutableRefObject<number | null>) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const renderMeetingCardContent = (meeting: DetectedOnlineMeeting, keyPrefix: string) => (
    <>
      <div className="pdf-zoom-card-header">
        <span className="pdf-zoom-badge">
          <Video size={11} />
          <span>{meeting.platformLabel} Terdeteksi</span>
        </span>
        <button
          type="button"
          className="pdf-link-pill-btn"
          title="Salin link rapat"
          onClick={(e) =>
            void handleCopyValue(meeting.joinUrl, `Link ${meeting.platformLabel}`, `${keyPrefix}_url`, e)
          }
        >
          {copiedTokenKey === `${keyPrefix}_url` ? <Check size={11} /> : <Copy size={11} />}
        </button>
      </div>

      {meeting.meetingIdFormatted && (
        <div className="pdf-zoom-row">
          <span className="pdf-zoom-label">
            {meeting.platform === 'gmeet' ? 'Kode Meet' : 'Meeting ID'}
          </span>
          <code className="pdf-zoom-code">{meeting.meetingIdFormatted}</code>
          <button
            type="button"
            className="pdf-link-pill-btn"
            onClick={(e) =>
              void handleCopyValue(
                meeting.meetingIdDigits || meeting.meetingIdFormatted!,
                'ID Rapat',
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
              void handleCopyValue(meeting.passcode!, 'Passcode Rapat', `${keyPrefix}_pwd`, e)
            }
          >
            {copiedTokenKey === `${keyPrefix}_pwd` ? 'Tersalin!' : 'Salin Sandi'}
          </button>
        </div>
      )}

      {meeting.schedule && (
        <div className="pdf-zoom-schedule-box">
          <div className="pdf-zoom-schedule-meta">
            <span>📅 {meeting.schedule.dateLabel}</span>
            {meeting.schedule.timeLabel && <span>• {meeting.schedule.timeLabel}</span>}
          </div>
          <div className="pdf-zoom-cal-actions">
            <button
              type="button"
              className="pdf-link-pill-btn"
              onClick={(e) => void handleSaveMeetingIcs(meeting, e)}
              title="Simpan jadwal rapat (.ics) untuk Outlook / Windows Calendar"
            >
              <CalendarPlus size={11} style={{ marginRight: 4 }} />
              <span>Simpan .ics</span>
            </button>
            <button
              type="button"
              className="pdf-link-pill-btn"
              onClick={(e) => void handleOpenGoogleCalendar(meeting, e)}
              title="Tambahkan langsung ke Google Calendar"
            >
              <span>+ Google Cal</span>
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        className="pdf-zoom-join-btn"
        onClick={(e) => void handleJoinMeeting(meeting, e)}
      >
        <Video size={13} />
        <span>
          {meeting.passcode
            ? `Gabung ${meeting.platform === 'zoom' ? 'Zoom' : 'Rapat'} (+ Salin Sandi)`
            : `Gabung ${meeting.platformLabel}`}
        </span>
      </button>
    </>
  );

  return (
    <div className="pdf-links-layer">
      {/* Lencana Pintar Rapat Daring (Zoom / Google Meet / MS Teams) di Pojok Kanan Atas */}
      {onlineMeetings.length > 0 && (
        <div className="pdf-zoom-page-corner">
          <button
            type="button"
            className={`pdf-zoom-corner-pill ${pinnedZoomPanelOpen ? 'is-open' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              setPinnedZoomPanelOpen((v) => !v);
            }}
            title="Undangan Rapat Daring terdeteksi — klik untuk ID, Passcode, Simpan Kalender & Gabung 1-Klik"
          >
            <Video size={12} />
            <span>
              {onlineMeetings[0].platformLabel}
              {onlineMeetings[0].passcode
                ? ' • ID & Passcode'
                : onlineMeetings[0].schedule
                  ? ' • +Kalender'
                  : ''}
            </span>
          </button>

          {pinnedZoomPanelOpen && (
            <div className="pdf-zoom-pinned-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="pdf-zoom-drawer-top">
                <span>Undangan Rapat di Halaman Ini ({onlineMeetings.length})</span>
                <button
                  type="button"
                  className="mini-icon-btn"
                  style={{ width: 20, height: 20 }}
                  onClick={() => setPinnedZoomPanelOpen(false)}
                >
                  <X size={11} />
                </button>
              </div>
              {onlineMeetings.map((zm, zIdx) => (
                <div key={zm.id} className="pdf-zoom-drawer-item">
                  {renderMeetingCardContent(zm, `pin_${zIdx}_${zm.id}`)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Hotspot Inline Rapat Daring (Zoom / Google Meet / MS Teams) */}
      {onlineMeetings.flatMap((meeting) =>
        meeting.hotspots.map((hs, hsIdx) => {
          const hsKey = `${meeting.id}_${hs.role}_${hsIdx}`;
          const isHovered = hoveredZoomKey === hsKey;
          const placeBelow = hs.box.y < 0.25;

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
                cancelHide(hideZoomTimerRef);
                setHoveredZoomKey(hsKey);
              }}
              onMouseLeave={() =>
                scheduleHide(hideZoomTimerRef, () => setHoveredZoomKey(null), 260)
              }
              onClick={(e) => {
                if (hs.role === 'passcode' && meeting.passcode) {
                  void handleCopyValue(meeting.passcode, 'Passcode Rapat', `${hsKey}_pwd`, e);
                } else {
                  void handleJoinMeeting(meeting, e);
                }
              }}
            >
              {isHovered && (
                <div
                  className={`pdf-zoom-hover-card ${placeBelow ? 'below' : 'above'}`}
                  onMouseEnter={() => cancelHide(hideZoomTimerRef)}
                  onMouseLeave={() =>
                    scheduleHide(hideZoomTimerRef, () => setHoveredZoomKey(null), 260)
                  }
                  onClick={(e) => e.stopPropagation()}
                >
                  {renderMeetingCardContent(meeting, hsKey)}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Hotspot Pemindai QR Code Otomatis di Dalam PDF */}
      {qrCodes.map((qr) => {
        const isHovered = hoveredQrId === qr.id;
        const placeBelow = qr.box.y < 0.16;

        return (
          <div
            key={qr.id}
            className={`pdf-qr-hotspot ${isHovered ? 'is-hovered' : ''}`}
            style={{
              left: `${qr.box.x * 100}%`,
              top: `${qr.box.y * 100}%`,
              width: `${Math.max(0.025, qr.box.width) * 100}%`,
              height: `${Math.max(0.025, qr.box.height) * 100}%`,
            }}
            title={`QR Code Terdeteksi: ${qr.rawText}`}
            onMouseEnter={() => {
              cancelHide(hideQrTimerRef);
              setHoveredQrId(qr.id);
            }}
            onMouseLeave={() => scheduleHide(hideQrTimerRef, () => setHoveredQrId(null), 250)}
            onClick={(e) => {
              if (qr.safeUrl) {
                e.preventDefault();
                e.stopPropagation();
                void openExternalSafely(qr.safeUrl);
                showToast(`Membuka tautan QR Code: ${qr.safeUrl}`, 'info');
              } else {
                void handleCopyValue(qr.rawText, 'Isi QR Code', qr.id, e);
              }
            }}
          >
            <span className="pdf-qr-mini-tag">
              <QrCode size={10} />
              <span>QR</span>
            </span>

            {isHovered && (
              <div
                className={`pdf-link-preview-pill ${placeBelow ? 'below' : 'above'}`}
                onMouseEnter={() => cancelHide(hideQrTimerRef)}
                onMouseLeave={() => scheduleHide(hideQrTimerRef, () => setHoveredQrId(null), 250)}
                onClick={(e) => e.stopPropagation()}
              >
                <span className="pdf-link-preview-icon" style={{ color: '#047857' }}>
                  <QrCode size={12} />
                </span>
                <span className="pdf-link-preview-url" title={qr.rawText}>
                  {qr.rawText}
                </span>
                {qr.safeUrl && (
                  <button
                    type="button"
                    className="pdf-link-pill-btn primary"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void openExternalSafely(qr.safeUrl!);
                    }}
                  >
                    Buka QR
                  </button>
                )}
                <button
                  type="button"
                  className="pdf-link-pill-btn"
                  onClick={(e) => void handleCopyValue(qr.rawText, 'Isi QR Code', qr.id, e)}
                  title="Salin isi QR Code"
                >
                  {copiedTokenKey === qr.id ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* Hotspot Entitas Pintar: Nomor WhatsApp, Nominal Rupiah Bersih & Nomor Rekening */}
      {smartEntities.map((ent) => {
        const isHovered = hoveredEntityId === ent.id;
        const placeBelow = ent.box.y < 0.09;

        return (
          <div
            key={ent.id}
            className={`pdf-link-hotspot is-smart-entity kind-${ent.kind} ${
              isHovered ? 'is-hovered' : ''
            }`}
            style={{
              left: `${ent.box.x * 100}%`,
              top: `${ent.box.y * 100}%`,
              width: `${Math.max(0.015, ent.box.width) * 100}%`,
              height: `${Math.max(0.012, ent.box.height) * 100}%`,
            }}
            onMouseEnter={() => {
              cancelHide(hideEntityTimerRef);
              setHoveredEntityId(ent.id);
            }}
            onMouseLeave={() =>
              scheduleHide(hideEntityTimerRef, () => setHoveredEntityId(null), 220)
            }
            onClick={(e) => {
              if (ent.kind === 'phone-wa' && ent.waUrl) {
                e.preventDefault();
                e.stopPropagation();
                void openExternalSafely(ent.waUrl);
                showToast(`Membuka WhatsApp ke ${ent.cleanValue}...`, 'info');
              } else {
                void handleCopyValue(
                  ent.cleanValue,
                  ent.kind === 'currency-amount' ? 'Nominal Angka Bersih' : 'Nomor Rekening',
                  ent.id,
                  e
                );
              }
            }}
          >
            {isHovered && (
              <div
                className={`pdf-link-preview-pill ${placeBelow ? 'below' : 'above'}`}
                onMouseEnter={() => cancelHide(hideEntityTimerRef)}
                onMouseLeave={() =>
                  scheduleHide(hideEntityTimerRef, () => setHoveredEntityId(null), 220)
                }
                onClick={(e) => e.stopPropagation()}
              >
                <span className="pdf-link-preview-icon">
                  {ent.kind === 'phone-wa' ? (
                    <MessageCircle size={12} style={{ color: '#16a34a' }} />
                  ) : ent.kind === 'currency-amount' ? (
                    <Wallet size={12} style={{ color: '#d97706' }} />
                  ) : (
                    <Landmark size={12} style={{ color: '#2563eb' }} />
                  )}
                </span>
                <span className="pdf-link-preview-url">{ent.cleanValue}</span>
                {ent.kind === 'phone-wa' && ent.waUrl && (
                  <button
                    type="button"
                    className="pdf-link-pill-btn primary"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void openExternalSafely(ent.waUrl!);
                    }}
                  >
                    Chat WA
                  </button>
                )}
                <button
                  type="button"
                  className="pdf-link-pill-btn"
                  onClick={(e) =>
                    void handleCopyValue(
                      ent.cleanValue,
                      ent.kind === 'phone-wa'
                        ? 'Nomor Telepon'
                        : ent.kind === 'currency-amount'
                          ? 'Angka Bersih'
                          : 'Nomor Rekening',
                      ent.id,
                      e
                    )
                  }
                >
                  {copiedTokenKey === ent.id ? 'Tersalin!' : 'Salin Angka'}
                </button>
              </div>
            )}
          </div>
        );
      })}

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
              cancelHide(hideLinkTimerRef);
              setHoveredLinkId(link.id);
            }}
            onMouseLeave={() => scheduleHide(hideLinkTimerRef, () => setHoveredLinkId(null), 220)}
            onClick={(e) => void handleActivateLink(link, e)}
          >
            {isHovered && (
              <div
                className={`pdf-link-preview-pill ${placeBelow ? 'below' : 'above'}`}
                onMouseEnter={() => cancelHide(hideLinkTimerRef)}
                onMouseLeave={() =>
                  scheduleHide(hideLinkTimerRef, () => setHoveredLinkId(null), 220)
                }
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
                    onClick={(e) => void handleCopyValue(link.url || link.displayTarget, 'Tautan', link.id, e)}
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
