import { randomUUID } from 'node:crypto';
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
  await expect(button(page, 'Sign up')).toBeEnabled();
});
async function signUp(page: Page, name = 'Demo Student') {
  const email = 'sample-' + randomUUID() + '@example.com',
    password = randomUUID() + 'Aa8!';
  await button(page, 'Sign up').click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button(page, 'Sign up with email').click();
  await expect(input(page)).toBeEnabled();
  await expect(button(page, 'Temporary chat')).toBeEnabled();
  return { email, password };
}
async function logout(page: Page) {
  await button(page, 'Profile settings').click();
  await button(page, 'Account').click();
  await button(page, 'Sign out on this device').click();
  await expect(button(page, 'Get started')).toBeEnabled();
  await expect(input(page)).toHaveCount(0);
}
test('Compare, recalculate, save, follow up, reload and switch modes', async ({ page }) => {
  await signUp(page);
  const answer = await ask(page, 'Compare Sample North vs Sample South', true);
  const sort = answer.getByLabel('Sort colleges');
  const first = answer.locator('.college').first();
  const rows = await answer
    .locator('.college dl')
    .evaluateAll((lists) =>
      lists.map((dl) => Array.from(dl.children, (el) => Math.round(el.getBoundingClientRect().top))),
    );
  expect(rows[0]).toHaveLength(12);
  expect(rows[1]).toEqual(rows[0]);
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
test('Synthetic Search metadata survives reload and chat rename, then the chat can be removed', async ({
  page,
}) => {
  await signUp(page);
  await button(page, 'Attach or search').click();
  await page.getByRole('switch', { name: 'Web search' }).click();
  await expect(page.locator('.search-on')).toBeVisible();
  const question = 'What should I review this week?';
  const verifySources = async () => {
    await expect(page.locator('.answer .sources a')).toHaveAttribute('href', 'https://example.org/');
    await expect(
      page
        .frameLocator('iframe[title="Google Search suggestions"]')
        .getByText('Local search suggestion'),
    ).toBeVisible();
  };
  await ask(page, question, true);
  await verifySources();
  await button(page, 'Options for ' + question).click();
  await button(page, 'Rename').click();
  await page.getByLabel('Chat title').fill('Practice revision');
  await button(page, 'Save title').click();
  await expect(button(page, 'Practice revision')).toBeVisible();
  await page.reload();
  await button(page, 'Practice revision').click();
  await verifySources();
  await button(page, 'Options for Practice revision').click();
  await button(page, 'Delete').click();
  await button(page, 'Delete chat').click();
  await expect(button(page, 'Practice revision')).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'Temporary chat')).toBeEnabled();
  await expect(page.locator('.history-line')).toHaveCount(0);
});

test('Stopping a partial answer leaves a restorable draft and no saved chat', async ({ page }) => {
  await signUp(page);
  const question = 'Slow local practice answer';
  await input(page).fill(question);
  await button(page, 'Send message').click();
  await page.getByRole('button', { name: /18\+.*Send/ }).click();
  await expect(page.locator('.answer .prose')).toContainText('Let’s');
  await button(page, 'Stop streaming').click();
  await expect(page.locator('.composer-dock').getByRole('alert')).toContainText('Answer stopped.');
  await button(page, 'Restore draft').click();
  await expect(input(page)).toHaveValue(question);
  await expect
    .poll(async () => {
      const response = await page.request.get('http://127.0.0.1:56196/status');
      return (await response.json()).active;
    })
    .toBe(0);
  await page.reload();
  await expect(button(page, 'Temporary chat')).toBeEnabled();
  await expect(page.locator('.history-line')).toHaveCount(0);
});

