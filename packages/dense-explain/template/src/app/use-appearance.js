import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_SKIN, normalizeSkin, DEFAULT_STYLE, normalizeStyle } from '../model/skins.js';

const STORAGE_KEY = 'concept_atlas_appearance';
const LEGACY_KEYS = ['concept_atlas_theme', 'concept_atlas_scroll_theme'];

function normalizeMode(value, fallback = 'dark') {
  if (value === 'dark' || value === 'light' || value === 'system') return value;
  return fallback;
}

/** Resolved light/dark for the OS preference; 'light' where it is unknown. */
function systemColorMode() {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/**
 * Compile-time defaults injected via Vite `define` (CLI --skin/--default-mode
 * or CONCEPT_ATLAS_* env vars). Absent defines resolve to the carrier fallbacks.
 */
const BUILD_DEFAULT_SKIN =
  typeof __ATLAS_DEFAULT_SKIN__ === 'string'
    ? normalizeSkin(__ATLAS_DEFAULT_SKIN__) || DEFAULT_SKIN
    : DEFAULT_SKIN;
const BUILD_DEFAULT_MODE =
  typeof __ATLAS_DEFAULT_MODE__ === 'string' &&
  (__ATLAS_DEFAULT_MODE__ === 'dark' ||
    __ATLAS_DEFAULT_MODE__ === 'light' ||
    __ATLAS_DEFAULT_MODE__ === 'system')
    ? __ATLAS_DEFAULT_MODE__
    : null;
const BUILD_DEFAULT_STYLE =
  typeof __ATLAS_DEFAULT_STYLE__ === 'string'
    ? normalizeStyle(__ATLAS_DEFAULT_STYLE__) || DEFAULT_STYLE
    : DEFAULT_STYLE;

function readStoredAppearance(fallbackMode) {
  const fallback = normalizeMode(fallbackMode, 'system');
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        skin: normalizeSkin(parsed?.skin) || BUILD_DEFAULT_SKIN,
        // Corrupt/missing mode falls back to the carrier default instead of
        // silently coercing to dark.
        mode: normalizeMode(parsed?.mode, fallback),
        style: normalizeStyle(parsed?.style) || BUILD_DEFAULT_STYLE
      };
    }
  } catch {
    // Storage unavailable or corrupted payload: fall through to the legacy
    // keys below. Every localStorage access is inside a try/catch because
    // reading it can itself throw (private mode), which used to crash the
    // useState initializer.
  }
  try {
    for (const key of LEGACY_KEYS) {
      const legacy = localStorage.getItem(key);
      if (legacy === 'dark' || legacy === 'light') {
        return { skin: BUILD_DEFAULT_SKIN, mode: legacy, style: BUILD_DEFAULT_STYLE };
      }
    }
  } catch {
    // Storage unavailable: fall through to the defaults.
  }
  return { skin: BUILD_DEFAULT_SKIN, mode: fallback, style: BUILD_DEFAULT_STYLE };
}

// Exported for tests: the storage-hardening behaviour (throwing localStorage,
// corrupt payloads) has no React surface to observe through.
export { readStoredAppearance, normalizeMode, systemColorMode };

/**
 * Shared appearance state for both carriers (atlas & scroll): palette
 * (`data-skin`) x mode (`data-theme`) x component style pack (`data-style`).
 * Applies the attributes on <html> and persists the choice under one
 * localStorage key so both pages stay in sync.
 */
export function useAppearance({ defaultMode = 'system' } = {}) {
  const [appearance, setAppearance] = useState(() =>
    readStoredAppearance(BUILD_DEFAULT_MODE || defaultMode)
  );
  const [systemMode, setSystemMode] = useState(systemColorMode);

  // Follow OS light/dark changes live while the preference is 'system'; a
  // manual light/dark choice stops following (until 'system' is chosen again).
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = event => setSystemMode(event.matches ? 'dark' : 'light');
    onChange(query);
    query.addEventListener?.('change', onChange) ?? query.addListener?.(onChange);
    return () => {
      query.removeEventListener?.('change', onChange) ?? query.removeListener?.(onChange);
    };
  }, []);

  const resolvedMode = appearance.mode === 'system' ? systemMode : appearance.mode;

  useEffect(() => {
    document.documentElement.setAttribute('data-skin', appearance.skin);
    document.documentElement.setAttribute('data-theme', resolvedMode);
    document.documentElement.setAttribute('data-style', appearance.style);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
    } catch {
      // Storage may be unavailable (private mode); switching still works in-memory.
    }
  }, [appearance, resolvedMode]);

  const setSkin = useCallback(skin => {
    setAppearance(prev => ({ ...prev, skin: normalizeSkin(skin) || prev.skin }));
  }, []);
  const setMode = useCallback(mode => {
    setAppearance(prev => ({ ...prev, mode: normalizeMode(mode, prev.mode) }));
  }, []);
  const toggleMode = useCallback(() => {
    setAppearance(prev => ({ ...prev, mode: resolvedMode === 'dark' ? 'light' : 'dark' }));
  }, [resolvedMode]);
  const setStyle = useCallback(style => {
    setAppearance(prev => ({ ...prev, style: normalizeStyle(style) || prev.style }));
  }, []);

  return {
    skin: appearance.skin,
    // Consumers (toolbar icon) read the resolved theme; the stored
    // preference itself may still be 'system'.
    mode: resolvedMode,
    modePreference: appearance.mode,
    style: appearance.style,
    setSkin,
    setMode,
    toggleMode,
    setStyle
  };
}
