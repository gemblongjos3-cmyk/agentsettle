// x402 buyer agent: calls the premium API, receives HTTP 402, signs an
// EIP-3009 transferWithAuthorization for 0.01 tUSDH, retries with the
// X-PAYMENT header, and prints the purchased data + on-chain proof.
import { ethers } from 'ethers';
import fs from 'node:fs';

const root = new URL('..', import.meta.url);
const dep = JSON.parse(fs.readFileSync(new URL('deployments.json', root), 'utf8'));
const w = JSON.parse(fs.readFileSync(new URL('wallets.json', root), 'utf8'));
const API = process.env.PREMIUM_API || 'http://localhost:4021/api/premium-report';

async function main() {
  const buyer = new ethers.Wallet(process.env.BUYER_PRIVATE_KEY || w.buyerAgent.privateKey);
  const first = await fetch(API);
  if (first.status !== 402) throw new Error(`expected 402, got ${first.status}`);
  const { accepts } = await first.json();
  const req0 = accepts[0];
  console.log('402 received:', JSON.stringify(req0));

  const now = Math.floor(Date.now() / 1000);
  const authorization = {
    from: buyer.address, to: req0.payTo, value: BigInt(req0.amount),
    validAfter: BigInt(now - 60), validBefore: BigInt(now + req0.maxTimeoutSeconds),
    nonce: ethers.hexlify(ethers.randomBytes(32)),
  };
  // Domain name must match the payment token's EIP-712 domain.
  const domain = { name: 'USDH Test Token', version: '1', chainId: 133, verifyingContract: dep.contracts.token };
  const types = {
    TransferWithAuthorization: [
      { name: 'from', type: 'address' }, { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' }, { name: 'validAfter', type: 'uint256' },
      { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
    ],
  };
  const signature = await buyer.signTypedData(domain, types, authorization);
  const payload = Buffer.from(JSON.stringify({
    x402Version: 1, scheme: req0.scheme, network: req0.network,
    payload: {
      authorization: { ...authorization, value: authorization.value.toString(), validAfter: authorization.validAfter.toString(), validBefore: authorization.validBefore.toString() },
      signature,
    },
  })).toString('base64');

  const second = await fetch(API, { headers: { 'X-PAYMENT': payload } });
  console.log('paid response status:', second.status);
  console.log(JSON.stringify(await second.json(), null, 2));
}

main().catch((e) => { console.error('X402 CLIENT FAILED:', e.message); process.exit(1); });
