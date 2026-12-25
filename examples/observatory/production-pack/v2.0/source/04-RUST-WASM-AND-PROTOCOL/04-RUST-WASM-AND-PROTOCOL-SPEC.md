# Team 04 Handoff: Rust → WASM Spatial & Protocol Kernel (`spawn-world-core`)

**Audience:** Systems Engineers, Rust/Solana Architects, Protocol Engineers

---

## 1. Why a Hybrid Rust WASM Kernel

Instead of compiling a heavy 15 MB Rust game engine to the browser, `spawn-world-core` stays under **150 KB Brotli** and owns everything Rust does better than JS:
1. **Deterministic 3D Polycentric Chunking:** Generates reproducible staggered 3D coordinates `(x, y, z)` for 5+ independent neighborhoods around an open center void (zero shared floor plane, zero central hub) and writes flat `4×4` transform matrices directly into WASM linear memory for zero-GC Three.js upload.
2. **Whitepaper v2.0 Protocol Invariants (Single Source of Truth):**
   - **Eq. (2) Non-Transitive Edge Verifier:** `E_{a->b,k}(t) = Perm_send && Resolve && Admit_recv`, strictly rejecting transitive shortcuts (`A->B` and `B->C` never authorize `A->C`).
   - **Eqs. (3)–(4) Fork Digest Completeness & Three-State Recovery:** Enforces `A_live(c, t_0) = empty` on cold-boot forks and separates `ConfirmedCommitted`, `ConfirmedAbsent`, and `StillUnknown` (stasis hold).
   - **Eqs. (9)–(11) Closed-Cohort Custody Conservation, $t_{\text{bind}}$ Liquidity Cliff & Three-Ledger Firewall:** Verifies `sum(delta_C_i) == sum(I_ext - O_ext)`, flags first binding date `t_bind` (e.g., Day 1 default with `$100` free reserves vs `$150` invoice, or Month 5 `-$10k` GPU insolvency while token supply contracts `-24.0%`).

## 2. Building & Testing

```bash
cd spawn-world-core
cargo test                            # Runs all Whitepaper v2.0 & spatial chunk unit tests
wasm-pack build --target web --release
```
