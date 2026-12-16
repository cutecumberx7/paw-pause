import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { error: null };

  public static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[PawPause] Render error caught by ErrorBoundary:", error, info);
  }

  public render(): ReactNode {
    if (this.state.error) {
      return (
        <div
          style={{
            width: "100%",
            height: "100%",
            padding: "24px",
            background: "#fff7ed",
            color: "#7c2d12",
            fontFamily: "system-ui, sans-serif",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            justifyContent: "center",
          }}
        >
          <h2 style={{ margin: 0 }}>PawPause 界面渲染异常</h2>
          <pre
            style={{
              margin: 0,
              padding: "12px",
              borderRadius: "10px",
              background: "#ffedd5",
              whiteSpace: "pre-wrap",
              fontSize: "12px",
            }}
          >
            {this.state.error.message}
          </pre>
          <button
            onClick={() => window.location.reload()}
            style={{
              alignSelf: "flex-start",
              padding: "8px 14px",
              borderRadius: "10px",
              border: "none",
              background: "#f59e0b",
              color: "#fff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            重新加载界面
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
