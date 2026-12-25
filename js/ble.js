// OBDLink CX over Web Bluetooth. IDs are from OBDLink's published "CX adapter notes".
const uuid = n => `0000${n}-0000-1000-8000-00805f9b34fb`;
export const bleAvailable = () => !!navigator.bluetooth;

export async function connectCx() {
  const device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'OBDLink' }, { services: [uuid('fff0')] }], optionalServices: [uuid('fff0')] });
  const t = { name: device.name || 'OBDLink', onData() {}, onClose() {} };
  let ended = false;
  const end = () => { if (!ended) { ended = true; t.onClose(); } };
  device.addEventListener('gattserverdisconnected', end);
  t.close = () => { try { device.gatt.disconnect(); } catch { /* already gone */ } end(); };
  try {
    const svc = await (await device.gatt.connect()).getPrimaryService(uuid('fff0'));
    const rx = await svc.getCharacteristic(uuid('fff1')), tx = await svc.getCharacteristic(uuid('fff2'));
    const dec = new TextDecoder();
    rx.addEventListener('characteristicvaluechanged', e => t.onData(dec.decode(e.target.value)));
    await rx.startNotifications();
    const enc = new TextEncoder();
    t.write = async s => {
      const b = enc.encode(s);
      for (let i = 0; i < b.length; i += 20) {
        const part = b.slice(i, i + 20);
        if (tx.writeValueWithoutResponse && tx.properties?.writeWithoutResponse) await tx.writeValueWithoutResponse(part);
        else if (tx.writeValueWithResponse) await tx.writeValueWithResponse(part);
        else await tx.writeValue(part);
      }
    };
  } catch (e) { t.close(); throw e; }
  return t;
}
