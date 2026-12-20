import type { CreateAgentInput, ModelRoute } from "../../api/types";
import { hasVisibleLabel } from "../../api/visibleText";
import { hasVisibleText } from "../../api/visibleText";

const tokenPrice = /^\d+(?:\.\d+)?$/;
export const utf8Bytes = (text: string) =>
  new TextEncoder().encode(text).length;
const tokenLimitUsable = (value: number) =>
  Number.isSafeInteger(value) && value > 0;
export function modelUsable(model: ModelRoute) {
  return (
    model.enabled &&
    model.purpose === "generation" &&
    // A generation route that admits no input or can emit no output cannot
    // run an agent, however priced/configured it claims to be: the route
    // schema admits a zero limit (nonneg), so eligibility must exclude it.
    tokenLimitUsable(model.input_token_limit) &&
    tokenLimitUsable(model.output_token_limit) &&
    model.authorized !== false &&
    model.configured !== false &&
    model.available !== false &&
    typeof model.pricing_version === "string" &&
    hasVisibleText(model.pricing_version) &&
    typeof model.input_micro_usd_per_token === "string" &&
    tokenPrice.test(model.input_micro_usd_per_token) &&
    typeof model.output_micro_usd_per_token === "string" &&
    tokenPrice.test(model.output_micro_usd_per_token)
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
  // A catalogue can carry a stale duplicate of a route ahead of the usable
  // entry (the same shadowing executionRoute already skips by matching on
  // usability, not just identity): the route is choosable when any entry
  // with its id is usable, not only when the first one is.
  const usable = models.some(
    (m) => m.route_id === input.model_route_id && modelUsable(m),
  );
  if (!usable)
    errors.model_route_id =
      "Choose an enabled, configured and priced generation model";
  return errors;
}
