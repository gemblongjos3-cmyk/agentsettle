# AgentSettle — Agent-to-Agent Payments on HSK Chain

**Track: Agent Payments & A2A Settlement — HSK Chain Horizon Hackathon (DoraHacks)**

AgentSettle is a complete agent-to-agent payment stack for HSK Chain,
implementing the HashKey Settlement Platform (HSP) interfaces from the
official Agentic Payment Guide:

1. **Agent identity** — every agent registers a human-readable name
   (`buyer.hsk`, `seller.hsk`) in the HSP Registry and resolves peers by name.
2. **Payment Mandates (AP2-style)** — a buyer agent signs an EIP-712
   *Payment Mandate* (payer, payee, token, amount, nonce, expiry, purpose);
   the seller delivers the work and calls `settle()` — funds move
   atomically, no further buyer interaction, nonce-protected against replay.
3. **Escrow** — `deposit()` / `release()` / `refund()` for milestone-based
   work where the buyer wants delivery protection.
4. **x402 micropayments** — an API answers HTTP 402 with payment
   requirements; the buyer agent signs an EIP-3009
   `transferWithAuthorization`, retries with the `X-PAYMENT` header, and a
   facilitator relays the transfer on-chain (gasless for the buyer) before
   the data is served.

## Live on HSK Chain Testnet (chainId 133)

RPC: `https://testnet.hsk.xyz` · Explorer: https://testnet-explorer.hskchain.net

| Contract | Address |
| --- | --- |
| Payment token (tUSDH) | `0x858f3f063b379C60256d09e7d02fee221613074d` |
| HSP Registry | `0xF810c6B68216d16f82787d17bf6c25f1274C11B4` |
| HSP Escrow | `0x609F3E7C4F20B8B8A7B6d349ba47822AE7c49823` |

Verified demo run (2026-11-29) — every step is a real testnet transaction:

| Step | Tx |
| --- | --- |
| Deploy token / registry / escrow | [1](https://testnet-explorer.hskchain.net/tx/0x9d71824a81f7e8755ac1f322877ce58cf223d82630a594602cc679ea5b8d4f46) · [2](https://testnet-explorer.hskchain.net/tx/0x0e4b640a8f671b01c25e2a2fd5ca307d87ce45d728330cf3d1818f2e4dd2222c) · [3](https://testnet-explorer.hskchain.net/tx/0x0192cb0beb048e0a5cbc5b90b1e90fb538930dc15208a34750e31dad856fba33) |
| Register `buyer.hsk` / `seller.hsk` | [1](https://testnet-explorer.hskchain.net/tx/0x2708e17b901281738a0055d0e65ee5c99a7120106408a19ba36abcfc16a4263b) · [2](https://testnet-explorer.hskchain.net/tx/0x5a2df2b497dac95bbc1aed75d7ef4e5f08480beb96499fcaef98329f0cb4c2f5) |
| **Settle Payment Mandate — 10 tUSDH** | [tx](https://testnet-explorer.hskchain.net/tx/0x9223d6ed85c468ba926c4a8f05882e75f6917e2493eca35deff895372ecf818e) |
| **Escrow deposit 25 tUSDH + release** | [deposit](https://testnet-explorer.hskchain.net/tx/0x6edb24c9667e87dc0ab0b5d195e010ef2dd933d6eaef2172b28ff5c1e754214b) · [release](https://testnet-explorer.hskchain.net/tx/0x955382d902a2add986e2df1cce146e43137ad0e8d01c2c3223b9b0f7e49de691) |
| **x402 micropayment — 0.01 tUSDH** | [tx](https://testnet-explorer.hskchain.net/tx/0xde0c8eab6174ffbd8380c1ca9608a029a62a4ef12657e761fd4d9d11d9e898ea) |

Result: seller agent received **35.01 tUSDH** across the three flows.

## Why this design

The guide is explicit: *never hardcode contract addresses — read them from
the HSP chain-config service* (`get_chain_config`). That service runs in an
IP-allowlisted QA environment, so AgentSettle is **config-driven**: all
addresses live in `deployments.json` / environment config, and the client
code targets the documented HSP interfaces. Point the config at the
official Registry / Escrow / USDH addresses and the identical flows run
against the production HSP deployment — the demo ships with faithful
open-source implementations of those interfaces, deployed on HSK Chain
Testnet, so the full system is testable end-to-end today. The payment
token is likewise an interface-faithful stand-in (ERC-20 + EIP-3009) with
an open testnet faucet function.

## Repository layout

- `contracts/` — `HSPRegistry.sol`, `HSPEscrow.sol`, `TestUSDH.sol` (solc 0.8.26, `compile.mjs`)
- `src/run-onchain.js` — deploy + register + mandate settle + escrow demo
- `src/x402-server.js` — x402-protected premium API with facilitator relay
- `src/x402-client.js` — buyer agent that pays the 402 and fetches the data
- `deployments.json`, `run-log.json` — deployed addresses + full tx evidence

## Run it

```bash
npm install
node contracts/compile.mjs        # build the contracts
# create wallets.json from wallets.example.json with two funded testnet keys
# (gas: https://faucet.hskchain.net/faucet — 0.1 HSK per address per day)
node src/run-onchain.js           # deploy + full payment demo
node src/x402-server.js &         # start the paid API
node src/x402-client.js           # watch an agent pay 0.01 tUSDH for data
```

## Demo

- Live dashboard: https://gemblongjos3-cmyk.github.io/agentsettle/
- Demo video (66s): https://gemblongjos3-cmyk.github.io/agentsettle/demo.mp4
- Built by **Odet** (Indonesia) for the HSK Chain Horizon Hackathon, Seoul.
