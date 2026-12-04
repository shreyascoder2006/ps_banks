import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { ToastProvider } from './components/Toast';
import { RealtimeProvider } from './lib/realtime';
import Overview from './pages/Overview';

const Landing = lazy(() => import('./landing/Landing'));

const Pulse = lazy(() => import('./pages/Pulse'));
const Segments = lazy(() => import('./pages/Segments'));
const Forecast = lazy(() => import('./pages/Forecast'));
const ProductTrends = lazy(() => import('./pages/ProductTrends'));
const MarketSentiment = lazy(() => import('./pages/MarketSentiment'));
const Complaints = lazy(() => import('./pages/Complaints'));
const Assistant = lazy(() => import('./pages/Assistant'));
const Blockchain = lazy(() => import('./pages/Blockchain'));
const ComplaintInsights = lazy(() => import('./pages/ComplaintInsights'));
const Customer360 = lazy(() => import('./pages/Customer360'));
const FrontlineAssist = lazy(() => import('./pages/FrontlineAssist'));
const Outreach = lazy(() => import('./pages/Outreach'));
const WhatsAppBot = lazy(() => import('./pages/WhatsAppBot'));

export default function App() {
  return (
    <ToastProvider>
      <RealtimeProvider>
        <BrowserRouter>
          <Routes>
            <Route
              path="/"
              element={
                <Suspense fallback={<div className="min-h-screen bg-[#060607]" aria-busy="true" />}>
                  <Landing />
                </Suspense>
              }
            />
            <Route path="/welcome" element={<Navigate to="/" replace />} />
            <Route path="/login" element={<Navigate to="/overview" replace />} />
            <Route element={<Layout />}>
              <Route path="/overview" element={<Overview />} />
              <Route path="/pulse" element={<Pulse />} />
              <Route path="/customers/:id" element={<Customer360 />} />
              <Route path="/outreach" element={<Outreach />} />
              <Route path="/segments" element={<Segments />} />
              <Route path="/forecast" element={<Forecast />} />
              <Route path="/trends" element={<ProductTrends />} />
              <Route path="/sentiment" element={<MarketSentiment />} />
              <Route path="/complaints" element={<Complaints />} />
              <Route path="/complaints/insights" element={<ComplaintInsights />} />
              <Route path="/assistant" element={<Assistant />} />
              <Route path="/frontline" element={<FrontlineAssist />} />
              <Route path="/whatsapp" element={<WhatsAppBot />} />
              <Route path="/blockchain" element={<Blockchain />} />
              <Route path="*" element={<Navigate to="/overview" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </RealtimeProvider>
    </ToastProvider>
  );
}
