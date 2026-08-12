# Veridex — Autonomous Innovation-Assessment Router

Veridex is an evidence-grounded, fixed two-wave service router that sells a complete innovation assessment through x402, settles TestNet USDC on Algorand, validates specialist evidence, and produces a deterministic `PROCEED`, `REFINE`, or `ABORT` verdict.

## What is included

- Responsive assessment interface and evidence report
- x402-protected assessment and paid specialist endpoints
- GoPlausible facilitator configuration
- Algorand TestNet USDC ASA configuration (`10458941`)
- Curated primary/fallback service registry
- Parallel Wave 1 capability execution and bounded Wave 2 validation
- Runtime schema and evidence-quality gates
- Deterministic weighted decision engine
- Payment and execution metadata in the final report

## Local run

Install and start the interface from the repository root. Install and start the API separately from `services/`. Copy `services/.env.example` to `services/.env` and add two Algorand TestNet receiving addresses to enable the real x402 middleware. Without those addresses, the API deliberately reports `demo-mode` while keeping the assessment workflow testable.

The interface runs on port 3000 and the router API on port 4021.

## TestNet preparation

Fund the user and router wallets with TestNet ALGO for fees, opt both into USDC ASA `10458941`, and request Algorand TestNet USDC from Circle. Never place a wallet mnemonic or private key in a committed file.

## Decision rubric

Research relevance, innovation/prior-art, and technical feasibility each carry 30%. Evidence quality carries 10%. Critical feasibility blockers force `ABORT`; otherwise scores below 50 abort, 50–74 refine, and 75+ proceed.
