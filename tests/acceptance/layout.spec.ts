import { expect, type Locator } from "@playwright/test";
import {
  biography, editor, expectNoHorizontalOverflow, longTitle, openHomepageEditor,
  projectMenu, projectsToggle, seed, signIn, tabThroughLinks, test, usePoster, viewports, waitForRender, workspace,
} from "./fixtures";

for (const width of viewports) {
  test(`RESP-003 and CMS-034: public routes, Projects and homepage editor at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await usePoster(page);
    await page.goto("/");
    await waitForRender(page);
    await expectNoHorizontalOverflow(page);
    await expect(biography(page)).toBeVisible();
    const inset = await page.locator(".print").evaluate(print => {
      const frame = print.getBoundingClientRect();
      const text = document.querySelector(".biography")!.getBoundingClientRect();
      return { top: text.top - frame.top, bottom: frame.bottom - text.bottom };
    });
    if (width >= 640) {
      expect(Math.abs(inset.top - inset.bottom), "INTRO-008: equal space above and below the biography").toBeLessThan(1);
    } else {
      expect(inset.top, "phone biography top inset").toBe(32);
    }
    await expect(page.locator("#portfolio-name")).toHaveCSS("display", width < 640 ? "none" : "block");
    const toggle = projectsToggle(page);
    await expect(toggle).toHaveAttribute("aria-controls", width < 1024 ? "mobile-projects" : "project-list");
    await toggle.press("Enter");
    await expect(projectMenu(page).getByRole("link", { name: longTitle, exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press("Escape");
    await expect(projectMenu(page)).toBeHidden();
    await expect(toggle).toBeFocused();
    await page.goto("/work/audience-stories");
    await waitForRender(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(longTitle);
    await expectNoHorizontalOverflow(page);
    await page.goto("/admin");
    await waitForRender(page);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await signIn(page);
    await expect(editor(page)).toBeVisible();
    await waitForRender(page);
    await expectNoHorizontalOverflow(page);
  });
}

async function expectInsideViewportX(locator: Locator) {
  await expect(locator).toBeVisible();
  const { left, right, width } = await locator.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, width: innerWidth };
  });
  expect(left, "left edge of content or control").toBeGreaterThanOrEqual(0);
  expect(right, "right edge of content or control").toBeLessThanOrEqual(width);
}

for (const condition of [
  { name: "200% text enlargement", width: 390, height: 844, enlarge: true },
  { name: "400% reflow equivalent to 1280 × 1000 at browser zoom", width: 320, height: 250, enlarge: false },
]) {
  test(`ACCESS-022 and CMS-034: ${condition.name}`, async ({ page, request }) => {
    const { width, height, enlarge } = condition;
    await page.setViewportSize({ width, height });
    await usePoster(page);
    await seed(request, { hasResume: true });
    const enlargeText = async (...fluidCopy: Locator[]) => {
      if (!enlarge) return;
      const styles = await Promise.all(fluidCopy.map(async locator => ({
        locator,
        size: await locator.evaluate(element => parseFloat(getComputedStyle(element).fontSize)),
      })));
      await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      await expect(page.locator("html")).toHaveCSS("font-size", "32px");
      // Viewport-unit clamps and fixed pixel values do not double with root size.
      for (const { locator, size } of styles) {
        await locator.evaluate((element, size) => {
          if (element instanceof HTMLElement) element.style.setProperty("font-size", `${size * 2}px`, "important");
        }, size);
        expect(await locator.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeCloseTo(size * 2, 2);
      }
      await waitForRender(page);
    };

    await page.goto("/#contact");
    const contact = page.getByRole("region", { name: "Contact" });
    await enlargeText(contact.locator("p:not(.ink)"));
    await expect(contact).toContainText("I’m looking for a job or internship in media and film.");
    await contact.focus();
    for (const name of ["email", "LinkedIn", "résumé"]) {
      const link = contact.getByRole("link", { name, exact: true });
      await tabThroughLinks(page);
      await expect(link).toBeFocused();
      await expect.poll(() => link.evaluate(element => {
        const header = document.querySelector("header");
        const top = header?.getBoundingClientRect().bottom ?? 0;
        const style = getComputedStyle(element);
        const outline = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
        return Math.min(...[...element.getClientRects()].flatMap(rect => [
          rect.top - top - outline, innerHeight - rect.bottom - outline,
        ]));
      }), `${name} and its outline must clear the sticky header and viewport edges`).toBeGreaterThanOrEqual(0);
      await expectInsideViewportX(link);
    }
    await expectNoHorizontalOverflow(page);

    await projectsToggle(page).press("Enter");
    const titleLink = projectMenu(page).getByRole("link", { name: longTitle, exact: true });
    await titleLink.scrollIntoViewIfNeeded();
    await expectInsideViewportX(titleLink);
    await expectNoHorizontalOverflow(page);
    await titleLink.click();
    const title = page.getByRole("heading", { level: 1 });
    const time = page.locator(".video-player__time");
    await enlargeText(title, time);
    await expect(title).toHaveText(longTitle);
    await expectInsideViewportX(title);
    const play = page.getByRole("button", { name: "Play video", exact: true });
    await play.focus();
    await expect(play).toBeFocused();
    await expectInsideViewportX(play);
    await expectInsideViewportX(time);
    await expectNoHorizontalOverflow(page);

    await openHomepageEditor(page);
    await enlargeText(editor(page));
    await expectInsideViewportX(editor(page));
    await expectInsideViewportX(workspace(page).getByRole("link", { name: "Homepage", exact: true }));
    await expectNoHorizontalOverflow(page);
  });
}
