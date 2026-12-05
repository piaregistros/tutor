import { Component, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ChildHomePage, GatePage } from "./home.tsx";
import { ChildAdmin, InkLab, ParentPage } from "./parent.tsx";
import { PlacementPage, SheetPage, TestPage } from "./practice.tsx";
import { HistoryPage, RecordsPage } from "./records.tsx";
import { Luma } from "./visuals.tsx";

export function App() {
  return (
    <Guard>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<GatePage />} />
          <Route path="/nino/:id" element={<ChildHomePage />} />
          <Route path="/nino/:id/registro" element={<RecordsPage />} />
          <Route path="/nino/:id/historial" element={<HistoryPage />} />
          <Route path="/nino/:id/hoja" element={<SheetPage />} />
          <Route path="/nino/:id/colocacion" element={<PlacementPage />} />
          <Route path="/nino/:id/prueba" element={<TestPage />} />
          <Route path="/familia" element={<ParentPage />} />
          <Route path="/familia/nino/:id" element={<ChildAdmin />} />
          <Route path="/familia/letra" element={<InkLab />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </Guard>
  );
}

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="shell">
          <div className="card center">
            <Luma mood="think" />
            <h1>Ha pasado algo</h1>
            <button type="button" className="btn primary" onClick={() => window.location.reload()}>
              Recargar
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
