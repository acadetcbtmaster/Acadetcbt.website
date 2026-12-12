import { jsPDF } from 'jspdf';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Headphones,
  MessageCircle,
  Printer,
  Share2,
  ShieldCheck,
  X,
  Download,
} from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import type { PaymentReceiptData } from '../../types/cbt';
import { CopyReferenceButton } from './CopyReferenceButton';

interface PaymentReceiptModalProps {
  receipt: PaymentReceiptData | null;
  onClose: () => void;
  onNavigateVerify?: (verificationPath: string) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatOfficialDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${dd}-${mm}-${yyyy}  ${hh}:${min}:${ss}`;
  } catch {
    return iso;
  }
}

export function formatMoneyNumber(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return num.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function resolveReceiptFields(receipt: PaymentReceiptData) {
  const isPackageReceipt =
    receipt.paymentScope === 'package' || Boolean(receipt.packageId);
  const receiptNumber =
    receipt.receiptNumber ||
    `ACB-${receipt.paymentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toUpperCase()}`;
  const transactionReference =
    receipt.transactionReference || receipt.paymentReference;
  const fullName = receipt.studentName || 'Acadet CBT Student';
  const email = receipt.studentEmail || 'Not provided';
  const phoneNumber = receipt.phoneNumber || receipt.whatsappNumber || 'Not provided';
  const description =
    receipt.description ||
    (isPackageReceipt
      ? `Acadet CBT Registration — ${receipt.packageName || receipt.courseTitle}`
      : `Acadet CBT Registration — ${receipt.courseCode ? `${receipt.courseCode} (${receipt.courseTitle})` : receipt.courseTitle}`);
  const totalPaid = Number(receipt.totalPaid ?? receipt.amountPaid ?? 0);
  const charges = Math.max(0, Number(receipt.charges ?? 0));
  const baseAmount = Number(
    receipt.amount !== undefined
      ? receipt.amount
      : Math.max(0, totalPaid - charges)
  );
  const website = receipt.website || 'www.acadetcbt.website';
  const supportPhone = receipt.supportPhone || '+234 705 315 7243';
  const verificationUrl =
    receipt.verificationUrl ||
    `${typeof window !== 'undefined' ? window.location.origin : 'https://acadetcbt.website'}/receipt/verify?r=${encodeURIComponent(receiptNumber)}`;

  return {
    isPackageReceipt,
    receiptNumber,
    transactionReference,
    fullName,
    email,
    phoneNumber,
    description,
    baseAmount,
    charges,
    totalPaid,
    website,
    supportPhone,
    verificationUrl,
    formattedDate: formatOfficialDateTime(receipt.paymentDate),
  };
}

async function resolveQrDataUrl(receipt: PaymentReceiptData): Promise<string> {
  if (receipt.qrCodeDataUrl) return receipt.qrCodeDataUrl;
  const { verificationUrl } = resolveReceiptFields(receipt);
  return QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
    color: { dark: '#082252', light: '#ffffff' },
  });
}

function drawNairaGlyph(
  doc: jsPDF,
  x: number,
  baselineY: number,
  heightMm: number,
  color: [number, number, number]
) {
  const w = heightMm * 0.78;
  const topY = baselineY - heightMm;
  doc.setDrawColor(color[0], color[1], color[2]);
  doc.setLineWidth(0.32);
  // Left vertical
  doc.line(x, baselineY, x, topY);
  // Diagonal
  doc.line(x, topY, x + w, baselineY);
  // Right vertical
  doc.line(x + w, baselineY, x + w, topY);
  // Double crossbars
  const bar1Y = topY + heightMm * 0.38;
  const bar2Y = topY + heightMm * 0.62;
  doc.line(x - 0.5, bar1Y, x + w + 0.5, bar1Y);
  doc.line(x - 0.5, bar2Y, x + w + 0.5, bar2Y);
  return w + 0.8;
}

export async function generateReceiptPdf(receipt: PaymentReceiptData): Promise<void> {
  const f = resolveReceiptFields(receipt);
  const qrDataUrl = await resolveQrDataUrl(receipt);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 16;
  const contentW = pageW - marginX * 2;

  const NAVY: [number, number, number] = [14, 58, 138];
  const GOLD: [number, number, number] = [157, 158, 28];
  const LIGHT_BLUE: [number, number, number] = [212, 231, 251];
  const LIGHT_BLUE_ALT: [number, number, number] = [228, 239, 252];
  const BORDER_BLUE: [number, number, number] = [182, 210, 242];
  const TEXT_DARK: [number, number, number] = [15, 23, 42];
  const GREEN_BG: [number, number, number] = [224, 244, 228];
  const GREEN_SOLID: [number, number, number] = [34, 160, 69];
  const GREEN_TEXT: [number, number, number] = [20, 122, 49];

  // Pure white sheet background
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, pageH, 'F');

  // 1. Header Brand: ACADET CBT MASTER
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.text('ACADET CBT MASTER', pageW / 2, 25, { align: 'center' });

  // Solid thin blue divider
  doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.setLineWidth(0.55);
  doc.line(marginX, 33, pageW - marginX, 33);

  // 2. Left QR box & Right Receipt Metadata
  const qrBoxSize = 31;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(BORDER_BLUE[0], BORDER_BLUE[1], BORDER_BLUE[2]);
  doc.setLineWidth(0.45);
  doc.roundedRect(marginX, 40, qrBoxSize, qrBoxSize, 1.5, 1.5, 'FD');
  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', marginX + 2, 42, qrBoxSize - 4, qrBoxSize - 4);
  }

  // Right title bar: Payment Receipt
  const rightBoxW = 78;
  const rightBoxX = pageW - marginX - rightBoxW;
  doc.setFillColor(LIGHT_BLUE[0], LIGHT_BLUE[1], LIGHT_BLUE[2]);
  doc.roundedRect(rightBoxX, 40, rightBoxW, 10, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('Payment Receipt', rightBoxX + rightBoxW / 2, 46.8, { align: 'center' });

  // Receipt No
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(`Receipt No: ${f.receiptNumber}`, pageW - marginX - 1, 56.5, { align: 'right' });

  // Transaction Ref pill box
  doc.setFillColor(LIGHT_BLUE[0], LIGHT_BLUE[1], LIGHT_BLUE[2]);
  doc.roundedRect(rightBoxX - 8, 60.5, rightBoxW + 8, 9, 2, 2, 'F');
  doc.setFontSize(8.8);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  const refLabel = `Transaction Ref: ${f.transactionReference}`;
  doc.text(
    refLabel.length > 44 ? `${refLabel.slice(0, 41)}...` : refLabel,
    pageW - marginX - 3.5,
    66.3,
    { align: 'right' }
  );

  // 3. Student Information Section
  let curY = 81;
  const stuCardH = 40;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(BORDER_BLUE[0], BORDER_BLUE[1], BORDER_BLUE[2]);
  doc.setLineWidth(0.4);
  doc.roundedRect(marginX, curY, contentW, stuCardH, 2.5, 2.5, 'FD');

  // Header strip inside Student card
  doc.setFillColor(LIGHT_BLUE[0], LIGHT_BLUE[1], LIGHT_BLUE[2]);
  doc.rect(marginX + 0.2, curY + 0.2, contentW - 0.4, 9.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('Student Information', marginX + 5, curY + 6.5);

  const studentRows: Array<[string, string]> = [
    ['Full Name', f.fullName],
    ['Email', f.email],
    ['Phone Number', f.phoneNumber],
  ];
  let sy = curY + 17;
  for (const [label, val] of studentRows) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(TEXT_DARK[0], TEXT_DARK[1], TEXT_DARK[2]);
    doc.text(label, marginX + 5, sy);
    doc.text(':', marginX + 41, sy);
    doc.setFont('helvetica', 'normal');
    const cleanVal = val.length > 62 ? `${val.slice(0, 59)}...` : val;
    doc.text(cleanVal, marginX + 46, sy);
    sy += 8.2;
  }

  // 4. Payment Details Table
  curY = 131;
  const descLines = doc.splitTextToSize(f.description, contentW - 56) as string[];
  const descRowH = Math.max(10.5, descLines.length * 4.8 + 5);
  const payHeaderH = 9.5;
  const stdRowH = 10.5;
  const totalRowH = 11.5;
  const payCardH = payHeaderH + stdRowH * 3 + descRowH + totalRowH;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(BORDER_BLUE[0], BORDER_BLUE[1], BORDER_BLUE[2]);
  doc.setLineWidth(0.4);
  doc.roundedRect(marginX, curY, contentW, payCardH, 2.5, 2.5, 'FD');

  doc.setFillColor(LIGHT_BLUE[0], LIGHT_BLUE[1], LIGHT_BLUE[2]);
  doc.rect(marginX + 0.2, curY + 0.2, contentW - 0.4, payHeaderH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('Payment Details', marginX + 5, curY + 6.5);

  const colDividerX = marginX + 48;
  let py = curY + payHeaderH;

  const drawPayRow = (
    prefix: string,
    hasNaira: boolean,
    valueText: string | string[],
    rowH: number,
    highlight = false
  ) => {
    if (highlight) {
      doc.setFillColor(LIGHT_BLUE_ALT[0], LIGHT_BLUE_ALT[1], LIGHT_BLUE_ALT[2]);
      doc.rect(marginX + 0.2, py, contentW - 0.4, rowH - 0.2, 'F');
    }
    doc.setDrawColor(BORDER_BLUE[0], BORDER_BLUE[1], BORDER_BLUE[2]);
    doc.setLineWidth(0.25);
    doc.line(marginX, py, pageW - marginX, py);
    doc.line(colDividerX, py, colDividerX, py + rowH);

    const textY = py + 6.8;
    doc.setFont('helvetica', highlight ? 'bold' : 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(highlight ? NAVY[0] : TEXT_DARK[0], highlight ? NAVY[1] : TEXT_DARK[1], highlight ? NAVY[2] : TEXT_DARK[2]);

    if (hasNaira) {
      const openText = `${prefix} (`;
      doc.text(openText, marginX + 5, textY);
      const wOpen = doc.getTextWidth(openText);
      const nw = drawNairaGlyph(
        doc,
        marginX + 5 + wOpen + 0.3,
        textY - 0.2,
        2.9,
        highlight ? NAVY : TEXT_DARK
      );
      doc.text(')', marginX + 5 + wOpen + 0.3 + nw, textY);
    } else {
      doc.text(prefix, marginX + 5, textY);
    }
    doc.text(':', colDividerX - 3.5, textY);

    doc.setFont('helvetica', highlight ? 'bold' : 'normal');
    doc.setFontSize(highlight ? 11 : 9.5);
    doc.setTextColor(highlight ? NAVY[0] : TEXT_DARK[0], highlight ? NAVY[1] : TEXT_DARK[1], highlight ? NAVY[2] : TEXT_DARK[2]);
    if (Array.isArray(valueText)) {
      doc.text(valueText, colDividerX + 5, py + 6.2);
    } else {
      doc.text(valueText, colDividerX + 5, textY);
    }

    py += rowH;
  };

  drawPayRow('Payment Date', false, f.formattedDate, stdRowH, false);
  drawPayRow('Description', false, descLines, descRowH, false);
  drawPayRow('Amount', true, formatMoneyNumber(f.baseAmount), stdRowH, false);
  drawPayRow('Charges', true, formatMoneyNumber(f.charges), stdRowH, false);
  drawPayRow('Total Paid', true, formatMoneyNumber(f.totalPaid), totalRowH, true);

  // 5. Payment Status Green Strip
  curY = py + 12;
  doc.setFillColor(GREEN_BG[0], GREEN_BG[1], GREEN_BG[2]);
  doc.roundedRect(marginX, curY, contentW, 17, 2.5, 2.5, 'F');

  const circleX = marginX + 38;
  const circleY = curY + 8.5;
  doc.setFillColor(GREEN_SOLID[0], GREEN_SOLID[1], GREEN_SOLID[2]);
  doc.circle(circleX, circleY, 4.6, 'F');

  // Checkmark inside circle
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.9);
  doc.line(circleX - 2.1, circleY + 0.1, circleX - 0.4, circleY + 1.8);
  doc.line(circleX - 0.4, circleY + 1.8, circleX + 2.4, circleY - 1.7);

  // Vertical green divider
  doc.setDrawColor(91, 181, 114);
  doc.setLineWidth(0.35);
  doc.line(circleX + 9.5, curY + 3.2, circleX + 9.5, curY + 13.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(TEXT_DARK[0], TEXT_DARK[1], TEXT_DARK[2]);
  doc.text('Payment Status:', circleX + 14.5, curY + 9.8);
  const labelW = doc.getTextWidth('Payment Status: ');
  doc.setFontSize(12);
  doc.setTextColor(GREEN_TEXT[0], GREEN_TEXT[1], GREEN_TEXT[2]);
  doc.text('SUCCESSFUL', circleX + 15.5 + labelW, curY + 9.9);

  // 6. Footer Line & Support Contact
  const footerLineY = pageH - 42;
  doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.setLineWidth(0.5);
  doc.line(marginX, footerLineY, pageW - marginX, footerLineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(`${f.website}   |   Support: ${f.supportPhone}`, pageW / 2, footerLineY + 9, {
    align: 'center',
  });

  // 7. Signature Two-Tone Blue Curved Wave Footer
  doc.setFillColor(72, 149, 232); // #4895E8 light sky wave
  doc.triangle(0, pageH - 18, pageW, pageH - 25, pageW, pageH, 'F');
  doc.triangle(0, pageH - 18, 0, pageH, pageW, pageH, 'F');

  doc.setFillColor(0, 59, 142); // #003B8E deep navy wave
  doc.triangle(0, pageH - 23, pageW, pageH - 12, pageW, pageH, 'F');
  doc.triangle(0, pageH - 23, 0, pageH, pageW, pageH, 'F');

  doc.save(`ACADET-Receipt-${f.receiptNumber}.pdf`);
}

export async function printOfficialReceipt(receipt: PaymentReceiptData): Promise<void> {
  if (typeof document === 'undefined') return;
  const f = resolveReceiptFields(receipt);
  const qrDataUrl = await resolveQrDataUrl(receipt);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>ACADET CBT MASTER Payment Receipt - ${escapeHtml(f.receiptNumber)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; margin: 0; padding: 20px; background: #ffffff; }
    .sheet { max-width: 720px; margin: 0 auto; background: #ffffff; border: 1.5px solid #c8dcf5; border-radius: 10px; overflow: hidden; }
    .inner { padding: 28px 30px 18px; }
    .brand { text-align: center; font-size: 28px; font-weight: 900; letter-spacing: 0.03em; color: #9d9e1c; margin: 0 0 14px; font-style: italic; }
    .divider { height: 2.5px; background: #0e4da4; border: 0; margin: 0 0 18px; }
    .meta-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 20px; }
    .qr-box { width: 108px; height: 108px; padding: 6px; border: 1.5px solid #b6d2f2; border-radius: 6px; background: #ffffff; flex-shrink: 0; }
    .qr-box img { width: 100%; height: 100%; display: block; }
    .right-meta { text-align: right; flex: 1; }
    .title-pill { display: inline-block; background: #d4e7fb; color: #0e3a8a; font-size: 20px; font-weight: 800; padding: 8px 26px; border-radius: 8px; margin-bottom: 8px; }
    .rec-no { font-size: 13px; font-weight: 800; color: #0e3a8a; margin-bottom: 8px; }
    .ref-pill { display: inline-block; background: #d4e7fb; color: #0e3a8a; font-size: 12.5px; font-weight: 800; padding: 6px 14px; border-radius: 8px; }
    .card { border: 1px solid #c8dcf5; border-radius: 10px; overflow: hidden; margin-bottom: 18px; }
    .card-hdr { background: #d4e7fb; color: #0e3a8a; font-weight: 800; font-size: 14px; padding: 9px 16px; }
    .stu-rows { padding: 12px 16px; font-size: 13.5px; }
    .stu-row { display: grid; grid-template-columns: 120px 14px 1fr; padding: 5px 0; }
    .stu-label { font-weight: 700; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    td { padding: 10px 16px; border-top: 1px solid #c8dcf5; }
    td.lbl { width: 175px; font-weight: 600; color: #0f172a; border-right: 1px solid #c8dcf5; }
    td.colon { width: 22px; text-align: center; font-weight: 700; color: #0f172a; }
    td.val { color: #0f172a; }
    tr.total-row { background: #e4effc; }
    tr.total-row td { font-weight: 800; color: #0e3a8a; font-size: 15px; }
    .status-bar { background: #ddf3df; border-radius: 10px; padding: 13px 20px; display: flex; align-items: center; justify-content: center; gap: 14px; margin: 20px 0 22px; }
    .check-circle { width: 32px; height: 32px; border-radius: 999px; background: #22a045; color: #ffffff; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 18px; }
    .v-sep { width: 1.5px; height: 28px; background: #5bb572; }
    .status-text { font-size: 15px; font-weight: 700; color: #1e293b; }
    .status-ok { font-size: 16px; font-weight: 900; color: #147a31; margin-left: 6px; }
    .ftr-contact { display: flex; align-items: center; justify-content: center; gap: 18px; color: #0e3a8a; font-size: 13.5px; font-weight: 700; padding: 4px 0 12px; }
    .wave { display: block; width: 100%; height: 64px; }
    @media print {
      body { padding: 0; }
      .sheet { border: none; max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="inner">
      <h1 class="brand">ACADET CBT MASTER</h1>
      <hr class="divider" />
      <div class="meta-row">
        <div class="qr-box">
          <img src="${qrDataUrl}" alt="Verification QR" />
        </div>
        <div class="right-meta">
          <div class="title-pill">Payment Receipt</div>
          <div class="rec-no">Receipt No: ${escapeHtml(f.receiptNumber)}</div>
          <div class="ref-pill">Transaction Ref: ${escapeHtml(f.transactionReference)}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-hdr">Student Information</div>
        <div class="stu-rows">
          <div class="stu-row"><span class="stu-label">Full Name</span><span>:</span><span>${escapeHtml(f.fullName)}</span></div>
          <div class="stu-row"><span class="stu-label">Email</span><span>:</span><span>${escapeHtml(f.email)}</span></div>
          <div class="stu-row"><span class="stu-label">Phone Number</span><span>:</span><span>${escapeHtml(f.phoneNumber)}</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-hdr">Payment Details</div>
        <table>
          <tr><td class="lbl">Payment Date</td><td class="colon">:</td><td class="val">${escapeHtml(f.formattedDate)}</td></tr>
          <tr><td class="lbl">Description</td><td class="colon">:</td><td class="val">${escapeHtml(f.description)}</td></tr>
          <tr><td class="lbl">Amount (₦)</td><td class="colon">:</td><td class="val">${escapeHtml(formatMoneyNumber(f.baseAmount))}</td></tr>
          <tr><td class="lbl">Charges (₦)</td><td class="colon">:</td><td class="val">${escapeHtml(formatMoneyNumber(f.charges))}</td></tr>
          <tr class="total-row"><td class="lbl">Total Paid (₦)</td><td class="colon">:</td><td class="val">${escapeHtml(formatMoneyNumber(f.totalPaid))}</td></tr>
        </table>
      </div>

      <div class="status-bar">
        <div class="check-circle">&#10003;</div>
        <div class="v-sep"></div>
        <div class="status-text">Payment Status:<span class="status-ok">SUCCESSFUL</span></div>
      </div>

      <hr class="divider" />
      <div class="ftr-contact">
        <span>${escapeHtml(f.website)}</span>
        <span>|</span>
        <span>Support: ${escapeHtml(f.supportPhone)}</span>
      </div>
    </div>
    <svg class="wave" viewBox="0 0 800 80" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M0,45 C250,70 550,25 800,10 L800,80 L0,80 Z" fill="#4895E8" />
      <path d="M0,18 C220,38 560,68 800,48 L800,80 L0,80 Z" fill="#003B8E" />
    </svg>
  </div>
</body>
</html>`;

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) return;
      const cleanup = () => {
        window.setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 500);
      };
      win.onafterprint = cleanup;
      win.focus();
      win.print();
      window.setTimeout(cleanup, 60000);
    } catch {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }
  };

  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
  }
}

