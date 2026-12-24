export const TOUR_OPEN_EVENT = 'lo:tour-open';
export const TOUR_VISIBLE_EVENT = 'lo:tour-visible';

export interface TourOpenDetail {
  id: string;
  auto?: boolean;
}

export function requestTour(id: string, options: { auto?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<TourOpenDetail>(TOUR_OPEN_EVENT, {
      detail: { id, ...(options.auto ? { auto: true } : {}) }
    })
  );
}

/** Lets native child webviews (which paint above HTML) hide while a tour overlay is up. */
export function notifyTourVisible(visible: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<boolean>(TOUR_VISIBLE_EVENT, { detail: visible }));
}
