// Compile the three contracts with solc-js into contracts/out/*.json
import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';

const files = ['TestUSDH.sol', 'HSPRegistry.sol', 'HSPEscrow.sol'];
const sources = {};
for (const f of files) sources[f] = { content: fs.readFileSync(new URL(f, import.meta.url), 'utf8') };

const input = {
  language: 'Solidity',
  sources,
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode'] } },
  },
};
const out = JSON.parse(solc.compile(JSON.stringify(input)));
if (out.errors) {
  for (const e of out.errors) console.log(e.severity.toUpperCase(), e.formattedMessage);
  if (out.errors.some((e) => e.severity === 'error')) process.exit(1);
}
fs.mkdirSync(new URL('out', import.meta.url), { recursive: true });
for (const f of files) {
  for (const [name, c] of Object.entries(out.contracts[f])) {
    const artifact = { contractName: name, abi: c.abi, bytecode: '0x' + c.evm.bytecode.object };
    fs.writeFileSync(new URL(`out/${name}.json`, import.meta.url), JSON.stringify(artifact, null, 2));
    console.log('compiled', name, 'bytecode bytes:', c.evm.bytecode.object.length / 2);
  }
}
