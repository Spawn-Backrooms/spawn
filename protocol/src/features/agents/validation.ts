import type { CreateAgentInput, ModelRoute } from "../../api/types";
import { hasVisibleLabel } from "../../api/visibleText";
export const utf8Bytes = (text: string) =>
  new TextEncoder().encode(text).length;
// A priced route carries a visible pricing version and exact decimal
// rates, the same shape basePrice accepts: a blank version names no
// pricing, and "-1" (variable) or junk is not a rate that can meter a run,
// however non-null it is. Sibling selectors (discoveryRoute,
// executionRoute) already refuse those; agent creation must not accept a
// model they would never run.
const pricedRate = (value: unknown) =>
  typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value);
export function modelUsable(model: ModelRoute) {
  return (
    model.enabled &&
    model.purpose === "generation" &&
    model.authorized !== false &&
    model.configured !== false &&
    model.available !== false &&
    model.pricing_version !== null &&
    hasVisibleLabel(model.pricing_version) &&
    pricedRate(model.input_micro_usd_per_token) &&
    pricedRate(model.output_micro_usd_per_token)
  );
}
export function validateAgent(input: CreateAgentInput, models: ModelRoute[]) {
  const errors: Record<string, string> = {};
  if (!hasVisibleLabel(input.name)) errors.name = "Name is required";
  else if (Array.from(input.name).length > 100)
    errors.name = "Use at most 100 characters";
  if (!hasVisibleLabel(input.system_instructions))
    errors.system_instructions = "Instructions are required";
  else if (utf8Bytes(input.system_instructions) > 8192)
    errors.system_instructions = "Instructions exceed 8 KiB of UTF-8 text";
  if (utf8Bytes(input.backstory) > 8192)
    errors.backstory = "Backstory exceeds 8 KiB of UTF-8 text";
  const model = models.find((m) => m.route_id === input.model_route_id);
  if (!model || !modelUsable(model))
    errors.model_route_id =
      "Choose an enabled, configured and priced generation model";
  return errors;
}
