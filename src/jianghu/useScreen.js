import { useEffect, useState } from 'react';

export function useScreen(queryText) {
  const [matches, setMatches] = useState(() => window.matchMedia(queryText).matches);
  useEffect(() => {
    const query = window.matchMedia(queryText);
    const adjust = () => setMatches(query.matches);
    adjust();
    query.addEventListener('change', adjust);
    return () => query.removeEventListener('change', adjust);
  }, [queryText]);
  return matches;
}
