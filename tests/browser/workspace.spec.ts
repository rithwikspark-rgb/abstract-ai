import { test, expect, type Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const input = (p: Page) => p.getByLabel('Message Abstract AI');
async function ask(page: Page, text: string, consent = false) {
  const before = await page.locator('.answer').count();
  await input(page).fill(text);
  await button(page, 'Send message').click();
  if (consent) await page.getByRole('button', { name: /18\+.*Send/ }).click();
  await expect(page.locator('.answer')).toHaveCount(before + 1);
  const answer = page.locator('.answer').last();
  await expect(answer.locator('.followups button')).toHaveCount(3);
  await expect(button(page, 'Temporary chat')).toBeEnabled();
  await expect(answer).not.toContainText(
    /abstract-widgets|abstract-followups|profile_patch|annual_tuition_inr/,
  );
  return answer;
}
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(
    !baseURL?.startsWith('http://127.0.0.1:3100') ||
      process.env.GOOGLE_GEMINI_BASE_URL !== 'http://127.0.0.1:56196',
    'Synthetic assertions require the local QA stack.',
  );
  await page.goto('/');
  await expect(input(page)).toBeEnabled();
});
test('Compare, recalculate, save, follow up, reload and switch modes', async ({ page }) => {
  const answer = await ask(page, 'Compare Sample North vs Sample South', true);
  const sort = answer.getByLabel('Sort colleges');
  const first = answer.locator('.college').first();
  await sort.selectOption('fees');
  await expect(first).toContainText('Sample South');
  await sort.selectOption('salary');
  await expect(first).toContainText('Sample North');
  await sort.selectOption('fit');
  await expect(first).toContainText('Sample South');
  await first.getByText('Calculate total cost').click();
  const tool = page.getByRole('dialog');
  await expect(tool.getByLabel('Annual tuition fee')).toHaveValue('178000');
  await expect(tool.getByLabel('Annual hostel cost')).toHaveValue('87000');
  await expect(tool.getByLabel('Course duration')).toHaveValue('3');
  await expect(tool.getByLabel('Starting salary')).toHaveValue('8');
  await expect(tool.getByTestId('cost')).toHaveText('₹7,95,000');
  await tool.getByRole('switch', { name: 'Education loan estimator' }).click();
  const before = await tool.getByTestId('emi').innerText();
  await tool.getByLabel('Scholarship', { exact: true }).fill('50');
  await expect(tool.getByTestId('savings')).toHaveText('₹2,67,000');
  await expect(tool.getByTestId('cost')).toHaveText('₹5,28,000');
  await expect(tool.getByTestId('emi')).not.toHaveText(before);
  await tool.getByText('Save estimate').click();
  await expect(tool.locator('.tool-save')).toHaveText('Saved');
  await page.keyboard.press('Escape');
  await button(page, 'Save comparison').click();
  await expect(answer.locator('.tool-save')).toHaveText('Saved');
  await answer.locator('.followups button').first().click();
  await expect(page.locator('.answer .followups')).toHaveCount(2);
  await page.reload();
  await expect(input(page)).toBeEnabled();
  await page.getByTitle('Compare Sample North vs Sample South', { exact: true }).click();
  await expect(page.locator('.answer .followups')).toHaveCount(2);
  await expect(page.locator('.college')).toHaveCount(2);
  await button(page, 'Unpersonalized').click();
  await expect(button(page, 'Unpersonalized')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Temporary chat').click();
  await ask(page, 'Tell me about a violet notebook', false);
  const temp = await ask(page, 'What about my scholarship?');
  await expect(temp).toContainText('violet notebook');
  await expect(temp.locator('.tool-save')).toBeDisabled();
  await button(page, 'Temporary chat').click();
  await expect(button(page, 'Unpersonalized')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(input(page)).toBeEnabled();
  await expect(page.locator('aside')).not.toContainText('notebook');
});
test('Auto-profile, editing memory and forgetting it', async ({ page }) => {
  const answer = await ask(
    page,
    "Hi, I'm currently doing 12th PCM in Hyderabad, scored 95% in pre-boards, and want B.Tech AI under 3.5L per year.",
    true,
  );
  await answer.locator('.updated-pill').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Edit memory' }).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Edit memory' }).first().click();
  await dialog.getByRole('textbox', { name: 'Edit memory' }).fill('Interested in robotics.');
  await dialog.getByRole('button', { name: 'Save memory' }).click();
  await expect(dialog).toContainText('Interested in robotics.');
  await dialog.getByRole('button', { name: 'Delete memory' }).first().click();
  await expect(dialog).not.toContainText('Interested in robotics.');
  await dialog.getByRole('button', { name: 'Student profile' }).click();
  await expect(dialog.getByLabel('Current course')).toHaveValue('12th PCM');
  await expect(dialog.getByLabel('Current city')).toHaveValue('Hyderabad');
  await expect(dialog.getByLabel('Annual fee budget', { exact: false })).toHaveValue('350000');
});
test('Accessible landing, mobile comparison and loan tool', async ({ page }) => {
  for (const size of [
    { width: 1360, height: 840 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await expect(input(page)).toBeVisible();
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(result.violations.map((v) => v.id)).toEqual([]);
  }
  const answer = await ask(page, 'Compare two study options with scholarship', true);
  await expect(answer.getByTestId('emi')).toBeVisible();
  const widths = await answer
    .locator('.comparison-grid')
    .evaluate((e) => [e.scrollWidth, e.clientWidth]);
  expect(widths[0]).toBeGreaterThan(widths[1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(result.violations.map((v) => [v.id, v.nodes[0].target])).toEqual([]);
});

test('Guest account choices, sign-in switch warning and privacy link', async ({ page }) => {
  await button(page, 'Sign in / Sign up').click();
  const panel = page.getByRole('dialog');
  await expect(button(page, 'Sign up with Google')).toBeVisible();
  await expect(button(page, 'Sign in with Google')).toBeVisible();
  await expect(panel.getByText('Privacy details')).toHaveAttribute('href', '/privacy');
  await expect(panel.locator('.google-button img').first()).toHaveJSProperty('complete', true);
  await page.keyboard.press('Escape');
  await ask(page, 'Plan my revision', true);
  await button(page, 'Sign in / Sign up').click();
  await button(page, 'Sign in with Google').click();
  await expect(panel).toContainText('Open a different workspace?');
  await button(page, 'Go back').click();
  await expect(button(page, 'Sign up with Google')).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'Temporary chat').click();
  await expect(button(page, 'Sign in / Sign up')).toHaveCount(0);
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy at Abstract AI' })).toBeVisible();
  await page.getByText('Return to Abstract AI').click();
  await expect(input(page)).toBeEnabled();
  await expect(page.locator('.history-list')).toContainText('Plan my revision');
});

test('An OAuth cancellation keeps the guest session and removes callback details', async ({ page }) => {
  await ask(page, 'Bring a sample application list', true);
  await page.goto('/?error=access_denied&error_description=synthetic-cancellation');
  await expect(page.getByRole('dialog')).toContainText('Sign-in canceled');
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press('Escape');
  await page.locator('.history-list').getByTitle('Bring a sample application list').click();
  await expect(page.locator('.answer .followups')).toHaveCount(1);
});

test('Keyboard and mobile users can reach Google account actions', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await button(page, 'Open sidebar').click();
  await button(page, 'Sign in / Sign up').click();
  await expect(button(page, 'Sign up with Google')).toBeVisible();
  await expect(button(page, 'Sign in with Google')).toBeVisible();
  const dialog = page.getByRole('dialog');
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(audit.violations.map((v) => [v.id, v.nodes[0].target])).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(input(page)).toBeVisible();
});
