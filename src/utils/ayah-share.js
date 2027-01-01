/**
 * دين (Deen) — Luxury Ayah Share Card Generator
 * Renders a crisp high-DPI PNG card matching the active Mushaf palette
 * (zero green — pure gold/bronze & parchment/obsidian minimalism) and shares natively.
 */

import { Capacitor } from '@capacitor/core';
import { getLang } from '../i18n/index.js';
import { getAyahTafsir } from '../api/quran.js';
import { formatNum } from './helpers.js';
import { cleanUthmaniDisplayText } from './arabic.js';

const THEMES = {
  madinah: {
    bgTop: '#FCF7EB',
    bgBottom: '#F3E7CC',
    ink: '#1E1A14',
    accent: '#9A6F26',
    accentSoft: 'rgba(154, 111, 38, 0.32)',
    sub: '#6E5A3C',
  },
  sepia: {
    bgTop: '#F4E8D2',
    bgBottom: '#E6D4B5',
    ink: '#2A1F14',
    accent: '#855A22',
    accentSoft: 'rgba(133, 90, 34, 0.34)',
    sub: '#634B30',
  },
  oled: {
    bgTop: '#050507',
    bgBottom: '#000000',
    ink: '#F5F2EA',
    accent: '#E2C992',
    accentSoft: 'rgba(226, 201, 146, 0.34)',
    sub: '#A69D8B',
  },
  night: {
    bgTop: '#14171F',
    bgBottom: '#0B0D12',
    ink: '#F3EFE6',
    accent: '#E2C992',
    accentSoft: 'rgba(226, 201, 146, 0.36)',
    sub: '#9E9A90',
  },
};

function wrapArabicLines(ctx, text, maxWidth) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function renderAyahCardDataUrl({
  text,
  surahName,
  ayahNum,
  tafsirText = '',
  tafsirSource = '',
  theme = 'night',
}) {
  const pal = THEMES[theme] || THEMES.night;
  const W = 1080;
  const padX = 110;
  const maxTextW = W - padX * 2;
  const isAr = getLang() === 'ar';

  const cleanText = cleanUthmaniDisplayText(String(text || '').trim());
  const len = cleanText.length;
  let fontSize = len > 320 ? 38 : len > 200 ? 44 : len > 110 ? 52 : 60;
  let lineHeight = Math.round(fontSize * 1.92);

  if (typeof document !== 'undefined' && document.fonts?.load) {
    try {
      await Promise.allSettled([
        document.fonts.load(`400 ${fontSize}px "Amiri Quran"`, 'بِسْمِ'),
        document.fonts.load('700 32px "Amiri"', 'سورة'),
        document.fonts.load('700 50px "Aref Ruqaa"', 'دِينٌ'),
        document.fonts.ready,
      ]);
    } catch {}
  }

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  mCtx.font = `400 ${fontSize}px "Amiri Quran", "Amiri", Georgia, serif`;
  let lines = wrapArabicLines(mCtx, cleanText, maxTextW);

  const cleanTafsir = String(tafsirText || '').trim();
  const tafsirFontSize = cleanTafsir.length > 360 ? 27 : 30;
  const tafsirLineHeight = Math.round(tafsirFontSize * 1.72);
  let tafsirLines = [];
  if (cleanTafsir) {
    mCtx.font = `400 ${tafsirFontSize}px "Amiri", "Cairo", serif`;
    tafsirLines = wrapArabicLines(mCtx, cleanTafsir, maxTextW - 16);
  }

  const MAX_CONTENT_H = 3400 - 560; // 2840px
  const computeHeights = () => {
    const textBlockH = lines.length * lineHeight;
    const tafsirGapH = tafsirLines.length > 0 ? 78 : 0;
    const tafsirSourceH = tafsirLines.length > 0 && tafsirSource ? 46 : 0;
    const tafsirBlockH = tafsirLines.length * tafsirLineHeight;
    return {
      textBlockH,
      tafsirGapH,
      tafsirSourceH,
      tafsirBlockH,
      totalContentH: textBlockH + tafsirGapH + tafsirSourceH + tafsirBlockH,
    };
  };

  let heights = computeHeights();
  while (heights.totalContentH > MAX_CONTENT_H && fontSize > 28) {
    fontSize -= 4;
    lineHeight = Math.round(fontSize * 1.84);
    mCtx.font = `400 ${fontSize}px "Amiri Quran", "Amiri", Georgia, serif`;
    lines = wrapArabicLines(mCtx, cleanText, maxTextW);
    heights = computeHeights();
  }
  if (heights.totalContentH > MAX_CONTENT_H && tafsirLines.length > 0) {
    const availForTafsir = Math.max(
      0,
      MAX_CONTENT_H - heights.textBlockH - heights.tafsirGapH - heights.tafsirSourceH
    );
    const maxTafsirLines = Math.floor(availForTafsir / tafsirLineHeight);
    if (maxTafsirLines <= 0) {
      tafsirLines = [];
    } else if (tafsirLines.length > maxTafsirLines) {
      tafsirLines = tafsirLines.slice(0, maxTafsirLines);
      tafsirLines[maxTafsirLines - 1] = `${tafsirLines[maxTafsirLines - 1]}…`;
    }
    heights = computeHeights();
  }

  const { textBlockH, totalContentH } = heights;
  const H = Math.max(1220, Math.min(3400, totalContentH + 560));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1. Subtle luxury vertical gradient background
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, pal.bgTop);
  grad.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 2. Delicate double gold hairline frame
  ctx.strokeStyle = pal.accentSoft;
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);
  ctx.lineWidth = 1;
  ctx.strokeRect(64, 64, W - 128, H - 128);

  // 3. Top ornamental diamond + Surah label
  ctx.fillStyle = pal.accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 28px "Amiri", serif';
  ctx.fillText('✦', W / 2, 134);

  const refLine = isAr
    ? `${surahName}  •  الآية ${formatNum(ayahNum)}`
    : `${surahName}  •  Ayah ${ayahNum}`;
  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.font = '700 32px "Amiri", "Cairo", serif';
  ctx.fillStyle = pal.accent;
  ctx.fillText(refLine, W / 2, 192);

  // Subtle divider under header
  ctx.strokeStyle = pal.accentSoft;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 140, 236);
  ctx.lineTo(W / 2 + 140, 236);
  ctx.stroke();

  // 4. Centered Quranic verse + Tafsir below
  ctx.direction = 'rtl';
  ctx.font = `400 ${fontSize}px "Amiri Quran", "Amiri", Georgia, serif`;
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const bodyTop = 270;
  const bodyBottom = H - 220;
  const bodyAvailH = bodyBottom - bodyTop;
  const contentStartY = bodyTop + Math.max(0, Math.round((bodyAvailH - totalContentH) / 2));

  const startY = Math.round(contentStartY + lineHeight * 0.45);
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], W / 2, startY + i * lineHeight);
  }

  if (tafsirLines.length > 0) {
    const divY = contentStartY + textBlockH + 34;
    ctx.strokeStyle = pal.accentSoft;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 180, divY);
    ctx.lineTo(W / 2 + 180, divY);
    ctx.stroke();

    let curY = divY + 46;
    if (tafsirSource) {
      ctx.direction = isAr ? 'rtl' : 'ltr';
      ctx.font = '700 26px "Amiri", "Cairo", serif';
      ctx.fillStyle = pal.accent;
      ctx.fillText(tafsirSource, W / 2, curY);
      curY += 44;
    }

    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.font = `400 ${tafsirFontSize}px "Amiri", "Cairo", serif`;
    ctx.fillStyle = pal.sub;
    for (let i = 0; i < tafsirLines.length; i++) {
      ctx.fillText(tafsirLines[i], W / 2, curY + i * tafsirLineHeight);
    }
  }

  // 5. Bottom calligraphic signature
  ctx.strokeStyle = pal.accentSoft;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 90, H - 188);
  ctx.lineTo(W / 2 + 90, H - 188);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.font = '700 50px "Aref Ruqaa", "Amiri", serif';
  ctx.fillStyle = pal.accent;
  ctx.fillText('دِينٌ', W / 2, H - 126);

  return canvas.toDataURL('image/png');
}

