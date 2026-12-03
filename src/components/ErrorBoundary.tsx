import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let msg = error?.message || 'Đã xảy ra lỗi không xác định.';
    try {
      const parsed = JSON.parse(msg) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed === 'object' && parsed.error) {
        msg = `Lỗi truy cập dữ liệu Firebase (${parsed.operationType || 'read'}${parsed.path ? ` · ${parsed.path}` : ''}): ${parsed.error}`;
      }
    } catch {
      // plain error message
    }
    return { hasError: true, message: msg };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="wrap" style={{ paddingBlock: '36px' }}>
          <section className="panel auth-gate" role="alert">
            <header>
              <h2>Không thể hiển thị nội dung</h2>
            </header>
            <div className="than">
              <p className="auth-gate-lead">{this.state.message}</p>
              <button
                type="button"
                className="btn chinh"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.reload();
                }}
              >
                Tải lại trang
              </button>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
