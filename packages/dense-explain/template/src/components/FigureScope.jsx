import React from 'react';

/**
 * Numbering scope for figures. The scroll carrier keeps the default `document`
 * scope so the whole article shares one sequence; the scope key stays available
 * for embedders that need isolated counters. Kept out of the component barrel on
 * purpose: it is renderer plumbing, not an MDX component.
 */
export const FigureScope = React.createContext('document');

export function FigureScopeProvider({ scope, children }) {
  return <FigureScope.Provider value={scope || 'document'}>{children}</FigureScope.Provider>;
}

export function useFigureScope() {
  return React.useContext(FigureScope);
}
