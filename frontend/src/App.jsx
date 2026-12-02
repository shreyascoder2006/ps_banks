import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { ToastProvider } from './components/Toast';
import { RealtimeProvider } from './lib/realtime';
import StoryMode from './components/StoryMode';
import Overview from './pages/Overview';
import Pulse from './pages/Pulse';
import Segments from './pages/Segments';
import Forecast from './pages/Forecast';
import ProductTrends from './pages/ProductTrends';
import MarketSentiment from './pages/MarketSentiment';
import Complaints from './pages/Complaints';
import Assistant from './pages/Assistant';
import Blockchain from './pages/Blockchain';
import ComplaintInsights from './pages/ComplaintInsights';
import Customer360 from './pages/Customer360';
import FrontlineAssist from './pages/FrontlineAssist';
import Outreach from './pages/Outreach';

export default function App() {
  return (
      <ToastProvider>
      <RealtimeProvider>
      <BrowserRouter>
        <StoryMode />
        <Routes>
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/" element={<Layout><Overview /></Layout>} />
          <Route path="/pulse" element={<Layout><Pulse /></Layout>} />
          <Route path="/customers/:id" element={<Layout><Customer360 /></Layout>} />
          <Route path="/outreach" element={<Layout><Outreach /></Layout>} />
          <Route path="/segments" element={<Layout><Segments /></Layout>} />
          <Route path="/forecast" element={<Layout><Forecast /></Layout>} />
          <Route path="/trends" element={<Layout><ProductTrends /></Layout>} />
          <Route path="/sentiment" element={<Layout><MarketSentiment /></Layout>} />
          <Route path="/complaints" element={<Layout><Complaints /></Layout>} />
          <Route path="/complaints/insights" element={<Layout><ComplaintInsights /></Layout>} />
          <Route path="/assistant" element={<Layout><Assistant /></Layout>} />
          <Route path="/frontline" element={<Layout><FrontlineAssist /></Layout>} />
          <Route path="/blockchain" element={<Layout><Blockchain /></Layout>} />
        </Routes>
      </BrowserRouter>
      </RealtimeProvider>
      </ToastProvider>
  );
}
