import { render, screen } from "@testing-library/react";
import { Logo } from "@/components/brand/Logo";

test("full logo is an accessible image named Jolt with a wordmark", () => {
  const { container } = render(<Logo />);
  expect(screen.getByRole("img", { name: "Jolt" })).toBeInTheDocument();
  expect(container.querySelector('[data-part="wordmark"]')).not.toBeNull();
});

test("mark variant has no wordmark", () => {
  const { container } = render(<Logo variant="mark" />);
  expect(screen.getByRole("img", { name: "Jolt" })).toBeInTheDocument();
  expect(container.querySelector('[data-part="wordmark"]')).toBeNull();
});

test("white variant paints the wordmark white", () => {
  const { container } = render(<Logo variant="white" />);
  expect(container.querySelector('[data-part="wordmark"]')?.getAttribute("fill")).toBe("#FFFFFF");
});
