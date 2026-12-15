import type { NormalizedHighlightRect } from '@/types/pdf';
import type { DetectedPdfLink, DetectedZoomMeeting } from '@/lib/pdfDirectEditAndLinks';

export type OnlineMeetingPlatform = 'zoom' | 'gmeet' | 'teams';

export interface MeetingScheduleInfo {
  title: string;
  dateLabel: string;
  timeLabel?: string;
  startUtcIsoCompact: string; // YYYYMMDDTHHMMSSZ
  endUtcIsoCompact: string;   // YYYYMMDDTHHMMSSZ
}

export interface DetectedOnlineMeeting extends DetectedZoomMeeting {
  platform: OnlineMeetingPlatform;
  platformLabel: string;
  schedule?: MeetingScheduleInfo;
}

export interface SmartActionEntity {
  id: string;
  kind: 'phone-wa' | 'currency-amount' | 'bank-account';
  box: NormalizedHighlightRect;
  displayLabel: string;
  cleanValue: string;
  waUrl?: string;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export function isGoogleMeetUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase() === 'meet.google.com' && parsed.pathname.length > 3;
  } catch {
    return false;
  }
}

export function isMicrosoftTeamsUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const h = parsed.hostname.toLowerCase();
    return (
      h === 'teams.microsoft.com' ||
      h.endsWith('.teams.microsoft.com') ||
      h === 'teams.live.com'
    );
  } catch {
    return false;
  }
}

const MONTH_MAP: Record<string, number> = {
  januari: 1,
  jan: 1,
  january: 1,
  februari: 2,
  pebruari: 2,
  feb: 2,
  february: 2,
  maret: 3,
  mar: 3,
  march: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  jun: 6,
  june: 6,
  juli: 7,
  jul: 7,
  july: 7,
  agustus: 8,
  agu: 8,
  ags: 8,
  aug: 8,
  august: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  okt: 10,
  oct: 10,
  october: 10,
  november: 11,
  nopember: 11,
  nov: 11,
  desember: 12,
  des: 12,
  dec: 12,
  december: 12,
};

