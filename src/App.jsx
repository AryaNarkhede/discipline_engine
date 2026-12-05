import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { StoreProvider } from './lib/store';
import Sidebar from './components/Sidebar';
import RewardModal from './components/RewardModal';
import AuthModal from './components/AuthModal';
import TodayPage from './pages/Today';
import QuestsPage from './pages/Quests';
import CoachPage from './pages/Coach';
import InsightsPage from './pages/Insights';
import SquadPage from './pages/Squad';
import PrivacyPage from './pages/Privacy';

export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-forge-bg">
          <Sidebar />
          <main className="ml-20 lg:ml-64 p-6 lg:p-8 max-w-7xl">
            <Routes>
              <Route path="/" element={<TodayPage />} />
              <Route path="/quests" element={<QuestsPage />} />
              <Route path="/coach" element={<CoachPage />} />
              <Route path="/insights" element={<InsightsPage />} />
              <Route path="/squad" element={<SquadPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
            </Routes>
          </main>
          <RewardModal />
          <AuthModal />
        </div>
      </BrowserRouter>
    </StoreProvider>
  );
}
