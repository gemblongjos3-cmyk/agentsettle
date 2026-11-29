// AgentSettle — deploy + full payment demo on HSK Chain Testnet (chain 133).
// MUST run from a network that can reach https://testnet.hsk.xyz.
//
// Steps: deploy TestUSDH + HSPRegistry + HSPEscrow → mint → register agent
// names → EIP-712 Payment Mandate settle (10 tUSDH) → escrow deposit +
// release (25 tUSDH). Every tx hash is saved to deployments.json/run-log.
import { ethers } from 'ethers';
import fs from 'node:fs';

const RPC = process.env.HSK_RPC_URL || 'https://testnet.hsk.xyz';
const EXPLORER = 'https://testnet-explorer.hskchain.net';
const root = new URL('..', import.meta.url);
const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, root), 'utf8'));
const writeJson = (rel, obj) => fs.writeFileSync(new URL(rel, root), JSON.stringify(obj, null, 2));

const log = { startedAt: new Date().toISOString(), steps: [] };
function step(name, data) {
  log.steps.push({ name, ...data });
  writeJson('run-log.json', log);
  console.log(`✓ ${name}`, data?.tx ? `${EXPLORER}/tx/${data.tx}` : '');
}

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC, 133);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== 133) throw new Error('wrong chain ' + net.chainId);
  const w = readJson('wallets.json');
  const buyer = new ethers.Wallet(w.buyerAgent.privateKey, provider);
  const seller = new ethers.Wallet(w.sellerAgent.privateKey, provider);
  console.log('buyer ', buyer.address, ethers.formatEther(await provider.getBalance(buyer.address)), 'HSK');
  console.log('seller', seller.address, ethers.formatEther(await provider.getBalance(seller.address)), 'HSK');

  let dep;
  try { dep = readJson('deployments.json'); } catch { dep = null; }
  if (!dep?.contracts?.escrow) {
    const deploy = async (name, signer) => {
      const art = readJson(`contracts/out/${name}.json`);
      const factory = new ethers.ContractFactory(art.abi, art.bytecode, signer);
      const c = await factory.deploy();
      const tx = c.deploymentTransaction();
      await c.waitForDeployment();
      step(`deploy ${name}`, { address: await c.getAddress(), tx: tx.hash });
      return await c.getAddress();
    };
    dep = {
      chainId: 133, rpc: RPC, explorer: EXPLORER,
      buyer: buyer.address, seller: seller.address,
      contracts: {
        token: await deploy('TestUSDH', buyer),
        registry: await deploy('HSPRegistry', buyer),
        escrow: await deploy('HSPEscrow', buyer),
      },
      deployedAt: new Date().toISOString(),
    };
    writeJson('deployments.json', dep);
  }
  const tokenArt = readJson('contracts/out/TestUSDH.json');
  const regArt = readJson('contracts/out/HSPRegistry.json');
  const escArt = readJson('contracts/out/HSPEscrow.json');
  const token = new ethers.Contract(dep.contracts.token, tokenArt.abi, provider);
  const registry = new ethers.Contract(dep.contracts.registry, regArt.abi, provider);
  const escrow = new ethers.Contract(dep.contracts.escrow, escArt.abi, provider);
  const DEC = 6;

  // Mint demo funds to the buyer (open testnet faucet function on the token).
  const buyerBal0 = await token.balanceOf(buyer.address);
  if (buyerBal0 < ethers.parseUnits('100', DEC)) {
    const tx = await token.connect(buyer).mint(buyer.address, ethers.parseUnits('1000', DEC));
    await tx.wait();
    step('mint 1000 tUSDH to buyer', { tx: tx.hash });
  }

  // Register agent identities.
  for (const [name, wallet] of [['buyer.hsk', buyer], ['seller.hsk', seller]]) {
    const resolved = await registry.resolveName(name);
    if (resolved.toLowerCase() !== wallet.address.toLowerCase()) {
      const tx = await registry.connect(wallet).registerAgent(name, wallet.address);
      await tx.wait();
      step(`registerAgent ${name}`, { tx: tx.hash });
    }
    console.log(`  resolveName(${name}) =`, await registry.resolveName(name));
  }

  // --- Flow 1: EIP-712 Payment Mandate settle (10 tUSDH) ---
  const amount1 = ethers.parseUnits('10', DEC);
  if ((await token.allowance(buyer.address, dep.contracts.escrow)) < amount1) {
    const tx = await token.connect(buyer).approve(dep.contracts.escrow, ethers.parseUnits('100', DEC));
    await tx.wait();
    step('approve escrow 100 tUSDH', { tx: tx.hash });
  }
  const mandate = {
    payer: buyer.address, payee: seller.address, token: dep.contracts.token,
    amount: amount1, nonce: 1n,
    expiry: BigInt(Math.floor(Date.now() / 1000) + 3600),
    purpose: 'Data analysis task',
  };
  const domain = { name: 'HSP Escrow', version: '1', chainId: 133, verifyingContract: dep.contracts.escrow };
  const types = {
    PaymentMandate: [
      { name: 'payer', type: 'address' }, { name: 'payee', type: 'address' },
      { name: 'token', type: 'address' }, { name: 'amount', type: 'uint256' },
      { name: 'nonce', type: 'uint256' }, { name: 'expiry', type: 'uint256' },
      { name: 'purpose', type: 'string' },
    ],
  };
  const signature = await buyer.signTypedData(domain, types, mandate);
  // Encode as a flat parameter list — the escrow's abi.decode expects the
  // values directly (a single-tuple encoding would add a leading offset).
  const mandateBytes = ethers.AbiCoder.defaultAbiCoder().encode(
    ['address', 'address', 'address', 'uint256', 'uint256', 'uint256', 'string'],
    [mandate.payer, mandate.payee, mandate.token, mandate.amount, mandate.nonce, mandate.expiry, mandate.purpose],
  );
  const sellerBefore = await token.balanceOf(seller.address);
  const txSettle = await escrow.connect(seller).settle(mandateBytes, signature);
  await txSettle.wait();
  step('settle Payment Mandate (10 tUSDH)', { tx: txSettle.hash });

  // --- Flow 2: escrow deposit + release (25 tUSDH) ---
  const amount2 = ethers.parseUnits('25', DEC);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const txDep = await escrow.connect(buyer).deposit(dep.contracts.token, amount2, seller.address, deadline);
  const depReceipt = await txDep.wait();
  const depLog = depReceipt.logs.map((l) => { try { return escrow.interface.parseLog(l); } catch { return null; } }).find((p) => p && p.name === 'Deposited');
  const escrowId = depLog.args.id;
  step('escrow deposit 25 tUSDH', { tx: txDep.hash, escrowId: escrowId.toString() });
  const txRel = await escrow.connect(buyer).release(escrowId);
  await txRel.wait();
  step('escrow release', { tx: txRel.hash });

  const sellerAfter = await token.balanceOf(seller.address);
  const buyerAfter = await token.balanceOf(buyer.address);
  console.log(`seller tUSDH: ${ethers.formatUnits(sellerBefore, DEC)} → ${ethers.formatUnits(sellerAfter, DEC)}`);
  console.log(`buyer  tUSDH: → ${ethers.formatUnits(buyerAfter, DEC)}`);
  if (sellerAfter - sellerBefore !== amount1 + amount2) throw new Error('settlement amounts do not add up');
  log.finishedAt = new Date().toISOString();
  log.result = { sellerReceived: ethers.formatUnits(sellerAfter - sellerBefore, DEC), buyerBalance: ethers.formatUnits(buyerAfter, DEC) };
  writeJson('run-log.json', log);
  console.log('ALL ON-CHAIN FLOWS OK');
}

main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
