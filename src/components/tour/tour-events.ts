export const TOUR_OPEN_EVENT = 'lo:tour-open';
export const TOUR_VISIBLE_EVENT = 'lo:tour-visible';
export const SUBVIEW_ENTER_EVENT = 'lo:subview-enter';

export interface TourOpenDetail {
  id: string;
  auto?: boolean;
}

export interface SubviewEnterDetail {
  id: string;
}

export function requestTour(id: string, options: { auto?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<TourOpenDetail>(TOUR_OPEN_EVENT, {
      detail: { id, ...(options.auto ? { auto: true } : {}) }
    })
  );
}

/** A nested screen (tab, mode, panel, modal) asks for its first-visit demo. */
export function announceSubview(id: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<SubviewEnterDetail>(SUBVIEW_ENTER_EVENT, { detail: { id } }));
}

/** Lets native child webviews (which paint above HTML) hide while a tour overlay is up. */
export function notifyTourVisible(visible: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<boolean>(TOUR_VISIBLE_EVENT, { detail: visible }));
}
