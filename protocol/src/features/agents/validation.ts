import type { CreateAgentInput, ModelRoute } from "../../api/types";
export const utf8Bytes = (text: string) =>
  new TextEncoder().encode(text).length;
export function modelUsable(model: ModelRoute) {
  return (
    model.enabled &&
    model.purpose === "generation" &&
    model.authorized !== false &&
    model.configured !== false &&
    model.available !== false &&
    model.pricing_version !== null &&
    model.input_micro_usd_per_token !== null &&
    model.output_micro_usd_per_token !== null
  );
}
export function validateAgent(input: CreateAgentInput, models: ModelRoute[]) {
  const errors: Record<string, string> = {};
  if (!input.name.trim()) errors.name = "Name is required";
  else if (Array.from(input.name).length > 100)
    errors.name = "Use at most 100 characters";
  if (!input.system_instructions.trim())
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