test('A calculator never assigns the same fee to two different colleges', async ({ page }) => {
  await signUp(page);
  const answer = await ask(page, 'Scholarship example with a mixed estimate', true);
  const tool = answer.locator('.fee-widget');
  await expect(tool.getByLabel('Annual tuition fee')).toHaveValue('');
  await expect(tool).toContainText('one college’s offer');
  await expect(tool).not.toContainText('Sample North / Sample South');
  await tool.getByLabel('Plan name').fill('North scholarship');
  await tool.getByLabel('Annual tuition fee').fill('240000');
  await tool.getByLabel('Scholarship', { exact: true }).fill('50');
  await expect(tool.getByTestId('cost')).toHaveText('₹4,80,000');
  await expect(tool.getByTestId('savings')).toHaveText('₹4,80,000');
  await tool.getByText('Save estimate').click();
  await expect(tool.locator('.tool-save')).toHaveText('Saved');
  await button(page, 'Saved tools').click();
  await expect(page.getByRole('dialog')).toContainText('North scholarship');
});
test('Auto-profile, editing memory and forgetting it', async ({ page }) => {
  await signUp(page);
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
  await signUp(page);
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

test('Landing offers interactive examples and keeps chat out of the page before sign-in', async ({
  page,
}) => {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find a college that fits you.');
  await expect(input(page)).toHaveCount(0);
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await button(page, 'Estimate fees').click();
  await page.getByLabel('Example scholarship').fill('50');
  await expect(page.locator('.sample-amounts p').first()).toContainText('₹4,00,000');
  await button(page, 'Plan your fees').click();
  await page.getByRole('group', { name: 'Tool examples' }).getByText('Compare colleges').click();
  await expect(page.locator('.sample-colleges strong').first()).toHaveText('Hillview');
  await button(page, 'Lowest hostel').click();
  await expect(page.locator('.sample-colleges strong').first()).toHaveText('Lakewood');
  await button(page, 'Discover courses').click();
  await button(page, 'Building things').click();
  await expect(page.locator('.course-result')).toContainText('Mechanical engineering');
  await page.getByText('What can I ask Abstract AI?').click();
  await expect(page.locator('details[open] p')).toBeVisible();
  await button(page, 'Get started').click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText('Privacy details')).toHaveAttribute('href', '/privacy');
  await expect(button(page, 'Sign up with Google')).toBeVisible();
  await expect(panel.locator('.google-button img')).toHaveJSProperty('complete', true);
  await button(page, 'Close dialog').click();
  await button(page, 'Sign in').click();
  await expect(panel.getByText('Sign in with Google')).toBeVisible();
  await button(page, 'Email me a sign-in link').click();
  await expect(button(page, 'Send sign-in link')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input(page)).toHaveCount(0);
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy at Abstract AI' })).toBeVisible();
  await page.getByText('Return to Abstract AI').click();
  await expect(button(page, 'Get started')).toBeEnabled();
});
test('Account name follows login, sign-out, reload and an account switch', async ({ page }) => {
  const first = await signUp(page, 'Ira Research');
  await expect(page.locator('.sidebar-bottom strong')).toHaveText('Ira Research');
  await expect(page.locator('.sidebar-bottom .avatar')).toHaveText('IR');
  await expect(button(page, 'Sign in')).toHaveCount(0);
  await expect(page.locator('.google-button')).toHaveCount(0);
  await button(page, 'Profile settings').click();
  await expect(page.locator('.profile-person')).toContainText('Ira Research');
  await page.keyboard.press('Escape');
  await ask(page, 'Plan my first year', true);
  await page.reload();
  await expect(input(page)).toBeEnabled();
  await expect(page.locator('.sidebar-bottom strong')).toHaveText('Ira Research');
  await expect(page.locator('.history-list')).toContainText('Plan my first year');
  await logout(page);
  await signUp(page, 'Ravi Sample');
  await expect(page.locator('.sidebar-bottom strong')).toHaveText('Ravi Sample');
  await expect(page.locator('.history-list')).not.toContainText('Plan my first year');
  await logout(page);
  await button(page, 'Sign in').click();
  await page.getByLabel('Email address').fill(first.email);
  await page.getByLabel('Password', { exact: true }).fill(first.password);
  await button(page, 'Sign in with email').click();
  await expect(input(page)).toBeEnabled();
  await expect(page.locator('.sidebar-bottom strong')).toHaveText('Ira Research');
  await page.locator('.history-list').getByTitle('Plan my first year').click();
  await expect(page.locator('.answer .followups')).toHaveCount(1);
});
test('An OAuth cancellation returns to the landing page and removes callback details', async ({
  page,
}) => {
  await page.goto('/?error=access_denied&error_description=synthetic-cancellation');
  await expect(page.locator('.front-status')).toContainText('Sign-in canceled');
  await expect(page).toHaveURL(/\/$/);
  await expect(input(page)).toHaveCount(0);
  await expect(button(page, 'Sign in with Google')).toBeEnabled();
});
test('Accessible Google actions on mobile and desktop with no horizontal overflow', async ({ page }) => {
  for (const [width, height] of [
    [1360, 850],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(button(page, 'Sign in with Google')).toBeVisible();
    expect(await page.locator('.landing').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await button(page, 'Sign up').click();
    await expect(button(page, 'Sign up with Google')).toBeVisible();
    const dialog = page.getByRole('dialog');
    expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(audit.violations.map((v) => [v.id, v.nodes[0].target])).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(button(page, 'Sign up')).toBeFocused();
  }
});
test('Turning off auto-memory preserves history while blocking new extraction and summaries', async ({
  page,
}) => {
  await signUp(page);
  await button(page, 'Profile settings').click();
  await button(page, 'Memory & auto-personalisation').click();
  const toggle = page.getByRole('switch', {
    name: 'Automatically remember details about me from chats',
  });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  const answer = await ask(
    page,
    'I am currently doing 12th PCM in Hyderabad. My budget is 3.5L per year.',
    true,
  );
  await expect(answer.locator('.updated-pill')).toHaveCount(0);
  await button(page, 'Profile settings').click();
  await button(page, 'Memory & auto-personalisation').click();
  await expect(page.getByText(/No memories yet/)).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
});
test('Signing out in one tab closes a second tab’s workspace', async ({ page, context }) => {
  await signUp(page);
  const second = await context.newPage();
  await second.goto('/');
  await expect(input(second)).toBeEnabled();
  await logout(page);
  await expect(button(second, 'Get started')).toBeEnabled();
  await expect(input(second)).toHaveCount(0);
});
test('A transient profile read is retried before editing the profile', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/profile', async (route) => {
    if (route.request().method() === 'GET' && ++attempts === 1) return route.abort('connectionreset');
    await route.continue();
  });
  await signUp(page, 'Demo Learner');
  expect(attempts).toBeGreaterThanOrEqual(2);
  await expect(button(page, 'Profile settings')).toBeEnabled();
  await expect(page.locator('.sidebar-bottom strong')).toHaveText('Demo Learner');
});

test('A delayed profile read keeps the editor closed until the correct details arrive', async ({
  page,
}) => {
  await signUp(page);
  await button(page, 'Profile settings').click();
  await page.getByLabel('Current city').fill('Chennai');
  await button(page, 'Save profile').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/profile', async (route) => {
    await pending;
    await route.continue();
  });
  await page.reload();
  try {
    await expect(button(page, 'Profile settings')).toBeDisabled();
    await expect(page.locator('.sidebar-bottom')).toContainText('Loading profile');
    await expect(input(page)).toBeEditable();
  } finally {
    release();
  }
  await button(page, 'Profile settings').click();
  await expect(page.getByLabel('Current city')).toHaveValue('Chennai');
});
