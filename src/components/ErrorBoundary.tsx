import { Component, type ErrorInfo, type ReactNode } from "react";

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
    message: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Erro inesperado ao carregar o editor.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("CapStudio ErrorBoundary:", error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    try {
      localStorage.removeItem("capstudio_draft_v1");
      localStorage.removeItem("legendastudio_draft_v1");
      localStorage.removeItem("capstudio_theme_v1");
    } catch {
      // ignore storage errors in strict privacy contexts
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh w-full bg-[#0D0E11] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-white/10 bg-[#14161B] p-6 shadow-2xl space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 font-bold">
              !
            </div>
            <div>
              <h1 className="text-base font-semibold text-zinc-100">
                Não foi possível abrir o CapStudio
              </h1>
              <p className="text-xs text-zinc-400">
                Ocorreu um erro ao carregar o aplicativo ou um rascunho local.
              </p>
            </div>
          </div>

          {this.state.message && (
            <p className="text-[11px] font-mono text-zinc-300 bg-black/30 border border-white/5 rounded-md p-2.5 break-words">
              {this.state.message}
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="px-3.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0D0E11] text-xs font-semibold transition-colors"
            >
              Recarregar página
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="px-3.5 py-2 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 text-xs font-medium transition-colors"
            >
              Limpar rascunho e recarregar
            </button>
          </div>
        </div>
      </div>
    );
  }
}
