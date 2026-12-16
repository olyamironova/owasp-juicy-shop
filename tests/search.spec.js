const { test, expect } = require('@playwright/test');
const { JuiceShop, attachResults, sortedNames } = require('./helpers/juice-shop');

const missingQuery = 'qzwxecrv';
const searchViewport = { width: 1920, height: 2080 };
const trainingFailures = process.env.TRAINING_FAILURES === '1';

// IDs follow ПР7_2.docx; the berr case is TC04.
test.describe('Поиск товаров Juice Shop', () => {
  test.use({ viewport: searchViewport });
  let shop;

  test.beforeEach(async ({ page }) => {
    shop = new JuiceShop(page);
    await test.step('Открыть исходный каталог и закрыть уведомления', () => shop.open());
  });

  test.describe('G1 Базовый поиск', () => {
    test('TC01 Поиск по полному названию', async ({}, testInfo) => {
      await test.step('Найти Apple Juice (1000ml)', () => shop.search('Apple Juice (1000ml)'));
      // The report explicitly does not require exactly one matching product.
      await attachResults(testInfo, 'full-name-results', await shop.results());
      await shop.snapshot(testInfo);
      await expect(shop.product('Apple Juice (1000ml)')).toBeVisible();
      if (trainingFailures) {
        await expect(shop.product('Banana Juice (1000ml)')).toBeVisible();
      }
    });

    test('TC02 Поиск по части названия Apple', async ({}, testInfo) => {
      await test.step('Найти Apple', () => shop.search('Apple'));
      const result = await shop.results();
      await attachResults(testInfo, 'partial-name-results', result);
      await shop.snapshot(testInfo);
      expect(result.names).toEqual(expect.arrayContaining([
        'Apple Juice (1000ml)',
        'Apple Pomace',
      ]));
      if (trainingFailures) {
        expect(result.total).toBe(0);
      }
    });

    test('TC03 Несколько совпадений Juice', async ({}, testInfo) => {
      await test.step('Найти Juice', () => shop.search('Juice'));
      const result = await test.step('Собрать все страницы выдачи', () => shop.results());
      await attachResults(testInfo, 'juice-results', result);
      await shop.snapshot(testInfo);
      expect(result.total).toBeGreaterThan(1);
      expect(result.names).toEqual(expect.arrayContaining(['Apple Juice (1000ml)', 'Banana Juice (1000ml)']));
    });

    test('TC04 Поиск по фрагменту слова berr', async ({}, testInfo) => {
      await test.step('Найти berr', () => shop.search('berr'));
      const result = await shop.results();
      await attachResults(testInfo, 'berr-results', result);
      await shop.snapshot(testInfo);
      expect(result.names).toContain('Berry Juice (1000ml)');
      if (trainingFailures) {
        expect(result.names).not.toContain('Berry Juice (1000ml)');
      }
    });

    test('TC17 Поиск по описанию товара @proposed', async ({ page }, testInfo) => {
      const phrase = 'all-time classic';
      const name = 'Apple Juice (1000ml)';
      await shop.search(phrase);
      const result = await shop.results();
      await attachResults(testInfo, 'description-results', result);
      expect(result.names).toContain(name);
      expect(name.toLowerCase()).not.toContain(phrase);
      await shop.product(name).getByRole('button', { name: 'Click for more information about the product' }).click();
      const details = page.locator('mat-dialog-container');
      await expect(details.getByText(name, { exact: true })).toBeVisible();
      await expect(details).toContainText(phrase);
      await shop.snapshot(testInfo);
    });
  });

  test.describe('G2 Нормализация запроса', () => {
    test('TC05 Регистр apple и APPLE @proposed', async ({}, testInfo) => {
      testInfo.annotations.push({ type: 'proposed', description: 'Предложенное в отчёте требование: поиск нечувствителен к регистру.' });
      await shop.search('apple');
      const lower = await shop.results();
      await shop.search('APPLE');
      const upper = await shop.results();
      await attachResults(testInfo, 'case-comparison', { lower, upper });
      await shop.snapshot(testInfo);
      expect(lower.names).toContain('Apple Juice (1000ml)');
      expect(sortedNames(upper)).toEqual(sortedNames(lower));
    });

    test('TC06 Пробелы по краям запроса @proposed', async ({}, testInfo) => {
      testInfo.annotations.push({ type: 'proposed', description: 'Предложенное в отчёте требование: внешние пробелы не меняют выдачу.' });
      await shop.search('apple');
      const plain = await shop.results();
      await shop.search('  apple  ');
      const padded = await shop.results();
      await attachResults(testInfo, 'whitespace-comparison', { plain, padded });
      await shop.snapshot(testInfo);
      expect(plain.names).toContain('Apple Juice (1000ml)');
      expect(sortedNames(padded)).toEqual(sortedNames(plain));
    });

    test('TC18 Запрос из одних пробелов @proposed', async ({}, testInfo) => {
      testInfo.annotations.push({ type: 'proposed', description: 'Предложенное требование: запрос из одних пробелов ведёт себя как пустой.' });
      const initial = await shop.results();
      await test.step('Отправить три пробела из исходного каталога', () => shop.search(' '.repeat(3)));
      const result = await shop.results();
      await attachResults(testInfo, 'spaces-only-results', { initial, result });
      expect(result.total).toBe(initial.total);
      expect(sortedNames(result)).toEqual(sortedNames(initial));

      await shop.search('Apple');
      const filtered = await shop.results();
      expect(filtered.names).toContain('Apple Juice (1000ml)');
      expect(filtered.total).toBeLessThan(initial.total);
      await test.step('Отправить пять пробелов после поиска Apple', () => shop.search(' '.repeat(5)));
      const restored = await shop.results();
      const heading = await shop.heading.innerText();
      await attachResults(testInfo, 'spaces-only', { initial, filtered, restored, heading });
      await shop.snapshot(testInfo);
      expect(sortedNames(restored)).toEqual(sortedNames(initial));
    });
  });

  test.describe('G3 Обновление выдачи и пагинация', () => {
    test('TC07 Повторный поиск Apple затем Banana', async ({}, testInfo) => {
      await shop.search('Apple');
      const before = await shop.results();
      expect(before.names).toContain('Apple Juice (1000ml)');
      await shop.search('Banana');
      const after = await shop.results();
      await attachResults(testInfo, 'repeated-search', { before, after });
      await shop.snapshot(testInfo);
      expect(after.names).toEqual(['Banana Juice (1000ml)']);
      await expect(shop.product('Banana Juice (1000ml)')).toBeVisible();
    });

    test('TC08 Переход между страницами выдачи Juice', async ({}, testInfo) => {
      await shop.search('Juice');
      await expect(shop.pageSize, 'Размер страницы из предусловия отчёта').toHaveText('15');
      const state = await shop.pagination();
      expect(state.total, 'Предусловие из отчёта: больше 15 совпадений').toBeGreaterThan(15);
      const first = await shop.currentNames();
      expect(first).toHaveLength(15);
      const second = await test.step('Перейти на вторую страницу', () => shop.turnPage(shop.next));
      await shop.snapshot(testInfo);
      expect(second.length).toBeGreaterThan(0);
      expect(second.filter(name => first.includes(name))).toEqual([]);
      const returned = await test.step('Вернуться на первую страницу', () => shop.turnPage(shop.previous));
      expect(returned).toEqual(first);
      await shop.expectQueryHeading('Juice');
      await attachResults(testInfo, 'pagination', { first, second, returned, total: state.total });
    });

    test('TC16 Сброс страницы при смене запроса', async ({}, testInfo) => {
      await shop.search('Juice');
      await shop.turnPage(shop.next);
      const before = await shop.pagination();
      expect(before.start).toBeGreaterThan(1);
      await shop.snapshot(testInfo, 'before-query-change');
      await shop.search('Banana');
      // Observe the UI before results(), which navigates back to page one.
      await expect(shop.previous).toBeDisabled();
      await expect(shop.product('Banana Juice (1000ml)')).toBeVisible();
      const after = await shop.pagination();
      const names = await shop.currentNames();
      await attachResults(testInfo, 'page-reset', { before, after, names });
      await shop.snapshot(testInfo);
      expect(after).toEqual({ start: 1, end: 1, total: 1 });
      expect(names).toEqual(['Banana Juice (1000ml)']);
    });

    test('TC19 Последняя страница выдачи Juice', async ({}, testInfo) => {
      await shop.search('Juice');
      await expect(shop.pageSize).toHaveText('15');
      const { total } = await shop.pagination();
      expect(total).toBeGreaterThan(15);
      const pageCount = Math.ceil(total / 15);
      for (let i = 1; i < pageCount; i++) {
        await shop.turnPage(shop.next);
      }
      const last = await shop.pagination();
      const names = await shop.currentNames();
      await attachResults(testInfo, 'last-page', { total, pageCount, last, names });
      await shop.snapshot(testInfo);
      const start = (pageCount - 1) * 15 + 1;
      expect(last).toEqual({ start, end: total, total });
      expect(names).toHaveLength(total - start + 1);
      await expect(shop.next).toBeDisabled();
      await expect(shop.previous).toBeEnabled();
      await shop.expectQueryHeading('Juice');
    });

    test('TC20 Изменение размера страницы с 15 до 30', async ({ page }, testInfo) => {
      await shop.search('Juice');
      await expect(shop.pageSize).toHaveText('15');
      const before = await shop.results();
      expect(before.total).toBeGreaterThan(30);
      expect(before.pages[0].names).toHaveLength(15);
      await shop.pageSize.press('Enter');
      await page.getByRole('option', { name: '30', exact: true }).click();
      await expect(shop.pageSize).toHaveText('30');
      await expect(shop.names).toHaveCount(30);
      const after = await shop.results();
      await attachResults(testInfo, 'page-size', { before, after });
      expect(after.total).toBe(before.total);
      expect(after.pages).toHaveLength(Math.ceil(before.total / 30));
      expect(sortedNames(after)).toEqual(sortedNames(before));
      await shop.turnPage(shop.next);
      await shop.expectQueryHeading('Juice');
      await shop.snapshot(testInfo);
    });
  });

  test.describe('G4 Пустая выдача и граничный ввод', () => {
    test('TC09 Очистка запроса восстанавливает каталог', async ({}, testInfo) => {
      const initial = await shop.results();
      expect(initial.total).toBeGreaterThan(0);
      await shop.search('Apple');
      const filtered = await shop.results();
      expect(filtered.total).toBeLessThan(initial.total);
      await test.step('Очистить поле и отправить пустой запрос', () => shop.search(''));
      const restored = await shop.results();
      await attachResults(testInfo, 'clear-query', { initial, filtered, restored });
      await shop.snapshot(testInfo);
      expect(sortedNames(restored)).toEqual(sortedNames(initial));
    });

    test('TC14 Запрос без совпадений возвращает пустую выдачу', async ({}, testInfo) => {
      await test.step('Найти заведомо отсутствующий товар', () => shop.search(missingQuery));
      await shop.expectEmpty();
      const result = await shop.results();
      await attachResults(testInfo, 'no-match-results', result);
      await shop.snapshot(testInfo);
      expect(result.total).toBe(0);
      expect(result.names).toEqual([]);
    });

    test('TC15 Восстановление после пустой выдачи', async ({}, testInfo) => {
      await shop.search(missingQuery);
      await shop.expectEmpty();
      const empty = await shop.results();
      await shop.search('Apple');
      await expect(shop.emptyMessage).toBeHidden();
      const restored = await shop.results();
      await attachResults(testInfo, 'after-empty', { empty, restored });
      await shop.snapshot(testInfo);
      expect(restored.names).toEqual(expect.arrayContaining(['Apple Juice (1000ml)', 'Apple Pomace']));
    });
  });

  test.describe('G5 Поиск по знакам препинания', () => {
    test('TC10 Поиск по дефису @exploratory', async ({}, testInfo) => {
      testInfo.annotations.push({ type: 'exploratory', description: 'Проверяем контрольные товары стандартного каталога. Полный состав не задан.' });
      await shop.search('-');
      const result = await shop.results();
      await attachResults(testInfo, 'hyphen-results', result);
      await shop.snapshot(testInfo);
      expect(result.names).toEqual(expect.arrayContaining([
        'OWASP Juice Shop T-Shirt', 'OWASP Juice Shop Iron-Ons (16pcs)',
      ]));
      expect(result.names).not.toContain('Apple Pomace');
    });

    test('TC11 Поиск по точке после дефиса @exploratory', async ({ browser, baseURL }, testInfo) => {
      testInfo.annotations.push({ type: 'exploratory', description: 'Сравниваем точку после дефиса с поиском точки в новом контексте.' });
      await shop.search('-');
      const hyphen = await shop.results();
      await shop.search('.');
      const dot = await shop.results();
      const direct = await test.step('Найти точку в отдельном контексте', async () => {
        const page = await browser.newPage({ baseURL, locale: 'en-US', viewport: searchViewport });
        try {
          const fresh = new JuiceShop(page);
          await fresh.open();
          await fresh.search('.');
          return await fresh.results();
        } finally {
          await page.close();
        }
      });
      const same = JSON.stringify(sortedNames(hyphen)) === JSON.stringify(sortedNames(dot));
      await attachResults(testInfo, 'punctuation-comparison', {
        hyphen, dot, direct, same,
        onlyHyphen: hyphen.names.filter(name => !dot.names.includes(name)),
        onlyDot: dot.names.filter(name => !hyphen.names.includes(name)),
      });
      await shop.snapshot(testInfo);
      expect(hyphen.names).not.toContain('Apple Pomace');
      expect(dot.names).toContain('Apple Pomace');
      expect(sortedNames(dot)).toEqual(sortedNames(direct));
    });
  });

  test.describe('G6 Навигация из результатов поиска', () => {
    test('TC12 Обновление страницы с результатами @proposed', async ({ page }, testInfo) => {
      testInfo.annotations.push({ type: 'proposed', description: 'Предложенное в отчёте требование: запрос и выдача восстанавливаются после перезагрузки.' });
      await shop.search('Apple');
      const before = await shop.results();
      expect(before.names).toContain('Apple Juice (1000ml)');
      await test.step('Обновить страницу браузера', () => page.reload());
      await shop.expectQueryHeading('Apple');
      await expect(page).toHaveURL(url => new URL(url.hash.slice(1), url.origin).searchParams.get('q') === 'Apple');
      const after = await shop.results();
      await attachResults(testInfo, 'reload-results', { before, after });
      await shop.snapshot(testInfo);
      expect(sortedNames(after)).toEqual(sortedNames(before));
    });

    test('TC13 Открытие найденного товара', async ({ page }, testInfo) => {
      const name = 'Apple Juice (1000ml)';
      await shop.search(name);
      const before = await shop.results();
      expect(before.names).toContain(name);
      await test.step('Открыть именно Apple Juice, а не Pineapple Juice', async () => {
        await shop.product(name).getByRole('button', { name: 'Click for more information about the product', exact: true }).click();
      });
      const dialog = page.locator('mat-dialog-container');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(name, { exact: true })).toBeVisible();
      await shop.snapshot(testInfo);
      await dialog.getByRole('button', { name: 'Close Dialog', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await shop.expectQueryHeading(name);
      const after = await shop.results();
      await attachResults(testInfo, 'product-dialog-results', { before, after });
      expect(sortedNames(after)).toEqual(sortedNames(before));
    });
  });
});
