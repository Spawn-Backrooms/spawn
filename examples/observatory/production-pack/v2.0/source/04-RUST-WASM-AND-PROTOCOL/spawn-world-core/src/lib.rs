use wasm_bindgen::prelude::*;

/// Whitepaper v2.0 Section 4 — Mutually Exclusive Three-State Fork Recovery
#[wasm_bindgen]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ForkRecoveryState {
    None = 0,
    ConfirmedCommitted = 1, // Cold boot: A_live(c, t0) == empty until steward admits
    ConfirmedAbsent = 2,    // Eligible for fresh review under rechecked current authority
    StillUnknown = 3,       // Held in stasis pod; blind retries strictly forbidden
}

/// Whitepaper v2.0 Section 3 — Non-Transitive Direct Submission Gate (Eq. 2)
/// A -> B and B -> C NEVER authorizes A -> C.
#[wasm_bindgen]
pub fn verify_direct_edge(
    perm_send: bool,
    resolves_target: bool,
    admit_recv: bool,
    is_transitive_shortcut: bool,
) -> bool {
    if is_transitive_shortcut {
        return false;
    }
    perm_send && resolves_target && admit_recv
}

/// Whitepaper v2.0 Section 4 — Cold-Boot Fork Invariant (Eqs. 3–4)
/// Returns true ONLY if received payload digest matches required+dependencies AND child boots with empty live authority.
#[wasm_bindgen]
pub fn verify_fork_cold_boot(
    digest_matches_required_with_deps: bool,
    transform_authorized: bool,
    child_live_authority_count: u32,
) -> bool {
    digest_matches_required_with_deps && transform_authorized && child_live_authority_count == 0
}

/// Whitepaper v2.0 Section 5.4 — Closed-Cohort Cash Custody Conservation (Eq. 9)
/// sum(delta_C_i) == sum(I_ext_i - O_ext_i) across all rooms in closed cohort N.
#[wasm_bindgen]
pub fn verify_cohort_conservation(
    ext_inflows: &[i64],
    ext_outflows: &[i64],
    delta_custody: &[i64],
) -> bool {
    if ext_inflows.len() != ext_outflows.len() || ext_inflows.len() != delta_custody.len() {
        return false;
    }
    let net_ext: i64 = ext_inflows.iter().sum::<i64>() - ext_outflows.iter().sum::<i64>();
    let sum_delta: i64 = delta_custody.iter().sum();
    net_ext == sum_delta
}

/// Whitepaper v2.0 Section 5.4 — First Binding Obligation Date t_bind (Eq. 10)
/// Returns 1-indexed period t_bind where free reserves drop below zero, or 0 if solvent through horizon.
#[wasm_bindgen]
pub fn compute_t_bind(
    initial_free_reserves: i64,
    firm_inflows: &[i64],
    due_obligations: &[i64],
) -> u32 {
    let mut balance = initial_free_reserves;
    let n = firm_inflows.len().min(due_obligations.len());
    for t in 0..n {
        balance += firm_inflows[t] - due_obligations[t];
        if balance < 0 {
            return (t + 1) as u32;
        }
    }
    0
}

/// Deterministic XorShift64 PRNG for reproducible zero-gravity polycentric room layouts
struct Rng64(u64);
impl Rng64 {
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }
    fn next_f32(&mut self) -> f32 {
        ((self.next_u64() >> 40) as f32) / ((1u32 << 24) as f32)
    }
}

/// Generates `count` staggered 3D room positions arranged in `cluster_count` polycentric neighborhoods
/// around an open central void (no flat floor plane, no central hub).
/// Output flat Float32Array: [x, y, z, rot_y, archetype_id, cluster_id] * count (6 floats/room).
#[wasm_bindgen]
pub fn generate_polycentric_chunk(seed: u64, count: usize, cluster_count: usize) -> Vec<f32> {
    let mut rng = Rng64(seed.max(1));
    let k = cluster_count.max(3);
    let mut centers = Vec::with_capacity(k);
    for i in 0..k {
        let angle = (i as f32 / k as f32) * std::f32::consts::TAU + rng.next_f32() * 0.4;
        let radius = 85.0 + rng.next_f32() * 140.0; // Strictly avoids center void!
        let elev = (rng.next_f32() - 0.5) * 110.0;  // Full vertical 3D stagger!
        centers.push((angle.cos() * radius, elev, angle.sin() * radius));
    }

    let mut out = Vec::with_capacity(count * 6);
    for idx in 0..count {
        let cid = idx % k;
        let (cx, cy, cz) = centers[cid];
        let dx = (rng.next_f32() - 0.5) * 78.0;
        let dy = (rng.next_f32() - 0.5) * 62.0;
        let dz = (rng.next_f32() - 0.5) * 78.0;
        let rot_y = rng.next_f32() * std::f32::consts::TAU;
        let archetype = (rng.next_u64() % 11) as f32;
        out.extend_from_slice(&[cx + dx, cy + dy, cz + dz, rot_y, archetype, cid as f32]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_non_transitive_firewall() {
        assert!(verify_direct_edge(true, true, true, false));
        assert!(!verify_direct_edge(true, true, true, true));
    }

    #[test]
    fn test_cold_boot_empty_authority() {
        assert!(verify_fork_cold_boot(true, true, 0));
        assert!(!verify_fork_cold_boot(true, true, 1));
    }

    #[test]
    fn test_day1_liquidity_cliff() {
        // Whitepaper v2.0 example: $100 free reserves, $150 bill due Day 1 -> t_bind = 1
        assert_eq!(compute_t_bind(100, &[0, 0, 0], &[150, 0, 0]), 1);
    }

    #[test]
    fn test_month5_gpu_insolvency() {
        // Whitepaper v2.0 6-month stress test: $50k start, $8k/mo outside fiat vs $20k/mo GPU -> Month 5 (-$10k)
        assert_eq!(
            compute_t_bind(50_000, &[8_000; 6], &[20_000; 6]),
            5
        );
    }

    #[test]
    fn test_cohort_conservation() {
        // Room A gets $100 external, pays Room B $30 internal -> delta A = +70, delta B = +30 (sum = 100)
        assert!(verify_cohort_conservation(&[100, 0], &[0, 0], &[70, 30]));
        assert!(!verify_cohort_conservation(&[100, 0], &[0, 0], &[70, 35]));
    }
}
