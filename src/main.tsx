import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// Netlify 免费徽章占右下角：该域名下底栏上移避开（不隐藏徽章）
if (location.hostname.endsWith('.netlify.app')) document.documentElement.classList.add('netlify-host');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
