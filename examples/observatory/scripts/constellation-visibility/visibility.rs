// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
#![no_std]

use core::{panic::PanicInfo, slice};

const MEDIUM_BUDGET: usize = 8;
const ROW_WIDTH: usize = 3;

#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

/// The JS adapter owns the linear memory following __heap_base. The two ranges
/// are disjoint and the input range is aligned for f32. Tiers persist per viewer.
#[no_mangle]
pub unsafe extern "C" fn visibility(
    input: *const f32,
    output: *mut u8,
    count: usize,
    selected: i32,
) {
    let rows = slice::from_raw_parts(input, count * ROW_WIDTH);
    let tiers = slice::from_raw_parts_mut(output, count);
    let mut scores = [f64::NEG_INFINITY; MEDIUM_BUDGET];
    let mut winners = [usize::MAX; MEDIUM_BUDGET];

    for (index, row) in rows.chunks_exact(ROW_WIDTH).enumerate() {
        let radius = f64::from(row[0]);
        let distance = f64::from(row[2]);
        let previous = tiers[index];
        tiers[index] = 0;

        if row[1] != 1.0 || !radius.is_finite() || radius <= 0.0
            || !distance.is_finite() || distance < 0.0
        {
            continue;
        }
        if index as i32 == selected {
            tiers[index] = 3;
            continue;
        }
        let min_radius = if previous > 0 { 0.4 } else { 0.6 };
        if radius < min_radius {
            continue;
        }
        tiers[index] = 1;

        let incumbent = previous >= 2;
        let (min_radius, max_distance) = if incumbent { (14.0, 210.0) } else { (18.0, 180.0) };
        if radius < min_radius || distance > max_distance {
            continue;
        }
        let score = radius * (if incumbent { 1.125 } else { 1.0 }) / (1.0 + distance / 240.0);
        // Strict comparison gives equal candidates their stable roster order.
        if let Some(place) = scores.iter().position(|old| score > *old) {
            scores.copy_within(place..MEDIUM_BUDGET - 1, place + 1);
            winners.copy_within(place..MEDIUM_BUDGET - 1, place + 1);
            scores[place] = score;
            winners[place] = index;
        }
    }

    for &index in &winners {
        if index != usize::MAX {
            tiers[index] = 2;
        }
    }
}
