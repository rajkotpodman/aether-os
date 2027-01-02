import React from "react";

interface Props {
  workspaceName?: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class WorkspaceErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "Unexpected workspace error",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-2xl border border-rose-500/35 bg-rose-500/10 p-6 text-center">
          <h3 className="text-sm font-semibold text-ink">
            {this.props.workspaceName ? `${this.props.workspaceName} hit a snag` : "Workspace error"}
          </h3>
          <p className="mt-1.5 text-xs text-muted">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="mt-4 cursor-pointer rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90"
          >
            Reload Workspace
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