function toUtcCompactString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}00Z`
  );
}

/**
 * Mengekstrak jadwal rapat (Perihal/Judul, Tanggal Indonesia, dan Pukul WIB/WITA/WIT)
 * dari baris teks Nota Dinas / Surat Undangan untuk ekspor kalender .ics & Google Calendar.
 */
export function extractIndonesianMeetingSchedule(
  lines: Array<{ text: string; box: NormalizedHighlightRect }>,
  fallbackTitle = 'Rapat Koordinasi (HMW PDF Studio)'
): MeetingScheduleInfo | undefined {
  if (lines.length === 0) return undefined;

  // Gabungkan sel sebaris agar format tabel 2 kolom ("Hari / Tanggal" | ": Senin, 14 Desember 2026") terbaca utuh
  const sorted = [...lines]
    .filter((l) => l.text.trim().length > 0)
    .sort((a, b) => {
      const tolY = Math.max(0.0055, Math.min(a.box.height, b.box.height) * 0.55);
      return Math.abs(a.box.y - b.box.y) > tolY ? a.box.y - b.box.y : a.box.x - b.box.x;
    });

  const stitchedRows: string[] = [];
  let currentY = -1;
  let currentH = 0.02;
  let buf: string[] = [];
  for (const item of sorted) {
    if (currentY < 0 || Math.abs(item.box.y - currentY) <= Math.max(0.0055, Math.min(currentH, item.box.height) * 0.55)) {
      if (currentY < 0) {
        currentY = item.box.y;
        currentH = item.box.height;
      }
      buf.push(item.text.trim());
    } else {
      stitchedRows.push(buf.join(' '));
      buf = [item.text.trim()];
      currentY = item.box.y;
      currentH = item.box.height;
    }
  }
  if (buf.length > 0) stitchedRows.push(buf.join(' '));

  const fullText = stitchedRows.join('\n');

  // 1) Cari judul rapat dari Perihal / Hal / Agenda / Acara
  let halTitle = '';
  let agendaTitle = '';
  for (const row of stitchedRows) {
    if (!halTitle) {
      const halMatch = row.match(/\b(?:perihal|hal)\s*[:=-]\s*(.{4,110})/i);
      if (halMatch) {
        halTitle = halMatch[1].trim().replace(/\s+/g, ' ').replace(/\.$/, '');
      }
    }
    if (!agendaTitle) {
      const agMatch = row.match(/\b(?:agenda|acara|topik)\s*[:=-]\s*(.{5,120})/i);
      if (agMatch) {
        agendaTitle = agMatch[1].trim().replace(/\s+/g, ' ').replace(/\.$/, '');
      }
    }
  }

  let title = '';
  if (halTitle && agendaTitle) {
    const isGenericHal =
      halTitle.length <= 22 ||
      /^(?:undangan(?:\s+rapat)?|rapat(?:\s+koordinasi)?|nota\s+dinas|pemberitahuan)$/i.test(
        halTitle
      );
    title = isGenericHal ? `${halTitle}: ${agendaTitle}` : halTitle;
  } else {
    title = agendaTitle || halTitle;
  }

  if (!title) {
    const headingRow = stitchedRows.find((r) =>
      /\b(?:undangan|rapat|koordinasi|sosialisasi|webinar|zoom)\b/i.test(r) && r.length >= 10 && r.length <= 100
    );
    title = headingRow ? headingRow.trim() : fallbackTitle;
  }

  // 2) Cari tanggal rapat (prioritaskan baris "Hari/Tanggal" / nama hari dibanding tanggal pembuatan surat "Jakarta, 8 Desember 2026")
  let year = 0;
  let month = 0;
  let day = 0;
  let dateLabel = '';

  const monthNamesPattern = Object.keys(MONTH_MAP).join('|');
  const namedDateRe = new RegExp(
    `\\b(\\d{1,2})(?:\\s*[-–s/d.]+\\s*\\d{1,2})?\\s+(${monthNamesPattern})\\s+(20\\d{2})\\b`,
    'i'
  );
  const isoDateRe = /\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/;
  const slashDateRe = /\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/;

  const tryParseDateFromText = (source: string): boolean => {
    const nm = source.match(namedDateRe);
    if (nm) {
      day = parseInt(nm[1], 10);
      month = MONTH_MAP[nm[2].toLowerCase()] ?? 0;
      year = parseInt(nm[3], 10);
      dateLabel = nm[0].trim();
      return Boolean(year && month && day);
    }
    const im = source.match(isoDateRe);
    if (im) {
      year = parseInt(im[1], 10);
      month = parseInt(im[2], 10);
      day = parseInt(im[3], 10);
      dateLabel = im[0];
      return true;
    }
    const sm = source.match(slashDateRe);
    if (sm) {
      day = parseInt(sm[1], 10);
      month = parseInt(sm[2], 10);
      year = parseInt(sm[3], 10);
      dateLabel = sm[0];
      return true;
    }
    return false;
  };

  // Prioritas A: Baris jadwal eksplisit ("Hari/Tanggal", nama hari Senin..Minggu, atau "Jadwal / Pelaksanaan")
  const explicitScheduleRow = stitchedRows.find((r) =>
    /\b(?:hari\s*\/?\s*tanggal|senin|selasa|rabu|kamis|jum'?at|sabtu|minggu|jadwal|pelaksanaan)\b/i.test(
      r
    ) && (namedDateRe.test(r) || isoDateRe.test(r) || slashDateRe.test(r))
  );

  if (explicitScheduleRow) {
    tryParseDateFromText(explicitScheduleRow);
  } else {
    // Prioritas B: Baris tanggal yang BUKAN titimangsa kota pembuatan surat ("Jakarta, 8 Desember 2026" / "Nomor : ...")
    const nonHeaderDateRow = stitchedRows.find(
      (r) =>
        !/\b(?:nomor|lampiran)\s*[:=-]/i.test(r) &&
        !/^[A-Z][a-zA-Z\s]{2,20},\s*\d{1,2}\s+/i.test(r.trim()) &&
        (namedDateRe.test(r) || isoDateRe.test(r) || slashDateRe.test(r))
    );
    if (nonHeaderDateRow) {
      tryParseDateFromText(nonHeaderDateRow);
    } else {
      tryParseDateFromText(fullText);
    }
  }

  if (!year || !month || !day || day < 1 || day > 31) {
    return undefined;
  }

  // 3) Cari jam rapat: "Waktu : 14.00 WIB - Selesai" atau "Pukul 09:30 - 11:30 WITA"
  let startHour = 9;
  let startMin = 0;
  let endHour = 10;
  let endMin = 30;
  let tzOffsetHours = 7; // Default WIB (UTC+7)
  let timeLabel: string | undefined;

  const timeRe =
    /\b(?:pukul|waktu|jam)?\s*[:=-]?\s*([01]?\d|2[0-3])[.:]([0-5]\d)(?:\s*(?:WIB|WITA|WIT))?(?:\s*(?:-|–|s\.?d\.?|sampai)\s*(?:([01]?\d|2[0-3])[.:]([0-5]\d)|selesai))?\s*(WIB|WITA|WIT)?\b/i;

  for (const row of stitchedRows) {
    if (!/\b(?:pukul|waktu|jam|wib|wita|wit)\b/i.test(row)) continue;
    const tm = row.match(timeRe);
    if (tm) {
      startHour = parseInt(tm[1], 10);
      startMin = parseInt(tm[2], 10);
      if (tm[3] !== undefined && tm[4] !== undefined) {
        endHour = parseInt(tm[3], 10);
        endMin = parseInt(tm[4], 10);
      } else {
        const totalEndMins = startHour * 60 + startMin + 90;
        endHour = Math.min(23, Math.floor(totalEndMins / 60));
        endMin = totalEndMins % 60;
      }
      const tz = (tm[5] || (row.match(/\b(WITA|WIT|WIB)\b/i)?.[1] ?? 'WIB')).toUpperCase();
      tzOffsetHours = tz === 'WITA' ? 8 : tz === 'WIT' ? 9 : 7;
      timeLabel = `${String(startHour).padStart(2, '0')}.${String(startMin).padStart(2, '0')} ${tz}`;
      break;
    }
  }

  const startUtcMs = Date.UTC(year, month - 1, day, startHour - tzOffsetHours, startMin, 0);
  let endUtcMs = Date.UTC(year, month - 1, day, endHour - tzOffsetHours, endMin, 0);
  if (endUtcMs <= startUtcMs) {
    endUtcMs = startUtcMs + 90 * 60 * 1000;
  }

  return {
    title,
    dateLabel,
    timeLabel,
    startUtcIsoCompact: toUtcCompactString(new Date(startUtcMs)),
    endUtcIsoCompact: toUtcCompactString(new Date(endUtcMs)),
  };
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function buildMeetingIcsContent(
  schedule: MeetingScheduleInfo,
  meeting: {
    platformLabel: string;
    joinUrl: string;
    meetingIdFormatted?: string;
    passcode?: string;
  }
): string {
  const descLines = [
    `Rapat Daring (${meeting.platformLabel})`,
    `Link Gabung: ${meeting.joinUrl}`,
  ];
  if (meeting.meetingIdFormatted) {
    descLines.push(`Meeting ID: ${meeting.meetingIdFormatted}`);
  }
  if (meeting.passcode) {
    descLines.push(`Passcode / Sandi: ${meeting.passcode}`);
  }
  descLines.push('Dibuat otomatis oleh HMW PDF Studio — HMW Studios');

  const uid = `hmw-${schedule.startUtcIsoCompact}-${Math.random().toString(36).slice(2, 9)}@hmwstudios.id`;
  const stamp = toUtcCompactString(new Date());

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HMW Studios//HMW PDF Studio//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${schedule.startUtcIsoCompact}`,
    `DTEND:${schedule.endUtcIsoCompact}`,
    `SUMMARY:${escapeIcsText(schedule.title)}`,
    `LOCATION:${escapeIcsText(meeting.joinUrl)}`,
    `DESCRIPTION:${escapeIcsText(descLines.join('\n'))}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function buildGoogleCalendarTemplateUrl(
  schedule: MeetingScheduleInfo,
  meeting: {
    platformLabel: string;
    joinUrl: string;
    meetingIdFormatted?: string;
    passcode?: string;
  }
): string {
  const detailsParts = [
    `${meeting.platformLabel}: ${meeting.joinUrl}`,
    ...(meeting.meetingIdFormatted ? [`Meeting ID: ${meeting.meetingIdFormatted}`] : []),
    ...(meeting.passcode ? [`Passcode: ${meeting.passcode}`] : []),
  ];
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: schedule.title,
    dates: `${schedule.startUtcIsoCompact}/${schedule.endUtcIsoCompact}`,
    details: detailsParts.join('\n'),
    location: meeting.joinUrl,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Mendeteksi undangan Google Meet & Microsoft Teams dari tautan maupun teks halaman.
 */
export function extractGoogleMeetAndTeamsMeetings(
  lines: Array<{ text: string; box: NormalizedHighlightRect }>,
  detectedLinks: DetectedPdfLink[],
  schedule?: MeetingScheduleInfo
): DetectedOnlineMeeting[] {
  const results: DetectedOnlineMeeting[] = [];

  for (let i = 0; i < detectedLinks.length; i++) {
    const link = detectedLinks[i];
    if (!link.url) continue;

    if (isGoogleMeetUrl(link.url)) {
      const codeMatch = link.url.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
      results.push({
        id: `gmeet_${i}_${codeMatch?.[1] || 'room'}`,
        platform: 'gmeet',
        platformLabel: 'Google Meet',
        joinUrl: link.url,
        meetingIdFormatted: codeMatch?.[1]?.toLowerCase(),
        meetingIdDigits: codeMatch?.[1]?.toLowerCase(),
        schedule,
        hotspots: [
          {
            role: 'zoom-url',
            box: link.box,
            label: 'Tautan Google Meet',
          },
        ],
      });
    } else if (isMicrosoftTeamsUrl(link.url)) {
      results.push({
        id: `teams_${i}`,
        platform: 'teams',
        platformLabel: 'Microsoft Teams',
        joinUrl: link.url,
        schedule,
        hotspots: [
          {
            role: 'zoom-url',
            box: link.box,
            label: 'Tautan Microsoft Teams',
          },
        ],
      });
    }
  }

  return results;
}

/**
 * Mengekstrak entitas tindakan cepat di halaman PDF:
 * 1) Nomor HP / Contact Person Indonesia (08xx / +62 8xx) -> 1-Klik Chat WhatsApp & Salin Nomor Bersih
 * 2) Nominal Rupiah (Rp 2.950.000) -> 1-Klik Salin Angka Bersih (2950000)
 * 3) Nomor Rekening / Virtual Account -> 1-Klik Salin Angka Rekening
 */
export function extractSmartActionEntities(
  lines: Array<{ text: string; box: NormalizedHighlightRect }>,
  excludedDigitsSet: Set<string> = new Set()
): SmartActionEntity[] {
  const entities: SmartActionEntity[] = [];

  const PHONE_ID_RE = /(?:\+62|62|0)[\s.-]*8\d{1,3}(?:[\s.-]*\d{2,4}){2,3}\b/g;
  const RUPIAH_RE = /\b(?:Rp\.?|IDR)\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{4,12}(?:,\d{1,2})?)\b/gi;
  const BANK_ACC_RE =
    /\b(?:no\.?\s*rek(?:ening)?|rekening|virtual\s*account|\bva\b|\bbca\b|\bmandiri\b|\bbni\b|\bbri\b|\bbsi\b)\s*(?:[:=-]\s*|\s+)(\d{3,5}(?:[\s-]\d{2,5}){1,4}|\d{8,18})\b/gi;

  lines.forEach((line, lineIdx) => {
    const text = line.text;
    if (!text || text.length < 4) return;
    const totalChars = Math.max(1, text.length);

    const makeSubBox = (startIdx: number, length: number): NormalizedHighlightRect => {
      const fracStart = clamp01(startIdx / totalChars);
      const fracWidth = clamp01(Math.max(0.02, length / totalChars));
      const x = clamp01(line.box.x + line.box.width * fracStart);
      return {
        x,
        y: line.box.y,
        width: clamp01(Math.min(1 - x, line.box.width * fracWidth)),
        height: line.box.height,
      };
    };

    // 1) Nomor HP / WhatsApp Indonesia
    PHONE_ID_RE.lastIndex = 0;
    let pm: RegExpExecArray | null;
    while ((pm = PHONE_ID_RE.exec(text)) !== null) {
      const raw = pm[0].trim();
      const digits = raw.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) continue;
      if (excludedDigitsSet.has(digits)) continue;

      const e164 = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
      const localNum = digits.startsWith('62') ? `0${digits.slice(2)}` : digits;

      entities.push({
        id: `phone_${lineIdx}_${pm.index}`,
        kind: 'phone-wa',
        box: makeSubBox(pm.index, raw.length),
        displayLabel: raw,
        cleanValue: localNum,
        waUrl: `https://wa.me/${e164}`,
      });
    }

    // 2) Nominal Rupiah Faktur / Tagihan
    RUPIAH_RE.lastIndex = 0;
    let rm: RegExpExecArray | null;
    while ((rm = RUPIAH_RE.exec(text)) !== null) {
      const rawFull = rm[0].trim();
      const numPart = rm[1];
      const [intSection, decSection] = numPart.split(',');
      const cleanInt = intSection.replace(/\./g, '');
      if (!cleanInt || Number(cleanInt) <= 0) continue;
      const cleanNumber =
        decSection && Number(decSection) > 0 ? `${cleanInt}.${decSection}` : cleanInt;

      entities.push({
        id: `rupiah_${lineIdx}_${rm.index}`,
        kind: 'currency-amount',
        box: makeSubBox(rm.index, rawFull.length),
        displayLabel: rawFull,
        cleanValue: cleanNumber,
      });
    }

    // 3) Nomor Rekening / Virtual Account
    BANK_ACC_RE.lastIndex = 0;
    let bm: RegExpExecArray | null;
    while ((bm = BANK_ACC_RE.exec(text)) !== null) {
      const accDigits = bm[1].replace(/\D/g, '');
      if (accDigits.length < 8 || accDigits.length > 18) continue;
      if (excludedDigitsSet.has(accDigits)) continue;

      entities.push({
        id: `bank_${lineIdx}_${bm.index}`,
        kind: 'bank-account',
        box: makeSubBox(bm.index, bm[0].length),
        displayLabel: bm[0].trim(),
        cleanValue: accDigits,
      });
    }
  });

  return entities;
}
