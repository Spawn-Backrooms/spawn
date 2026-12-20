// As-of predicates shared by the offline historical evaluator. A sealed dataset
// permits reconstruction; its later contents are not evidence at an earlier cut.
const finiteMs = (value) => typeof value === "number" && Number.isFinite(value);

export function historicalFactKnownAt(clock, sealAt, at) {
  // A non-finite cut or seal is not a point in time: sealAt=Infinity would
  // satisfy every recorded/locally-usable comparison, and an infinite
  // expiry (or -Infinity event/effective time) would satisfy every as-of
  // comparison, so a fact that was never sealed or never expires would
  // read as known. Every timestamp that participates must be finite;
  // the two nullable availability fields may still be null (unknown).
  return finiteMs(sealAt) && finiteMs(at) && finiteMs(clock.event_at_ms) &&
    clock.event_at_ms <= at && clock.historical_first_available_at_ms !== null &&
    finiteMs(clock.historical_first_available_at_ms) &&
    clock.historical_first_available_at_ms <= at && clock.available_at_ms !== null &&
    finiteMs(clock.available_at_ms) &&
    clock.available_at_ms <= at && finiteMs(clock.effective_from_ms) &&
    clock.effective_from_ms <= at && finiteMs(clock.expires_at_ms) &&
    clock.expires_at_ms > at && finiteMs(clock.recorded_at_ms) &&
    clock.recorded_at_ms <= sealAt && finiteMs(clock.locally_usable_at_ms) &&
    clock.locally_usable_at_ms <= sealAt;
}

export function historicalExecutionKnownAt(record, sealAt, decisionAt, scoreAt) {
  const p = record.payload;
  return p.kind === "execution" && p.decision_at_ms === decisionAt &&
    p.fill_at_ms > decisionAt && p.fill_at_ms <= scoreAt &&
    historicalFactKnownAt(record.clocks, sealAt, p.fill_at_ms) &&
    historicalFactKnownAt(record.clocks, sealAt, scoreAt);
}

export function historicalNativeIdentityAgrees(records, selected, sealAt) {
  const p = selected.payload;
  if (p.kind !== "execution" || !historicalFactKnownAt(selected.clocks, sealAt, p.fill_at_ms)) return false;
  // Only identities available at this fill can constrain it. A future change
  // is checked when it becomes known, not retroactively against earlier fills.
  return records.every(record => record.payload.kind !== "execution" ||
    !historicalFactKnownAt(record.clocks, sealAt, p.fill_at_ms) ||
    (record.payload.native_asset_id === p.native_asset_id && record.payload.native_decimals === p.native_decimals));
}
