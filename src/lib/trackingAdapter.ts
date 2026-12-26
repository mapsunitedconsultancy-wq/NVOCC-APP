/**
 * Fix 10 D6: live container / vessel tracking, "ready to switch on".
 * This build never calls a tracking API (R-f). The map shows the job's lane and the LAST POSITION THE USER TYPED,
 * dated — never an invented position (R-c). A real provider can be wired later by implementing TrackingProvider;
 * until then notConnectedTracking returns "Not connected" and fetches nothing.
 */

export interface VesselPosition {
  lat: number;
  lng: number;
  asOf: string;      // ISO / display date of the fix
  source: string;    // where it came from (here: "typed by user")
}

export interface ContainerEvent {
  code: string;      // e.g. GATE_IN, LOADED, DEPARTED, ARRIVED, DISCHARGED, GATE_OUT
  label: string;
  location?: string;
  date?: string;
  vessel?: string;
}

export interface TrackingFetchResult<T> {
  ok: boolean;
  status: 'Not connected' | 'ok' | 'error';
  data?: T;
  message?: string;
}

export interface TrackingProvider {
  readonly name: string;
  readonly connected: boolean;
  /** Milestone events for a container number. */
  fetchContainerEvents(containerNumber: string): Promise<TrackingFetchResult<ContainerEvent[]>>;
  /** The vessel's current position for an IMO / vessel name + voyage. */
  fetchVesselPosition(vessel: string, voyage?: string): Promise<TrackingFetchResult<VesselPosition>>;
}

/** The only provider in this build: it is not connected and calls nothing. */
export const notConnectedTracking: TrackingProvider = {
  name: 'Not connected',
  connected: false,
  async fetchContainerEvents() {
    return { ok: false, status: 'Not connected', message: 'No tracking provider is connected. Type the last known position on the job instead.' };
  },
  async fetchVesselPosition() {
    return { ok: false, status: 'Not connected', message: 'No tracking provider is connected. Type the last known position on the job instead.' };
  },
};

let provider: TrackingProvider = notConnectedTracking;
/** A real provider would be set here once built; the UI never sets one in this build. */
export function setTrackingProvider(p: TrackingProvider | null): void { provider = p || notConnectedTracking; }
export function getTrackingProvider(): TrackingProvider { return provider; }

export const TRACKING_STATUS_LABEL = 'Not connected';
