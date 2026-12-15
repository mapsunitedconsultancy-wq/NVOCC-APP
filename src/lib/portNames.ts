/**
 * Round 10: turns the "Primary Operating Port" a company picked (a code such as INMUN1) into a readable port name.
 * Unknown codes give '' so screens can simply leave the port out instead of showing a raw code.
 */
const PRIMARY_PORT_NAMES: Record<string, string> = {
  INMUN1: 'Mundra',
  INMUN: 'Mundra',
  INIXY: 'Kandla',
  INIXY1: 'Kandla',
  INNSA: 'Nhava Sheva',
  INNSA1: 'Nhava Sheva',
  INMAA: 'Chennai',
  INCCU: 'Kolkata',
  INPAV1: 'Pipavav',
  AEJEA: 'Jebel Ali',
};

export function primaryPortName(code?: string | null): string {
  return PRIMARY_PORT_NAMES[(code || '').trim().toUpperCase()] || '';
}

/** Text for the Dashboard "Today's Priority" strip. Never shows a company code; leaves the port out when unknown. */
export function priorityStripText(primaryPort?: string | null): string {
  const name = primaryPortName(primaryPort);
  return name ? `${name} port queue & compliance checks` : 'compliance checks';
}
