/**
 * MOCK ONLY. Builds an EMVCo merchant-presented-style TLV string so the demo QR scans as
 * something structured. It is NOT a KE-QR or TANQR payload: real payloads come from the
 * backend's approved scheme integration and are rendered by the app unchanged.
 */
function tlv(tag: string, value: string) {
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

function crc16(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildDemoQr(opts: { merchantId: string; name: string; city: string; amount?: string; reference?: string }) {
  const body =
    tlv('00', '01') +
    tlv('01', opts.amount ? '12' : '11') +
    tlv('26', tlv('00', 'com.welipa.demo') + tlv('01', opts.merchantId)) +
    tlv('52', '5411') +
    tlv('53', '404') +
    (opts.amount ? tlv('54', opts.amount) : '') +
    tlv('58', 'KE') +
    tlv('59', opts.name.slice(0, 25)) +
    tlv('60', opts.city.slice(0, 15)) +
    (opts.reference ? tlv('62', tlv('05', opts.reference.slice(0, 25))) : '') +
    '6304';
  return body + crc16(body);
}
