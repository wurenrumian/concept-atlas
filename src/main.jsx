import React from 'react';
import ReactDOM from 'react-dom/client';
// Deep lucide imports: the barrel entry drags in all ~1500 icon modules
// (transform cost in Vite, parse cost in Node tests) for the few icons used.
import Moon from 'lucide-react/icons/moon';
import Sun from 'lucide-react/icons/sun';
import * as Components from './components/index.js';
import ScrollGuideDoc from '../content/scroll-guide.mdx';
import { useAppearance } from './app/use-appearance.js';
import { SkinPicker } from './components/SkinPicker.jsx';
import { FigureScopeProvider } from './components/FigureScope.jsx';
import './styles/concept-explain.css';

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ScrollApp />
    </React.StrictMode>
  );
}

function ScrollApp() {
  const {
    skin,
    mode: theme,
    style,
    setSkin,
    setStyle,
    toggleMode
  } = useAppearance({ defaultMode: 'system' });

  return (
    <main className="continuous-page">
      <div className="continuous-toolbar">
        <SkinPicker skin={skin} style={style} onSkinChange={setSkin} onStyleChange={setStyle} />
        <button type="button" onClick={toggleMode} aria-label="切换主题" title="切换主题">
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>
      <FigureScopeProvider scope="document">
        <ScrollGuideDoc components={Components} />
      </FigureScopeProvider>
    </main>
  );
}
