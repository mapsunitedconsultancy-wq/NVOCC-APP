import { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';

/**
 * Fix 14 N1: a page without a record address of its own opens one record when it is sent "open:<id>" (from the search
 * window, Today, a report or the job history). The page says how it shows that record; false = it is not in the list.
 */
export function useOpenRecord(open: (id: string) => boolean): void {
  const { viewParam, setViewParam, showToast, companyDataLoaded } = useApp();
  const latest = useRef(open); latest.current = open;
  useEffect(() => {
    if (!viewParam?.startsWith('open:') || !companyDataLoaded) return;
    if (!latest.current(viewParam.slice('open:'.length))) showToast('warning', 'Not in the list', 'That record is no longer there. It may have been deleted.');
    setViewParam(undefined);
  }, [viewParam, companyDataLoaded, setViewParam, showToast]);
}
