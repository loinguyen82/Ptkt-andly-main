// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import ErrorBoundary from "./ErrorBoundary";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function BrokenPanel(): ReactElement {
  throw new Error("Internal diagnostic detail that must not be shown");
}

describe("ErrorBoundary", () => {
  it("shows an accessible generic recovery UI without exposing the thrown message", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <ErrorBoundary>
        <BrokenPanel />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("alert").getAttribute("aria-labelledby")).toBe("error-boundary-title");
    expect(screen.getByRole("heading", { name: "Không thể hiển thị bảng phân tích" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tải lại trang" })).toBeTruthy();
    expect(screen.queryByText("Internal diagnostic detail that must not be shown")).toBeNull();
  });

  it("re-renders its children when the user retries after a transient error", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let shouldThrow = true;

    function TransientPanel(): ReactElement {
      if (shouldThrow) {
        throw new Error("Temporary render failure");
      }

      return <p>Phân tích đã được khôi phục</p>;
    }

    render(
      <ErrorBoundary>
        <TransientPanel />
      </ErrorBoundary>,
    );

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));

    expect(screen.getByText("Phân tích đã được khôi phục")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
