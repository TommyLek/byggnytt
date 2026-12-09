import puppeteer from 'puppeteer';

/**
 * Genererar en PDF från HTML-innehåll via Puppeteer.
 * Använder webb-renderaren (ej MJML) för bästa resultat.
 */
export async function generatePdf(html: string): Promise<Buffer> {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await browser.newPage();

    // Puppeteer 26: setContent väntar bara på 'load' (bilder och stilmallar).
    // Vänta sedan in webbtypsnitten innan PDF:en skapas.
    await page.setContent(html, {
      waitUntil: 'load',
      timeout: 15000,
    });
    await page.evaluate(() => document.fonts.ready);

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: {
        top: '10mm',
        bottom: '10mm',
        left: '10mm',
        right: '10mm',
      },
    });

    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
