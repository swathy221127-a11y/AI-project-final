import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DELIVERY_STATUS_LABELS,
  ORDER_STATUS_META,
  type OrderRecord,
} from '../types/orderwise';

/** Formats numbers in Indian numbering style with ASCII-safe "INR" prefix for standard PDF fonts. */
function formatPdfINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `INR ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

/**
 * Generates and downloads a formatted GST Tax Invoice PDF for the given order.
 */
export function downloadOrderInvoicePdf(order: OrderRecord): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;

  const statusLabel = ORDER_STATUS_META[order.status].label;
  const deliveryLabel = DELIVERY_STATUS_LABELS[order.deliveryStatus];
  const taxableValue = order.totalAmount / 1.18;
  const gstAmount = order.totalAmount - taxableValue;
  const cgst = gstAmount / 2;
  const sgst = gstAmount / 2;

  // Header bar
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 82, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('OrderWise Assistant', margin, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text('TAX INVOICE & DISPATCH SUMMARY', margin, 56);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(order.orderNumber, pageWidth - margin, 36, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Issued: ${new Date(order.createdAtMs).toLocaleDateString('en-IN')}`,
    pageWidth - margin,
    56,
    { align: 'right' }
  );

  // Billing & Shipment metadata grid
  let y = 108;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('BILL TO / SHIP TO', margin, y);
  doc.text('SHIPMENT DETAILS', pageWidth / 2 + 10, y);

  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(order.customerName, margin, y);
  doc.text(`Status: ${statusLabel} (${deliveryLabel})`, pageWidth / 2 + 10, y);

  y += 14;
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(order.customerEmail, margin, y);
  doc.text(`Carrier: ${order.carrier}`, pageWidth / 2 + 10, y);

  y += 14;
  const wrappedAddress = doc.splitTextToSize(
    order.shippingAddress || 'Address on file',
    pageWidth / 2 - margin - 10
  );
  doc.text(wrappedAddress, margin, y);
  doc.text(`Tracking: ${order.trackingNumber || 'Pending'}`, pageWidth / 2 + 10, y);
  doc.text(
    `Est. Delivery: ${order.estimatedDelivery || 'TBD'}`,
    pageWidth / 2 + 10,
    y + 14
  );

  const addressHeight = Math.max(wrappedAddress.length * 12, 28);
  y += addressHeight + 18;

  // Line items table
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['#', 'Item Description & SKU', 'Qty', 'Unit Price', 'Line Total']],
    body: order.items.map((item, idx) => [
      String(idx + 1),
      `${item.name}\nSKU: ${item.sku}`,
      String(item.quantity),
      formatPdfINR(item.unitPrice),
      formatPdfINR(item.quantity * item.unitPrice),
    ]),
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9,
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    bodyStyles: {
      textColor: [15, 23, 42],
      fontSize: 9,
      cellPadding: 7,
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    columnStyles: {
      0: { cellWidth: 28, halign: 'center' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 42, halign: 'right' },
      3: { cellWidth: 96, halign: 'right' },
      4: { cellWidth: 102, halign: 'right' },
    },
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 60) +
    20;

  // Tax Summary block on right
  const summaryWidth = 235;
  const summaryX = pageWidth - margin - summaryWidth;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(summaryX, finalY, summaryWidth, 94, 4, 4, 'FD');

  let sy = finalY + 20;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('Taxable Value', summaryX + 12, sy);
  doc.text(formatPdfINR(taxableValue), summaryX + summaryWidth - 12, sy, { align: 'right' });

  sy += 16;
  doc.text('CGST (9%)', summaryX + 12, sy);
  doc.text(formatPdfINR(cgst), summaryX + summaryWidth - 12, sy, { align: 'right' });

  sy += 16;
  doc.text('SGST (9%)', summaryX + 12, sy);
  doc.text(formatPdfINR(sgst), summaryX + summaryWidth - 12, sy, { align: 'right' });

  sy += 10;
  doc.setDrawColor(203, 213, 225);
  doc.line(summaryX + 12, sy, summaryX + summaryWidth - 12, sy);

  sy += 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Grand Total', summaryX + 12, sy);
  doc.text(formatPdfINR(order.totalAmount), summaryX + summaryWidth - 12, sy, { align: 'right' });

  if (order.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('Delivery Note', margin, finalY + 14);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(doc.splitTextToSize(order.notes, summaryX - margin - 20), margin, finalY + 28);
  }

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    'This is a computer-generated GST tax invoice from OrderWise Assistant.',
    pageWidth / 2,
    pageHeight - 30,
    { align: 'center' }
  );

  doc.save(`${order.orderNumber}-tax-invoice.pdf`);
}
