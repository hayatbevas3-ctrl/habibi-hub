import {
  DonationCurrency,
  FIRDAUS_CATEGORY_META,
  FIRDAUS_CURRENCY_META,
  FirdausCharityCampaign,
  FirdausCharityDonation,
} from '../services/firdausCharityService';

/**
 * Escapes a single CSV field and neutralizes spreadsheet formula prefixes
 * (=, +, -, @, tab, carriage return) so exported files open safely in Excel / Sheets.
 */
function csvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  str = str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(filename: string, csvBody: string): void {
  const blob = new Blob([`\uFEFF${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatIsoDate(raw: any): string {
  if (!raw) return '';
  if (typeof raw === 'string' || typeof raw === 'number') {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  if (typeof raw?.seconds === 'number') {
    return new Date(raw.seconds * 1000).toISOString();
  }
  return '';
}

export function exportFirdausDonationsCsv(donations: FirdausCharityDonation[]): void {
  const header = [
    'Reference',
    'Date (UTC)',
    'Status',
    'Supporter',
    'Anonymous',
    'Email',
    'Phone',
    'Campaign',
    'Intention',
    'Frequency',
    'Method',
    'Transaction Ref',
    'Currency',
    'Original Amount',
    'Amount (USD)',
    'Noor Coins',
    'Donor Note',
    'Admin Note',
    'Reviewed By',
  ];
  const rows = donations.map((d) =>
    [
      d.referenceCode || d.id,
      formatIsoDate(d.createdAt),
      d.status,
      d.anonymous ? 'Anonymous Supporter' : d.donorName || '',
      d.anonymous ? 'Yes' : 'No',
      d.anonymous ? '' : d.donorEmail || '',
      d.anonymous ? '' : d.donorPhone || '',
      d.campaignTitle || '',
      d.intention || 'sadaqah',
      d.frequency || 'one_time',
      d.paymentMethod || '',
      d.transactionRef || '',
      d.currency || 'USD',
      typeof d.displayAmount === 'number' ? d.displayAmount : d.amountUsd,
      Number(d.amountUsd || 0).toFixed(2),
      d.coinsAmount || 0,
      d.note || '',
      d.adminNote || '',
      d.reviewedBy || '',
    ]
      .map(csvCell)
      .join(',')
  );
  const stamp = new Date().toISOString().slice(0, 10);
  triggerCsvDownload(`firdaus-donations-${stamp}.csv`, [header.join(','), ...rows].join('\n'));
}

export function exportFirdausCampaignsCsv(campaigns: FirdausCharityCampaign[]): void {
  const header = [
    'ID',
    'Title',
    'Category',
    'Location',
    'Status',
    'Featured',
    'Raised (USD)',
    'Goal (USD)',
    'Progress (%)',
    'Donors',
    'Noor Coins',
    'Impact Line',
  ];
  const rows = campaigns.map((c) => {
    const pct = Math.round(((Number(c.raisedUsd) || 0) / Math.max(1, Number(c.goalUsd) || 1)) * 100);
    return [
      c.id,
      c.title,
      FIRDAUS_CATEGORY_META[c.category]?.label || c.category,
      c.location || '',
      c.status,
      c.featured ? 'Yes' : 'No',
      Number(c.raisedUsd || 0).toFixed(2),
      Number(c.goalUsd || 0).toFixed(2),
      `${pct}%`,
      c.donorsCount || 0,
      c.coinsContributed || 0,
      c.impactNote || '',
    ]
      .map(csvCell)
      .join(',');
  });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerCsvDownload(`firdaus-campaigns-${stamp}.csv`, [header.join(','), ...rows].join('\n'));
}

export function formatFirdausReceiptText(
  donation: FirdausCharityDonation,
  orgTitle = 'Firdaus Charity Organisation'
): string {
  const code = (donation.currency || 'USD') as DonationCurrency;
  const meta = FIRDAUS_CURRENCY_META[code];
  const original =
    donation.coinsAmount > 0
      ? `${donation.coinsAmount.toLocaleString()} Noor Coins ($${Number(donation.amountUsd || 0).toFixed(2)} USD)`
      : meta
        ? `${meta.symbol}${Number(donation.displayAmount || donation.amountUsd || 0).toLocaleString()} ($${Number(donation.amountUsd || 0).toFixed(2)} USD)`
        : `$${Number(donation.amountUsd || 0).toFixed(2)} USD`;

  const dateIso = formatIsoDate(donation.createdAt);
  const dateLabel = dateIso
    ? new Date(dateIso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : 'Recorded';

  const statusLabel =
    donation.status === 'verified'
      ? 'VERIFIED'
      : donation.status === 'rejected'
        ? 'NOT VERIFIED / REJECTED'
        : 'PENDING REVIEW';

  return [
    `${orgTitle} — Official Donation Receipt`,
    `----------------------------------------`,
    `Reference: ${donation.referenceCode || donation.id}`,
    `Status: ${statusLabel}`,
    `Date: ${dateLabel}`,
    `Supporter: ${donation.anonymous ? 'Anonymous Supporter' : donation.donorName}`,
    `Cause: ${donation.campaignTitle}`,
    `Intention: ${(donation.intention || 'sadaqah').toUpperCase()} (${donation.frequency === 'monthly' ? 'Monthly' : 'One-Time'})`,
    `Amount: ${original}`,
    `Channel: ${donation.paymentMethod}${donation.transactionRef ? ` (Tx: ${donation.transactionRef})` : ''}`,
    donation.adminNote ? `Note: ${donation.adminNote}` : null,
    `----------------------------------------`,
    `JazakAllahu Khayran for supporting humanitarian relief.`,
  ]
    .filter(Boolean)
    .join('\n');
}
