import { build } from 'vite';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { normalizeSkin, normalizeStyle } from '../src/model/skins.js';
import { analyzeMdxSource } from '../src/model/validate-content.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

/**
 * Optional compile-time appearance defaults, read from the environment and
 * forwarded as `define`s. The carrier HTML plugin replaces the placeholders
 * inside the anti-flash inline script only when these are configured.
 */
function appearanceDefines() {
  const define = {};
  const skin = normalizeSkin(process.env.CONCEPT_ATLAS_SKIN || '');
  const mode = process.env.CONCEPT_ATLAS_DEFAULT_MODE;
  const style = normalizeStyle(process.env.CONCEPT_ATLAS_STYLE || '');
  if (skin) define.__ATLAS_DEFAULT_SKIN__ = JSON.stringify(skin);
  if (['dark', 'light', 'system'].includes(mode))
    define.__ATLAS_DEFAULT_MODE__ = JSON.stringify(mode);
  if (style) define.__ATLAS_DEFAULT_STYLE__ = JSON.stringify(style);
  return define;
}

/**
 * The demo document mounted by the carrier. Unlike the npm template (which
 * aliases the user's MDX), the repository hardcodes its demo in main.jsx,
 * so the build reads it to derive the tab title and the set of optional
 * renderers actually needed. content/compile-runtime.mdx is a test-only
 * reference and never reaches this build, so it must not feed detection.
 */
function demoSource() {
  const demo = path.resolve(rootDir, 'content/scroll-guide.mdx');
  return fs.existsSync(demo) ? { demo, source: fs.readFileSync(demo, 'utf8') } : null;
}

/**
 * Builds the standalone carrier HTML. `__ATLAS_FEATURES__` mirrors the CLI's
 * per-document stubbing so a demo that never uses <Math>/<Mermaid> skips the
 * KaTeX fonts and Mermaid module graph instead of bundling them unconditionally.
 */
async function buildCarrier(baseDefine) {
  // The repository demo is a self-contained showcase: its `dist/` has no
  // assets/ dir, so it opts into inlining (the CLI default is now to link).
  const define = { ...baseDefine, __ATLAS_INLINE_ASSETS__: 'true' };
  const demo = demoSource();
  if (demo) {
    // One tokenize pass yields both the tab title and the renderer flags.
    const { title, features } = analyzeMdxSource(demo.source);
    if (title) {
      define.__ATLAS_PAGE_TITLE__ = JSON.stringify(title);
      console.log(`🔖 index.html 标签页标题：${title}`);
    }
    define.__ATLAS_FEATURES__ = JSON.stringify(features);
    const dropped = [features.math ? null : 'KaTeX', features.pele ? null : 'Pele'].filter(Boolean);
    if (dropped.length) console.log(`⚡ index.html 省略未使用的渲染器：${dropped.join('、')}`);
  }

  await build({
    root: rootDir,
    define,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      rollupOptions: { input: path.resolve(rootDir, 'index.html') }
    }
  });
}

async function runBuild() {
  console.log('🚀 开始构建 Dense Explain 知识讲解页面...');

  try {
    const distDir = path.resolve(rootDir, 'dist');
    fs.rmSync(distDir, { recursive: true, force: true });
    fs.mkdirSync(distDir, { recursive: true });

    const define = appearanceDefines();
    if (define.__ATLAS_DEFAULT_SKIN__ || define.__ATLAS_DEFAULT_MODE__) {
      console.log(
        `🎨 默认外观：skin=${define.__ATLAS_DEFAULT_SKIN__ || '(carrier 默认)'} mode=${define.__ATLAS_DEFAULT_MODE__ || '(carrier 默认)'}`
      );
    }

    await buildCarrier(define);

    console.log('✅ 构建成功！产物已生成到 dist/index.html。');
  } catch (err) {
    console.error('❌ 构建失败：', err);
    process.exit(1);
  }
}

runBuild();
