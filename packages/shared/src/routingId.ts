import { sha256 } from "@noble/hashes/sha2";
import * as Hex from "effect/encoding/Hex";

/** Hashes an identifier so routing keys never carry the raw account or device id. */
export const hashRoutingId = (value: string): string =>
  Hex.encode(sha256(new TextEncoder().encode(value)));
