import { render, screen } from "@testing-library/react";
import { ReviewNote } from "@/components/owner/review-note";

test("the owner sees Jolt's note on a returned or suspended chalet", () => {
  const { rerender, container } = render(<ReviewNote status="draft" note="أكمل الصور" />);
  expect(screen.getByText("أعاد فريق Jolt الشاليه للتعديل")).toBeInTheDocument();
  expect(screen.getByText("أكمل الصور")).toBeInTheDocument();
  rerender(<ReviewNote status="suspended" note="شكاوى متكررة" />);
  expect(screen.getByText("أوقف فريق Jolt هذا الشاليه")).toBeInTheDocument();
  rerender(<ReviewNote status="active" note={null} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<ReviewNote status="draft" note={null} />);
  expect(container).toBeEmptyDOMElement();
});
