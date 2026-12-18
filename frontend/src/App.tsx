import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { TelemetryInitializer } from './components/TelemetryInitializer';

// The map is the landing page, so its code starts downloading right away
// (index.html also preloads it); every other screen loads on first visit.
const fullMapPage = import('./pages/FullMapPage');
const FullMapPage = lazy(async () => ({ default: (await fullMapPage).FullMapPage }));

const Dashboard = lazy(async () => ({
  default: (await import('./pages/Dashboard')).Dashboard,
}));
const RegionExplorer = lazy(async () => ({
  default: (await import('./pages/RegionExplorer')).RegionExplorer,
}));
const AnalysisView = lazy(async () => ({
  default: (await import('./pages/AnalysisView')).AnalysisView,
}));
const MapPage = lazy(async () => ({
  default: (await import('./pages/MapPage')).MapPage,
}));
const CompareView = lazy(async () => ({
  default: (await import('./pages/CompareView')).CompareView,
}));
const ExportCenter = lazy(async () => ({
  default: (await import('./pages/ExportCenter')).ExportCenter,
}));
const ApiDocsPage = lazy(async () => ({
  default: (await import('./pages/ApiDocsPage')).ApiDocsPage,
}));
const AdminPage = lazy(async () => ({
  default: (await import('./pages/AdminPage')).AdminPage,
}));

function App() {
  return (
    <>
      <TelemetryInitializer />
      <Suspense fallback={<div className="page-loading" role="status" aria-label="Loading" />}>
        <Routes>
          <Route path="/documentation" element={<ApiDocsPage />} />
          <Route path="/admin/*" element={<AdminPage />} />
          <Route path="/" element={<Layout />}>
            <Route index element={<Navigate to="/map" replace />} />
            <Route path="map" element={<FullMapPage />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="regions" element={<RegionExplorer />} />
            <Route path="regions/:regionId" element={<AnalysisView />} />
            <Route path="analysis/:regionId" element={<AnalysisView />} />
            <Route path="map/:regionId" element={<MapPage />} />
            <Route path="compare/:regionId" element={<CompareView />} />
            <Route path="exports" element={<ExportCenter />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}

export default App;
