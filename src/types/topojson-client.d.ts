// Fix 9 C1: minimal types for topojson-client (only the one function the world map uses).
declare module 'topojson-client' {
  export function feature(topology: any, object: any): any;
}
