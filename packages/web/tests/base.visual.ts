
import { test as base, type Page } from '@playwright/test';
import path from 'path';

/**
 * Find all GCDS components, including those inside nested Shadow DOM roots.
 */
const findGcdsElements = (root: ParentNode): Element[] => {
  return Array.from(root.querySelectorAll('*')).flatMap((element) => {
    const nested = element.shadowRoot
      ? findGcdsElements(element.shadowRoot)
      : [];

    return [
      ...(element.tagName.toLowerCase().startsWith('gcds-')
        ? [element]
        : []),
      ...nested,
    ];
  });
};

/**
 * Wait for all GCDS components inside preview regions to hydrate.
 */
const waitForGcdsHydration = async (page: Page) => {
  await page.waitForFunction(
    () => {
      const findElements = (root: ParentNode): Element[] => {
        return Array.from(root.querySelectorAll('*')).flatMap((element) => {
          const nested = element.shadowRoot
            ? findElements(element.shadowRoot)
            : [];

          return [
            ...(element.tagName.toLowerCase().startsWith('gcds-')
              ? [element]
              : []),
            ...nested,
          ];
        });
      };

      const previews = Array.from(
        document.querySelectorAll('.preview-component'),
      );

      const gcdsElements = previews.flatMap((preview) =>
        findElements(preview.shadowRoot ?? preview),
      );

      return (
        gcdsElements.length > 0 &&
        gcdsElements.every((element) =>
          element.classList.contains('hydrated'),
        )
      );
    },
    { timeout: 30000 },
  );
};

/**
 * Explicitly load all fonts used by GCDS before taking visual screenshots.
 */
const waitForFonts = async (page: Page) => {
  const fontDefinitions = [
    // GCDS Icons
    'normal 16px "gcds-icons"',

    // Lato
    '700 16px "Lato"',
    'italic 700 16px "Lato"',

    // Noto Sans
    '300 16px "Noto Sans"',
    '400 16px "Noto Sans"',
    '500 16px "Noto Sans"',
    '600 16px "Noto Sans"',
    '700 16px "Noto Sans"',

    // Noto Sans Italic
    'italic 300 16px "Noto Sans"',
    'italic 400 16px "Noto Sans"',
    'italic 500 16px "Noto Sans"',
    'italic 600 16px "Noto Sans"',
    'italic 700 16px "Noto Sans"',

    // Noto Sans Mono
    '400 16px "Noto Sans Mono"',
    '700 16px "Noto Sans Mono"',
  ];

  await Promise.race([
    page.evaluate(async (fonts) => {
      const loadedFonts = await Promise.all(
        fonts.map((font) =>
          document.fonts.load(
            font,
            'Hamburgefontsiv 0123456789',
          ),
        ),
      );

      await document.fonts.ready;

      const missingFonts = fonts.filter(
        (_, index) => loadedFonts[index].length === 0,
      );

      if (missingFonts.length > 0) {
        throw new Error(
          `No matching font faces found: ${missingFonts.join(', ')}`,
        );
      }

      const failedFonts = Array.from(document.fonts).filter(
        (font) => font.status === 'error',
      );

      if (failedFonts.length > 0) {
        throw new Error(
          `Font loading errors: ${failedFonts
            .map((font) => `${font.family} (${font.weight})`)
            .join(', ')}`,
        );
      }
    }, fontDefinitions),

    page.waitForTimeout(15000).then(() => {
      throw new Error('Timed out waiting for GCDS fonts to load.');
    }),
  ]);

  // Allow the browser to render using the loaded fonts.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      ),
  );
};

/**
 * Inspect computed font styles throughout preview regions,
 * including elements inside Shadow DOM.
 */
const inspectComponentFonts = async (page: Page) => {
  const results = await page.evaluate(() => {
    const fonts: Array<{
      element: string;
      fontFamily: string;
      fontWeight: string;
      fontStyle: string;
      fontSize: string;
      fontStatus: string;
    }> = [];

    const inspectRoot = (root: ParentNode) => {
      root.querySelectorAll('*').forEach((element) => {
        const el = element as HTMLElement;
        const style = getComputedStyle(el);

        if (
          el.textContent?.trim() ||
          el.tagName.toLowerCase().startsWith('gcds-')
        ) {
          const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

          fonts.push({
            element: el.tagName.toLowerCase(),
            fontFamily: style.fontFamily,
            fontWeight: style.fontWeight,
            fontStyle: style.fontStyle,
            fontSize: style.fontSize,
            fontStatus: document.fonts.check(
              font,
              el.textContent?.trim() || 'A',
            )
              ? 'available'
              : 'not available',
          });
        }

        if (el.shadowRoot) {
          inspectRoot(el.shadowRoot);
        }
      });
    };

    document.querySelectorAll('.preview-component').forEach((preview) => {
      inspectRoot(preview);

      if (preview.shadowRoot) {
        inspectRoot(preview.shadowRoot);
      }
    });

    return fonts;
  });

  console.table(results);
};

export const test = base.extend({
  page: async ({ page }: { page: Page }, use, testInfo) => {
    const filePath = testInfo.file;

    const baseFileName = path
      .basename(filePath)
      .replace('.visual.ts', '.visual.html');

    const componentName = path
      .basename(filePath)
      .replace('.visual.ts', '');

    await page.goto(
      `/components/${componentName}/test/${baseFileName}`,
      {
        waitUntil: 'domcontentloaded',
      },
    );

    // Wait for GCDS components to hydrate, including nested Shadow DOM.
    await waitForGcdsHydration(page);

    // Explicitly request all font families, weights and styles.
    await waitForFonts(page);

    // Temporary diagnostics: inspect fonts used by preview components.
    await inspectComponentFonts(page);

    await use(page);
  },
});
