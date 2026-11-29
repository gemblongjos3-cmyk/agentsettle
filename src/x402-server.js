// x402-protected premium API (seller side) — self-hosted facilitator variant.
// GET /api/premium-report without payment → HTTP 402 + payment requirements.
// With a valid X-PAYMENT header, the server verifies the EIP-3009 signature
// and relays transferWithAuthorization on-chain itself (gasless for the
// buyer), then serves the data. Mirrors the HSP x402 flow; the relay step
// is exactly what the hosted facilitator endpoint does.
import express from 'express';
import { ethers } from 'ethers';
import fs from 'node:fs';

const root = new URL('..', import.meta.url);
const dep = JSON.parse(fs.readFileSync(new URL('deployments.json', root), 'utf8'));
const w = JSON.parse(fs.readFileSync(new URL('wallets.json', root), 'utf8'));
const tokenArt = JSON.parse(fs.readFileSync(new URL('contracts/out/TestUSDH.json', root), 'utf8'));

const provider = new ethers.JsonRpcProvider(dep.rpc, 133);
const relayer = new ethers.Wallet(w.sellerAgent.privateKey, provider);
const token = new ethers.Contract(dep.contracts.token, tokenArt.abi, provider);
const PRICE = '10000'; // 0.01 tUSDH (6 decimals)

const app = express();
app.get('/api/premium-report', async (req, res) => {
  const paymentHeader = req.header('X-PAYMENT');
  if (!paymentHeader) {
    return res.status(402).json({
      x402Version: 1,
      accepts: [{
        scheme: 'exact', network: 'hsk-testnet', amount: PRICE,
        asset: dep.contracts.token, payTo: relayer.address, maxTimeoutSeconds: 60,
      }],
    });
  }
  try {
    const decoded = JSON.parse(Buffer.from(paymentHeader, 'base64').toString('utf8'));
    const a = decoded.payload.authorization;
    const sig = ethers.Signature.from(decoded.payload.signature);
    const tx = await token.connect(relayer).transferWithAuthorization(
      a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore),
      a.nonce, sig.v, sig.r, sig.s,
    );
    const receipt = await tx.wait();
    return res.json({
      report: { rowsAnalyzed: 1024, insight: 'Demand peaks on Mondays 09:00 UTC.' },
      payment: { tx: tx.hash, block: receipt.blockNumber, explorer: `${dep.explorer}/tx/${tx.hash}` },
    });
  } catch (e) {
    return res.status(402).json({ error: 'payment verification failed: ' + e.message });
  }
});

const port = process.env.PORT || 4021;
app.listen(port, () => console.log(`x402 premium API listening on :${port}, payTo ${relayer.address}`));
