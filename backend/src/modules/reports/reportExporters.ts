import PDFDocument from 'pdfkit';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function rowsToCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

export function renderReportPdf(params: {
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<unknown>>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(18).fillColor('#111827').text(`AASHRYA HUB — ${params.title}`);
    doc.moveDown(0.25);
    doc.fontSize(10).fillColor('#475569').text(params.subtitle);
    doc.moveDown(1);

    doc.fontSize(10).fillColor('#0D9488').text(params.headers.join('  |  '));
    doc.moveDown(0.4);

    if (params.rows.length === 0) {
      doc.fontSize(10).fillColor('#475569').text('No records match the selected filters.');
    } else {
      for (const row of params.rows) {
        doc
          .fontSize(9)
          .fillColor('#111827')
          .text(row.map((c) => (c === null || c === undefined ? '-' : String(c))).join('  |  '));
        doc.moveDown(0.2);
      }
    }

    doc.moveDown(1.5);
    doc.fontSize(8).fillColor('#475569').text(`Generated at ${new Date().toISOString()} from authoritative backend data.`);
    doc.end();
  });
}
