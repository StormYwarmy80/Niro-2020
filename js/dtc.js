// Only codes whose meaning is defined by the OBD2 standard, or named in Kia bulletins filed with NHTSA.
const D = {
  P0087: ['Fuel pressure too low', 'act'], P0101: ['Air-flow sensor reading out of range', 'watch'], P0113: ['Intake air sensor reading high', 'watch'],
  P0117: ['Coolant sensor reading low', 'watch'], P0118: ['Coolant sensor reading high', 'watch'], P0128: ['Engine warming up too slowly (often the thermostat)', 'watch'],
  P0133: ['Front oxygen sensor slow to respond', 'watch'], P0171: ['Mixture too lean: too much air or too little fuel', 'watch'], P0172: ['Mixture too rich: too much fuel', 'watch'],
  P0217: ['Engine overheating', 'act'], P0300: ['Random misfires across cylinders', 'act'], P0301: ['Misfire in cylinder 1', 'act'], P0302: ['Misfire in cylinder 2', 'act'],
  P0303: ['Misfire in cylinder 3', 'act'], P0304: ['Misfire in cylinder 4', 'act'], P0325: ['Knock sensor circuit', 'watch'], P0335: ['Crankshaft sensor circuit', 'act'],
  P0340: ['Camshaft sensor circuit', 'act'], P0401: ['Not enough exhaust gas recirculation', 'watch'], P0420: ['Catalytic converter below efficiency', 'watch'],
  P0441: ['Fuel vapour purge flow wrong', 'watch'], P0442: ['Small fuel vapour leak (check the gas cap first)', 'watch'], P0455: ['Large fuel vapour leak (check the gas cap first)', 'watch'],
  P0456: ['Very small fuel vapour leak (check the gas cap first)', 'watch'], P0562: ['System voltage low', 'act'], P0563: ['System voltage high', 'act'],
  P0A7F: ['Hybrid battery pack deterioration', 'act'], P0A80: ['Replace hybrid battery pack', 'act'], P0AA6: ['High-voltage insulation fault', 'act'],
  P1AA7: ['Hybrid battery cell voltage deviation', 'act'], P1AAC: ['Hybrid battery cell over-voltage', 'act'], P1AAD: ['Hybrid battery cell under-voltage', 'act'],
};
export function describe(code) {
  if (D[code]) return { text: D[code][0], level: D[code][1] };
  const area = { P: 'Engine, transmission or hybrid system', C: 'Chassis (brakes, steering)', B: 'Body (airbags, comfort)', U: 'Communication between modules' }[code[0]];
  return { text: `${area}. No description on file${/^.[13]/.test(code) ? '; this is a Kia-specific code' : ''}, so look it up before buying parts.`, level: 'watch' };
}
