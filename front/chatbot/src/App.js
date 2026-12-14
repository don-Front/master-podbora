import { useLayoutEffect } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { AdminPage } from './pages/AdminPage';
import { WidgetPage } from './pages/WidgetPage';
import './App.css';
import './cssOrder';

function App() {
  const basename = (process.env.PUBLIC_URL || '').replace(/\/$/, '') || undefined;

  useLayoutEffect(() => {
    const embedded = window.parent !== window;
    document.documentElement.classList.toggle('widget-embed', embedded);
    document.body.classList.toggle('widget-embed', embedded);
    return () => {
      document.documentElement.classList.remove('widget-embed');
      document.body.classList.remove('widget-embed');
    };
  }, []);

  return (
    <Router basename={basename}>
      <div className="App">
        <Routes>
          <Route path="/" element={<WidgetPage />} />
          <Route path="/admin" element={<AdminPage />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;
