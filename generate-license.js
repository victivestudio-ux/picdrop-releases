// Run this yourself (not shipped to customers) to create new license keys:
//
//   node generate-license.js 1          -> 1 key valid for 1 bulan
//   node generate-license.js 2          -> 1 key valid for 2 bulan
//   node generate-license.js 6          -> 1 key valid for 6 bulan
//   node generate-license.js Y          -> 1 key valid for 1 tahun
//   node generate-license.js L          -> 1 key valid selamanya (lifetime)
//   node generate-license.js T          -> 1 key valid for trial 2 hari
//   node generate-license.js F          -> 1 key valid for trial 5 hari
//   node generate-license.js 1 10       -> 10 keys valid for 1 bulan each
//
// The countdown starts when the customer ACTIVATES the key on their PC,
// not when you generate it - so it's fine to generate these in advance.
// Each key works on exactly ONE installation (it locks to that PC's
// machine ID the first time it's activated there).

const { generateKey, PLANS } = require('./license.js');

const planArg = (process.argv[2] || '1').toUpperCase();
const count = parseInt(process.argv[3], 10) || 1;

if (!PLANS[planArg]) {
  console.log(`Plan tidak dikenal: "${process.argv[2]}"`);
  console.log('Pilih salah satu: 1 (1 bulan), 2 (2 bulan), 6 (6 bulan), Y (1 tahun), L (lifetime), T (trial 2 hari), F (trial 5 hari)');
  process.exit(1);
}

console.log(`Generating ${count} license key(s) - paket ${PLANS[planArg].label}:\n`);
for (let i = 0; i < count; i++) {
  console.log(generateKey(planArg));
}
console.log('\nMasa berlaku dihitung sejak pelanggan AKTIVASI kode ini, bukan sejak dibuat.');
console.log('Setiap kode hanya bisa dipakai di SATU perangkat. Rahasiakan file ini dan license.js.');
