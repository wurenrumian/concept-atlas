import React from 'react';
import ReactDOM from 'react-dom/client';
import { ScrollApp } from './ScrollApp.jsx';
import '../styles/concept-explain.css';

/**
 * Live-preview entry used by `dense-explain serve`.
 *
 * The document is not imported statically: the server chooses it per request
 * and passes its Vite-servable URL as `?doc=`. This keeps one warm module graph
 * (React, components, styles) while a new or edited document only costs its
 * own MDX transform. `@vite-ignore` is required because the specifier is only
 * known at runtime; the browser fetches it from the dev server like any other
 * module.
 */
const encoded = new URL(import.meta.url).searchParams.get('d');
if (!encoded) throw new Error('Live preview entry is missing its ?d= parameter.');
// base64url keeps the encoded path free of dots: a query value ending in
// ".mdx" makes Vite's esbuild plugin take this .jsx module for MDX.
const docUrl = new TextDecoder().decode(
  Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
);

const { default: Document } = await import(/* @vite-ignore */ docUrl);

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ScrollApp Document={Document} />
    </React.StrictMode>
  );
}
