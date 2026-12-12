import React from 'react';
import ReactDOM from 'react-dom/client';
// Deep lucide imports: the barrel entry drags in all ~1500 icon modules
// (transform cost in Vite, parse cost in Node tests) for the few icons used.
import ScrollGuideDoc from '../content/scroll-guide.mdx';
import { ScrollApp } from './app/ScrollApp.jsx';
import './styles/concept-explain.css';

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ScrollApp Document={ScrollGuideDoc} />
    </React.StrictMode>
  );
}
