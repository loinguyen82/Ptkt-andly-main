import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps { children: ReactNode }
interface ErrorBoundaryState { hasError: boolean }

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("PTKT dashboard render error", error, info);
  }

  private retry = () => {
    this.setState({ hasError: false });
  };

  private reload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="flex min-h-screen items-center justify-center bg-trading-darkBg px-6 text-center text-white">
        <section
          aria-describedby="error-boundary-description"
          aria-labelledby="error-boundary-title"
          role="alert"
          className="max-w-md rounded-xl border border-red-500/30 bg-red-950/30 p-6"
        >
          <h1 id="error-boundary-title" className="text-lg font-semibold">Không thể hiển thị bảng phân tích</h1>
          <p id="error-boundary-description" className="mt-2 text-sm leading-6 text-slate-300">
            Đã xảy ra sự cố tạm thời khi hiển thị giao diện. Dữ liệu và thiết lập của bạn không bị thay đổi.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              autoFocus
              type="button"
              onClick={this.retry}
              className="rounded-md bg-white px-4 py-2 text-sm font-medium text-slate-950 transition-colors hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={this.reload}
              className="rounded-md border border-white/30 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Tải lại trang
            </button>
          </div>
        </section>
      </main>
    );
  }
}