export const OfficialReceiptSheet: React.FC<{ receipt: PaymentReceiptData }> = ({
  receipt,
}) => {
  const f = resolveReceiptFields(receipt);
  const [qrSrc, setQrSrc] = useState<string>(receipt.qrCodeDataUrl || '');

  useEffect(() => {
    let active = true;
    if (receipt.qrCodeDataUrl) {
      setQrSrc(receipt.qrCodeDataUrl);
      return;
    }
    void resolveQrDataUrl(receipt)
      .then((url) => {
        if (active) setQrSrc(url);
      })
      .catch(() => {
        // ignore qr generation error
      });
    return () => {
      active = false;
    };
  }, [receipt]);

  return (
    <div className="bg-white text-slate-900 border border-[#C8DCF5] rounded-xl shadow-md overflow-hidden select-text">
      <div className="px-4 pt-5 pb-3 sm:px-7 sm:pt-7 sm:pb-4 space-y-4 sm:space-y-5">
        {/* Top Business Branding Header */}
        <div className="text-center space-y-2.5">
          <h3 className="text-xl sm:text-3xl font-black tracking-wide italic text-[#9D9E1C] leading-none">
            ACADET CBT MASTER
          </h3>
          <div className="h-[2.5px] w-full bg-[#0E4DA4] rounded-full" />
        </div>

        {/* QR Code & Receipt Metadata */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
          <div className="flex items-center justify-center sm:justify-start">
            <div className="w-24 h-24 sm:w-28 sm:h-28 p-1.5 rounded-md border-[1.5px] border-[#B6D2F2] bg-white shrink-0 flex items-center justify-center">
              {qrSrc ? (
                <img
                  src={qrSrc}
                  alt={`QR Verification Code for ${f.receiptNumber}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full bg-slate-100 animate-pulse rounded" />
              )}
            </div>
          </div>

          <div className="flex flex-col items-center sm:items-end text-center sm:text-right space-y-2 flex-1 min-w-0">
            <div className="inline-flex items-center justify-center px-5 py-1.5 rounded-lg bg-[#D4E7FB] text-[#0E3A8A] text-base sm:text-xl font-extrabold tracking-tight">
              Payment Receipt
            </div>
            <div className="text-xs sm:text-sm font-extrabold text-[#0E3A8A] tabular-nums">
              Receipt No: {f.receiptNumber}
            </div>
            <div className="max-w-full px-3 py-1.5 rounded-lg bg-[#D4E7FB] text-[#0E3A8A] text-[11px] sm:text-xs font-extrabold font-mono break-all">
              Transaction Ref: {f.transactionReference}
            </div>
          </div>
        </div>

        {/* Student Information Card */}
        <div className="rounded-lg border border-[#B6D2F2] overflow-hidden">
          <div className="bg-[#D4E7FB] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-extrabold text-[#0E3A8A]">
            Student Information
          </div>
          <div className="px-3.5 sm:px-4 py-2.5 space-y-1.5 text-xs sm:text-sm bg-white">
            <div className="grid grid-cols-[105px_10px_1fr] sm:grid-cols-[125px_12px_1fr] items-baseline gap-1">
              <span className="font-bold text-slate-800">Full Name</span>
              <span className="font-bold text-slate-700">:</span>
              <span className="font-semibold text-slate-900 break-words">{f.fullName}</span>
            </div>
            <div className="grid grid-cols-[105px_10px_1fr] sm:grid-cols-[125px_12px_1fr] items-baseline gap-1">
              <span className="font-bold text-slate-800">Email</span>
              <span className="font-bold text-slate-700">:</span>
              <span className="font-medium text-slate-800 break-all">{f.email}</span>
            </div>
            <div className="grid grid-cols-[105px_10px_1fr] sm:grid-cols-[125px_12px_1fr] items-baseline gap-1">
              <span className="font-bold text-slate-800">Phone Number</span>
              <span className="font-bold text-slate-700">:</span>
              <span className="font-semibold text-slate-900 tabular-nums">{f.phoneNumber}</span>
            </div>
          </div>
        </div>

        {/* Payment Details Table */}
        <div className="rounded-lg border border-[#B6D2F2] overflow-hidden">
          <div className="bg-[#D4E7FB] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-extrabold text-[#0E3A8A]">
            Payment Details
          </div>
          <div className="overflow-x-auto bg-white">
            <table className="w-full text-left text-xs sm:text-sm border-collapse">
              <tbody>
                <tr className="border-t border-[#C8DCF5]">
                  <td className="w-[125px] sm:w-[165px] px-3 sm:px-4 py-2.5 font-semibold text-slate-800 border-r border-[#C8DCF5]">
                    Payment Date
                  </td>
                  <td className="w-5 text-center font-bold text-slate-700 py-2.5">:</td>
                  <td className="px-2 sm:px-3 py-2.5 text-slate-900 tabular-nums font-medium">
                    {f.formattedDate}
                  </td>
                </tr>
                <tr className="border-t border-[#C8DCF5]">
                  <td className="px-3 sm:px-4 py-2.5 font-semibold text-slate-800 border-r border-[#C8DCF5]">
                    Description
                  </td>
                  <td className="w-5 text-center font-bold text-slate-700 py-2.5">:</td>
                  <td className="px-2 sm:px-3 py-2.5 text-slate-900 font-medium break-words">
                    {f.description}
                  </td>
                </tr>
                <tr className="border-t border-[#C8DCF5]">
                  <td className="px-3 sm:px-4 py-2.5 font-semibold text-slate-800 border-r border-[#C8DCF5]">
                    Amount (₦)
                  </td>
                  <td className="w-5 text-center font-bold text-slate-700 py-2.5">:</td>
                  <td className="px-2 sm:px-3 py-2.5 text-slate-900 tabular-nums font-medium">
                    {formatMoneyNumber(f.baseAmount)}
                  </td>
                </tr>
                <tr className="border-t border-[#C8DCF5]">
                  <td className="px-3 sm:px-4 py-2.5 font-semibold text-slate-800 border-r border-[#C8DCF5]">
                    Charges (₦)
                  </td>
                  <td className="w-5 text-center font-bold text-slate-700 py-2.5">:</td>
                  <td className="px-2 sm:px-3 py-2.5 text-slate-900 tabular-nums font-medium">
                    {formatMoneyNumber(f.charges)}
                  </td>
                </tr>
                <tr className="border-t border-[#C8DCF5] bg-[#E4EFFC]">
                  <td className="px-3 sm:px-4 py-2.5 font-extrabold text-[#0E3A8A] border-r border-[#C8DCF5]">
                    Total Paid (₦)
                  </td>
                  <td className="w-5 text-center font-extrabold text-[#0E3A8A] py-2.5">:</td>
                  <td className="px-2 sm:px-3 py-2.5 font-black text-[#0E3A8A] text-sm sm:text-base tabular-nums">
                    {formatMoneyNumber(f.totalPaid)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Verified Green Status Strip */}
        <div className="rounded-lg bg-[#E0F4E4] px-4 py-3 flex items-center justify-center gap-3 sm:gap-4">
          <span className="w-8 h-8 rounded-full bg-[#22A045] text-white flex items-center justify-center shrink-0">
            <Check className="w-5 h-5 stroke-[3]" />
          </span>
          <span className="w-[1.5px] h-7 bg-[#5BB572] shrink-0" />
          <div className="text-xs sm:text-base font-bold text-slate-800">
            <span>Payment Status:</span>{' '}
            <span className="text-sm sm:text-lg font-black text-[#147A31] tracking-wide">
              SUCCESSFUL
            </span>
          </div>
        </div>

        {/* Footer Contact Bar */}
        <div className="pt-1 space-y-2.5">
          <div className="h-[2.5px] w-full bg-[#0E4DA4] rounded-full" />
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs sm:text-sm font-bold text-[#0E3A8A]">
            <span className="inline-flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[#0E4DA4] shrink-0" />
              <span>{f.website}</span>
            </span>
            <span className="hidden sm:inline text-[#0E4DA4]">|</span>
            <span className="inline-flex items-center gap-1.5">
              <Headphones className="w-4 h-4 text-[#0E4DA4] shrink-0" />
              <span>Support: {f.supportPhone}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Signature Two-Tone Blue Curved Bottom Wave */}
      <svg
        viewBox="0 0 800 84"
        preserveAspectRatio="none"
        className="w-full h-11 sm:h-14 block"
        aria-hidden="true"
      >
        <path d="M0,48 C260,72 560,26 800,8 L800,84 L0,84 Z" fill="#4895E8" />
        <path d="M0,18 C220,40 560,70 800,48 L800,84 L0,84 Z" fill="#003B8E" />
      </svg>
    </div>
  );
};

export const PaymentReceiptModal: React.FC<PaymentReceiptModalProps> = ({
  receipt,
  onClose,
  onNavigateVerify,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  if (!receipt) return null;

  const f = resolveReceiptFields(receipt);
  const verifyPath = `/receipt/verify?r=${encodeURIComponent(f.receiptNumber)}${
    f.verificationUrl.includes('&t=')
      ? `&t=${encodeURIComponent(new URL(f.verificationUrl).searchParams.get('t') || '')}`
      : ''
  }`;

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      await generateReceiptPdf(receipt);
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = async () => {
    setPrinting(true);
    try {
      await printOfficialReceipt(receipt);
    } finally {
      setPrinting(false);
    }
  };

  const handleShare = async () => {
    const shareTitle = `ACADET CBT MASTER Receipt — ${f.receiptNumber}`;
    const shareText = `Official Payment Receipt (${f.receiptNumber}) · Ref: ${f.transactionReference} · Verify: ${f.verificationUrl}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: f.verificationUrl,
        });
        setShareFeedback('Receipt shared');
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(f.verificationUrl);
        setShareFeedback('Verification link copied');
      }
    } catch {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(f.verificationUrl);
          setShareFeedback('Verification link copied');
        } catch {
          // ignore
        }
      }
    }
    window.setTimeout(() => setShareFeedback(null), 3000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl max-h-[95dvh] rounded-2xl bg-[#eff5ff] dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Top Toolbar */}
        <div className="bg-[#0b337a] text-white px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
            <span className="text-xs sm:text-sm font-extrabold tracking-wide uppercase truncate">
              OFFICIAL PAYMENT RECEIPT · {f.receiptNumber}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close official payment receipt"
            className="p-1.5 rounded-lg hover:bg-white/15 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Official Receipt Sheet */}
        <div className="p-2.5 sm:p-4 space-y-3 overflow-y-auto flex-1">
          <OfficialReceiptSheet receipt={receipt} />

          {/* Reference Copy & Tutorial Group Strip (external to receipt graphic) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
            <div className="flex items-center gap-2">
              <CopyReferenceButton reference={f.receiptNumber} compact />
              <CopyReferenceButton reference={f.transactionReference} compact />
            </div>
            {receipt.whatsappGroupLink && (
              <a
                href={receipt.whatsappGroupLink}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 font-extrabold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>
                  {f.isPackageReceipt
                    ? 'Join Package Tutorial Group'
                    : 'Join Course Tutorial Group'}
                </span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>

        {/* Action Buttons Footer */}
        <div className="px-3 sm:px-5 py-3 border-t border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadPdf()}
              className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[40px] disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Preparing PDF...' : 'DOWNLOAD RECEIPT'}</span>
            </button>

            <button
              type="button"
              disabled={printing}
              onClick={() => void handlePrint()}
              className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[40px] disabled:opacity-60"
            >
              <Printer className="w-4 h-4" />
              <span>PRINT RECEIPT</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShare()}
              className="px-3 py-2 rounded-xl border border-[#c6daf7] dark:border-slate-700 bg-[#eff5ff] dark:bg-slate-800 hover:bg-blue-100 dark:hover:bg-slate-700 text-[#0b337a] dark:text-blue-300 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
            >
              {shareFeedback ? <Copy className="w-4 h-4 text-emerald-600" /> : <Share2 className="w-4 h-4" />}
              <span>{shareFeedback || 'Share'}</span>
            </button>

            {onNavigateVerify ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateVerify(verifyPath);
                }}
                className="px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Verify</span>
              </button>
            ) : (
              <a
                href={verifyPath}
                onClick={onClose}
                className="px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Verify</span>
              </a>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 min-h-[40px]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
