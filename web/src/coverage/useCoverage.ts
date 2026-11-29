import { useEffect, useState } from 'react';

import { loadCoverageData } from './meta';
import type { CoverageData } from './meta';

export type CoverageState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: CoverageData };

export function useCoverage(): CoverageState {
  const [state, setState] = useState<CoverageState>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    loadCoverageData()
      .then((data) => {
        if (live) setState({ status: 'ready', data });
      })
      .catch((error: unknown) => {
        if (live) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      });
    return () => {
      live = false;
    };
  }, []);

  return state;
}
