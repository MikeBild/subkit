import type { Page } from "playwright";

declare global {
  interface Window {
    calmPaintedText: (root: Element) => string;
  }
}

export async function installPaintedText(page: Page) {
  await page.evaluate(() => {
    window.calmPaintedText = (root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let text = "";
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (!parent || getComputedStyle(parent).visibility !== "visible") continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const painted = [...range.getClientRects()].some((rect) => {
          let left = rect.left,
            right = rect.right,
            top = rect.top,
            bottom = rect.bottom;
          for (let ancestor: Element | null = parent; ancestor; ancestor = ancestor.parentElement) {
            const style = getComputedStyle(ancestor);
            if (
              style.display === "none" ||
              Number(style.opacity) === 0 ||
              style.contentVisibility === "hidden"
            )
              return false;
            const box = ancestor.getBoundingClientRect();
            const inset = style.clipPath.match(/^inset\(([^)]+)\)$/);
            if (inset) {
              const tokens = inset[1]!.split(/\s+/);
              const [first = "0", second = first, third = first, fourth = second] = tokens;
              const [a = 0, b = 0, c = 0, d = 0] = [first, second, third, fourth].map(
                (value, index) => {
                  const dimension = index % 2 === 0 ? box.height : box.width;
                  return value.endsWith("%")
                    ? (Number.parseFloat(value) * dimension) / 100
                    : Number.parseFloat(value);
                },
              );
              left = Math.max(left, box.left + d);
              right = Math.min(right, box.right - b);
              top = Math.max(top, box.top + a);
              bottom = Math.min(bottom, box.bottom - c);
            }
            if (style.display !== "contents") {
              if (["hidden", "clip", "scroll", "auto"].includes(style.overflowX)) {
                left = Math.max(left, box.left);
                right = Math.min(right, box.right);
              }
              if (["hidden", "clip", "scroll", "auto"].includes(style.overflowY)) {
                top = Math.max(top, box.top);
                bottom = Math.min(bottom, box.bottom);
              }
            }
          }
          return right > left && bottom > top;
        });
        if (painted) text += node.textContent ?? "";
      }
      return text;
    };
  });
}
