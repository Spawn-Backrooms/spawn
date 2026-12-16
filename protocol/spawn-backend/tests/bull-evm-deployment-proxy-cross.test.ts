import { describe, expect, it } from "vitest";
import {
  observeBullEvmDeployment,
  type BullDeploymentRpc,
} from "../src/external-work/bull-evm-deployment-evidence";
import { bullHireChains } from "../src/external-work/bull-hire";

const chain = "robinhood" as const;
const config = bullHireChains[chain];
const d = (byte: string) => "0x" + byte.repeat(32);
const genesis = d("11"), canonical = d("22"), zero = d("00");
const code = "0x60016000", otherCode = "0x60026000";
const implementation = "0x" + "ab".repeat(20);
const word = (address: string) => "0x" + address.slice(2).padStart(64, "0");
const implementationSlot =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const beaconSlot =
  "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";
const head = (number: string, hash: string) => ({
  number,
  hash,
  timestamp: number === "0x0" ? "0x1" : "0x64",
});

// slots: map of `${address}:${slot}` to the stored word; unlisted slots are zero.
// By default the payment token is a proxy to a distinct implementation.
function fixture(slots: Record<string, string> = {}) {
  const rpc: BullDeploymentRpc = async (method, params) => {
    if (method === "eth_chainId") return "0x" + config.id.toString(16);
    if (method === "eth_getBlockByNumber") {
      if (params[0] === "0x0") return head("0x0", genesis);
      if (params[0] === "finalized" || params[0] === "0xa")
        return head("0xa", canonical);
      throw Error("unexpected block");
    }
    if (method === "eth_getCode")
      return params[0] === implementation ? otherCode : code;
    if (method === "eth_getStorageAt") {
      const key = `${params[0]}:${params[1]}`;
      if (key in slots) return slots[key];
      return params[0] === config.token && params[1] === implementationSlot
        ? word(implementation)
        : zero;
    }
    if (method === "eth_call") return "0x" + "6".padStart(64, "0");
    throw Error("Unexpected method " + method);
  };
  return rpc;
}

describe("non-Base EVM deployment proxy targets (synthetic RPC)", () => {
  it("admits distinct proxy targets as before", async () => {
    const seen = await observeBullEvmDeployment(
      { chain },
      fixture(),
      fixture(),
    );
    expect(seen?.agreement.implementation).toBeNull();
    expect(seen?.payment.implementation?.address).toBe(implementation);
  });

  it("refuses an agreement implementation that is the payment token", async () => {
    const slots = {
      [`${config.agreement}:${implementationSlot}`]: word(config.token),
    };
    await expect(
      observeBullEvmDeployment({ chain }, fixture(slots), fixture(slots)),
    ).rejects.toMatchObject({
      code: "BULL_EVM_DEPLOYMENT_EVIDENCE_MISMATCH",
    });
  });

  it("refuses a payment beacon that is the agreement contract", async () => {
    const slots = {
      [`${config.token}:${implementationSlot}`]: zero,
      [`${config.token}:${beaconSlot}`]: word(config.agreement),
    };
    await expect(
      observeBullEvmDeployment({ chain }, fixture(slots), fixture(slots)),
    ).rejects.toMatchObject({
      code: "BULL_EVM_DEPLOYMENT_EVIDENCE_MISMATCH",
    });
  });

  it("refuses a mutual agreement/payment proxy cycle", async () => {
    const slots = {
      [`${config.agreement}:${implementationSlot}`]: word(config.token),
      [`${config.token}:${implementationSlot}`]: word(config.agreement),
    };
    await expect(
      observeBullEvmDeployment({ chain }, fixture(slots), fixture(slots)),
    ).rejects.toMatchObject({
      code: "BULL_EVM_DEPLOYMENT_EVIDENCE_MISMATCH",
    });
  });
});
