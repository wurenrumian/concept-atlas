import Moon from 'lucide-react/icons/moon';
import Sun from 'lucide-react/icons/sun';
import * as Components from '../components/index.js';
import { useAppearance } from './use-appearance.js';
import { SkinPicker } from '../components/SkinPicker.jsx';
import { FigureScopeProvider } from '../components/FigureScope.jsx';

/**
 * The page shell shared by every carrier.
 *
 * It owns the toolbar, appearance state and figure scope; the document itself
 * is injected as a component so the same shell can mount the demo guide
 * (src/main.jsx), a user's page (the CLI build) or a live-preview document
 * (src/app/boot.jsx). Keeping one shell is what makes a preview trustworthy:
 * the previewed fragment is rendered inside the same reading column, section
 * rhythm and theme as the built page.
 */
export function ScrollApp({ Document, defaultMode = 'system' }) {
  const {
    skin,
    mode: theme,
    style,
    setSkin,
    setStyle,
    toggleMode
  } = useAppearance({ defaultMode });

  return (
    <main className="continuous-page">
      <div className="continuous-toolbar">
        <SkinPicker skin={skin} style={style} onSkinChange={setSkin} onStyleChange={setStyle} />
        <button type="button" onClick={toggleMode} aria-label="切换主题" title="切换主题">
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>
      <FigureScopeProvider scope="document">
        <Document components={Components} />
      </FigureScopeProvider>
    </main>
  );
}