export async function shareAyahAsCard({ text, surahName, surahNum, ayahNum, theme = 'night' }) {
  const lang = getLang();
  let tafsirText = '';
  let tafsirSource = '';
  try {
    const res = await getAyahTafsir(surahNum || 1, ayahNum || 1, lang);
    tafsirText = res?.text || '';
    tafsirSource = res?.editionName || (lang === 'ar' ? 'التفسير الميسر' : 'Sahih International');
  } catch {
    // Graceful offline fallback: share card without tafsir if network is unavailable
  }

  const dataUrl = await renderAyahCardDataUrl({
    text,
    surahName,
    ayahNum,
    tafsirText,
    tafsirSource,
    theme,
  });
  const base64 = dataUrl.split(',')[1] || '';
  const cleanVerse = cleanUthmaniDisplayText(String(text || '').trim());
  const numStr = lang === 'ar' ? formatNum(ayahNum) : String(ayahNum);
  const caption = tafsirText
    ? `﴿ ${cleanVerse} ﴾\n— ${surahName} (${numStr})\n\n${tafsirSource ? `${tafsirSource}:\n` : ''}${tafsirText}`
    : `﴿ ${cleanVerse} ﴾\n— ${surahName} (${numStr})`;

  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.shareImage) {
    await Capacitor.Plugins.DeenSystem.shareImage({
      base64,
      filename: `deen_ayah_${surahNum || 1}_${ayahNum || 1}.png`,
      text: caption,
    });
    return true;
  }

  // Web fallback: Web Share API or PNG download
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const file = new File([blob], `deen_ayah_${surahNum || 1}_${ayahNum || 1}.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: caption });
      return true;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return false;
  }

  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `deen_ayah_${surahNum || 1}_${ayahNum || 1}.png`;
  a.click();
  return true;
}
